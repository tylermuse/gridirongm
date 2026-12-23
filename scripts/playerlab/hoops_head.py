"""The court cam's head: the mh2 player's head, neck, eyes, brows and lashes (MakeHuman / MPFB, CC0), cut off the football player and moved
onto the fp27 skeleton the court cam animates.

    python3 scripts/playerlab/hoops_head.py     (numpy needed; run from the repo root)

Reads  public/chase-cam/player-mh2.js and apps/bs-basketball/public/court-cam/player-fp27.js
Writes apps/bs-basketball/public/court-cam/head-mh2.js   (window.HEAD_GLB_B64, a GLB with no skeleton of its own)

The two rigs share joint names and order but mh2 is the taller figure, so every vertex is shifted by the difference between the two Head joints'
bind positions: the head then sits on the fp27 Head bone and can be skinned to that skeleton with its own weights. The court cam binds it at load
(index.html, `HEAD`).

Left behind: the 'face' morph (on the head it is a 9 cm lift for the taller body and under 3 mm of face shape), and the eyes' outer cornea shells
(MakeHuman's are meant to be transparent; the eye texture was flattened to a JPEG, so they drew as blank grey lenses over the irises).
"""
import sys, os, re, json, base64
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from glb import GLB, read_glb

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CAM = os.path.join(ROOT, 'apps/bs-basketball/public/court-cam')
NECK_Y, HALF_W = 1.545, 0.13          # keep the skin above this height (after the shift) and inside this half-width: head and neck, no shoulders
KEEP = ['MH_SKIN', 'MH_EYES', 'MH_BROWS', 'MH_LASHES']

def load(path):
    s = open(path).read(); return read_glb(base64.b64decode(re.search(r'PLAYER_GLB_B64\s*=\s*"([^"]+)"', s).group(1)))

def head_bind(j, acc):
    sk = j['skins'][0]; names = [j['nodes'][n]['name'] for n in sk['joints']]; inv = acc(sk['inverseBindMatrices']).reshape(-1, 4, 4)
    world = np.linalg.inv(inv[[i for i, n in enumerate(names) if n.endswith('Head')][0]].T)      # column-major in the file
    return world[:3, 3], names

mj, macc, mbin = load(os.path.join(ROOT, 'public/chase-cam/player-mh2.js'))
fj, facc, _ = load(os.path.join(CAM, 'player-fp27.js'))
mh, names = head_bind(mj, macc); fp, fnames = head_bind(fj, facc)
assert names == fnames, 'the two rigs no longer share their joint order'
D = (fp - mh).astype(np.float32); print('head shift (m):', D.round(4))

out = GLB(); out.j.update(meshes=[], materials=[], textures=[], samplers=[{'magFilter': 9729, 'minFilter': 9987}], nodes=[], scenes=[{'nodes': []}], scene=0)
tex = {}
for me in mj['meshes']:
    if me['name'] not in KEEP: continue
    p = me['primitives'][0]; A = p['attributes']
    pos = macc(A['POSITION']).astype(np.float32) + D; idx = macc(p['indices']).astype(np.uint32).reshape(-1, 3)
    if me['name'] == 'MH_SKIN':
        ok = (pos[:, 1] > NECK_Y) & (np.abs(pos[:, 0]) < HALF_W); idx = idx[ok[idx].all(1)]
    if me['name'] == 'MH_EYES':
        uv = macc(A['TEXCOORD_0']); cornea = (uv[:, 0] > .85) & (uv[:, 1] > .85); idx = idx[~cornea[idx].any(1)]
    used = np.unique(idx); remap = np.zeros(len(pos), np.uint32); remap[used] = np.arange(len(used)); idx = remap[idx]
    prim = {'attributes': {'POSITION': out.acc(pos[used], 'VEC3', 34962, minmax=True), 'NORMAL': out.acc(macc(A['NORMAL']).astype(np.float32)[used], 'VEC3', 34962),
                           'TEXCOORD_0': out.acc(macc(A['TEXCOORD_0']).astype(np.float32)[used], 'VEC2', 34962),
                           'JOINTS_0': out.acc(macc(A['JOINTS_0']).astype(np.uint16)[used], 'VEC4', 34962), 'WEIGHTS_0': out.acc(macc(A['WEIGHTS_0']).astype(np.float32)[used], 'VEC4', 34962)},
            'indices': out.acc(idx.reshape(-1).astype(np.uint16 if len(used) < 65536 else np.uint32), 'SCALAR', 34963), 'material': len(out.j['materials'])}
    mat = json.loads(json.dumps(mj['materials'][p['material']])); bt = mat['pbrMetallicRoughness'].get('baseColorTexture')
    if bt:
        src = mj['textures'][bt['index']]['source']
        if src not in tex:
            im = mj['images'][src]; bv = mj['bufferViews'][im['bufferView']]; o = bv.get('byteOffset', 0)
            out.j['textures'].append({'source': out.image(bytes(mbin[o:o + bv['byteLength']]), im['mimeType']), 'sampler': 0}); tex[src] = len(out.j['textures']) - 1
        bt['index'] = tex[src]
    out.j['materials'].append(mat)
    out.j['meshes'].append({'name': me['name'], 'primitives': [prim]}); out.j['nodes'].append({'name': me['name'], 'mesh': len(out.j['meshes']) - 1}); out.j['scenes'][0]['nodes'].append(len(out.j['nodes']) - 1)
    print(me['name'], len(used), 'verts', len(idx), 'tris')

tmp = os.path.join(CAM, '.head-mh2.glb'); out.save(tmp); data = open(tmp, 'rb').read(); os.remove(tmp)
with open(os.path.join(CAM, 'head-mh2.js'), 'w') as f:
    f.write('/* The court cam\'s head: head, neck, eyes, brows and lashes of the "mh2" player (MakeHuman / MPFB, CC0), shifted onto the fp27 skeleton.\n'
            '   Built by scripts/playerlab/hoops_head.py; do not edit by hand. */\n')
    f.write('window.HEAD_GLB_B64="' + base64.b64encode(data).decode() + '";\n')
print('head-mh2.js', round(len(data) * 4 / 3 / 1e6, 2), 'MB')
