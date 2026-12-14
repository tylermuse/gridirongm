#!/usr/bin/env python3
"""
Team Spotlight show: build the browser lip-sync mouth sprites (viseme mode).

For each host, takes his silent idle loop (public/show/lips/idle_<host>.mp4)
and his talking footage (talk_<host>_16.mp4), and writes:

  public/show/lips/visemes_<host>.png   one row of mouth patches (RGBA, feathered),
                                        sorted from closed to wide open
  public/show/lips/visemes_<host>.json  where a patch goes on the idle frame
                                        (ref coords), each patch's openness, and
                                        the idle loop's head motion per frame

How: the upper face (eyes, glasses, nose) of every frame is registered to the
idle loop's first frame (OpenCV ECC, affine). Talking frames are warped into
that reference, the mouth patch is cut out, colour-matched to the idle skin,
and scored by how open the mouth is (dark pixels inside the lips). Patches are
picked across the openness range, best-registered first. The idle loop's own
per-frame warp lets the player move the patch with the head as the loop plays.

Run: python3 scripts/show-visemes.py [marcus|tony]   (needs opencv-python, numpy)
"""
import json
import os
import sys

import cv2
import numpy as np

ROOT = os.path.join(os.path.dirname(__file__), '..', 'public', 'show', 'lips')

# Reference coordinates are pixels of the 480x480 idle frame.
HOSTS = {
    # upper-face box registered by ECC, mouth patch box, inner-mouth box (openness)
    'marcus': {'face': (168, 112, 284, 182), 'patch': (180, 168, 264, 232), 'inner': (204, 183, 240, 205)},
    # Tony's beard reads as "dark" like an open mouth, so his openness is how far
    # the lips have moved from his closed idle mouth instead.
    'tony': {'face': (140, 98, 252, 168), 'patch': (150, 160, 242, 242), 'inner': (178, 172, 214, 200), 'metric': 'diff'},
}
LEVELS = 8       # openness bins
PER_LEVEL = 2    # variants per bin (alternated by the player for variety)
FPS = 25


def frames(path):
    cap = cv2.VideoCapture(path)
    out = []
    while True:
        ok, f = cap.read()
        if not ok:
            break
        out.append(f)
    cap.release()
    return out


def register(ref_gray, img_gray, box, init=None):
    """Affine warp W (2x3) with img(W(x)) ~ ref(x) over the box; (W, score)."""
    x0, y0, x1, y1 = box
    mask = np.zeros_like(ref_gray, dtype=np.uint8)
    mask[y0:y1, x0:x1] = 255
    W = np.eye(2, 3, dtype=np.float32) if init is None else init.copy()
    crit = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-5)
    try:
        score, W = cv2.findTransformECC(ref_gray, img_gray, W, cv2.MOTION_AFFINE, crit, mask, 5)
    except cv2.error:
        return None, 0.0
    return W, float(score)


def feather(w, h):
    """Elliptical alpha with soft edges, 0..255."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((xx - (w - 1) / 2) / (w / 2)) ** 2 + ((yy - (h - 1) / 2) / (h / 2)) ** 2)
    a = np.clip((1.0 - d) / 0.35, 0, 1)  # solid core, ~35% soft rim
    return (a * a * (3 - 2 * a) * 255).astype(np.uint8)


def color_match(src, ref, mask):
    """Match src's per-channel mean/std to ref's over mask (Lab)."""
    s = cv2.cvtColor(src, cv2.COLOR_BGR2LAB).astype(np.float32)
    r = cv2.cvtColor(ref, cv2.COLOR_BGR2LAB).astype(np.float32)
    m = mask > 0
    for c in range(3):
        sm, ss = s[..., c][m].mean(), s[..., c][m].std() + 1e-3
        rm, rs = r[..., c][m].mean(), r[..., c][m].std() + 1e-3
        s[..., c] = (s[..., c] - sm) * (rs / ss) + rm
    return cv2.cvtColor(np.clip(s, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)


def build(host, cfg):
    idle = frames(os.path.join(ROOT, f'idle_{host}.mp4'))
    talk = frames(os.path.join(ROOT, f'talk_{host}_16.mp4'))
    ref = idle[0]
    ref_g = cv2.GaussianBlur(cv2.cvtColor(ref, cv2.COLOR_BGR2GRAY), (3, 3), 0)

    # Idle loop head motion, frame by frame (chained init for stability).
    idle_w = []
    W = None
    for f in idle:
        g = cv2.GaussianBlur(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), (3, 3), 0)
        W2, sc = register(ref_g, g, cfg['face'], W)
        if W2 is None or sc < 0.6:
            W2 = W if W is not None else np.eye(2, 3, dtype=np.float32)
        W = W2
        idle_w.append([round(float(v), 4) for v in W.flatten()])

    px0, py0, px1, py1 = cfg['patch']
    pw, ph = px1 - px0, py1 - py0
    ix0, iy0, ix1, iy1 = cfg['inner']
    skin = np.zeros((ph, pw), np.uint8)
    skin[:, :] = 255
    skin[iy0 - py0 - 4:iy1 - py0 + 4, ix0 - px0 - 6:ix1 - px0 + 6] = 0  # skin ring only
    ref_patch = ref[py0:py1, px0:px1]

    cands = []
    W = None
    for k, f in enumerate(talk):
        g = cv2.GaussianBlur(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), (3, 3), 0)
        W2, sc = register(ref_g, g, cfg['face'], W)
        if W2 is None or sc < 0.75:
            continue
        W = W2
        warped = cv2.warpAffine(f, W, (480, 480), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
        patch = warped[py0:py1, px0:px1]
        inner = cv2.cvtColor(warped[iy0:iy1, ix0:ix1], cv2.COLOR_BGR2HSV)[..., 2].astype(np.float32)
        lum_skin = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV)[..., 2][skin > 0].mean()
        if cfg.get('metric') == 'diff':
            a = cv2.cvtColor(warped[iy0:iy1, ix0:ix1], cv2.COLOR_BGR2LAB).astype(np.float32)
            b = cv2.cvtColor(ref[iy0:iy1, ix0:ix1], cv2.COLOR_BGR2LAB).astype(np.float32)
            openness = float(np.abs(a - b).sum(axis=2).mean())
        else:
            openness = float((inner < lum_skin * 0.55).mean())
        cands.append({'frame': k, 'score': sc, 'open': openness, 'patch': patch})
    if len(cands) < LEVELS * PER_LEVEL:
        sys.exit(f'{host}: only {len(cands)} usable talking frames')

    lo = np.percentile([c['open'] for c in cands], 3)
    hi = np.percentile([c['open'] for c in cands], 97)
    picked = []
    for b in range(LEVELS):
        a0 = lo + (hi - lo) * b / LEVELS
        a1 = lo + (hi - lo) * (b + 1) / LEVELS
        inbin = [c for c in cands if a0 <= c['open'] <= a1 + (1e-9 if b == LEVELS - 1 else 0)]
        inbin.sort(key=lambda c: -c['score'])
        chosen = []
        for c in inbin:  # variants at least ~1s apart in the footage
            if all(abs(c['frame'] - d['frame']) > FPS for d in chosen):
                chosen.append(c)
            if len(chosen) == PER_LEVEL:
                break
        while chosen and len(chosen) < PER_LEVEL:
            chosen.append(chosen[0])
        picked.extend(chosen)
    if len(picked) != LEVELS * PER_LEVEL:
        sys.exit(f'{host}: empty openness bins; widen the inner box')

    alpha = feather(pw, ph)
    tiles = []
    for c in picked:
        p = color_match(c['patch'], ref_patch, skin)
        tiles.append(np.dstack([p, alpha]))
    atlas = np.hstack(tiles)
    cv2.imwrite(os.path.join(ROOT, f'visemes_{host}.png'), atlas)
    span = max(1e-6, hi - lo)
    meta = {
        'size': 480, 'fps': FPS,
        'patch': {'x': px0, 'y': py0, 'w': pw, 'h': ph},
        'levels': LEVELS, 'perLevel': PER_LEVEL,
        'open': [round(min(1.0, max(0.0, (c['open'] - lo) / span)), 3) for c in picked],
        'idle': idle_w,
    }
    with open(os.path.join(ROOT, f'visemes_{host}.json'), 'w') as fh:
        json.dump(meta, fh, separators=(',', ':'))
    print(f'{host}: {len(cands)} usable talking frames, {len(picked)} patches, idle {len(idle_w)} frames')


if __name__ == '__main__':
    only = sys.argv[1:]
    for h, cfg in HOSTS.items():
        if not only or h in only:
            build(h, cfg)
