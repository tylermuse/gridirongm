#!/usr/bin/env python3
"""
One-off overall-rating calibration for the BS Hoops NBA roster files.

Run from the repo root:
    python3 apps/bs-basketball/scripts/calibrate_overalls.py            # main file
    python3 apps/bs-basketball/scripts/calibrate_overalls.py --dry-run  # print, don't write
    python3 apps/bs-basketball/scripts/calibrate_overalls.py PATH       # another roster file
then rebuild the stock-BBGM variant:  python3 apps/bs-basketball/scripts/build_vanilla_bbgm.py

Why: BS Hoops rates an imported player by the file's own (BBGM-formula) overall.
That formula is a weighted sum of attributes that leans on height, strength and
defensive IQ, so a low-usage rim-runner or a defensive wing lands next to a real
star (Mitchell Robinson 83, Jaden McDaniels 89, Luka Doncic 91). This pass
re-ranks NBA players by how good they actually are and moves each player's
attributes so the file's overall says so.

How:
  1. "Ability" per player = his real production over the last three seasons
     (2025-26 weighted most): per-game Game Score (volume), box plus-minus
     (quality, shrunk for small samples) and minutes per game (the coach's
     verdict), each as a z-score against the 2025-26 league.
  2. That is blended with the overall he has now. The production share grows
     with the minutes behind it (none below ~250 minutes, 80% at 1,800+), so
     rookies and deep-bench players keep the scouting-based number they had.
  3. Players are ranked by the blend and handed the EXISTING overalls in that
     order. The league's rating distribution is therefore unchanged - same
     number of 90s, same average - only who holds which number moves. Position
     plays no part.
  4. Every attribute except height is shifted by one amount per player until the
     BBGM formula lands on his new overall, so his shape (shooter, rebounder,
     passer) is kept.

Draft prospects and retired players are left alone. The file is stamped
(meta.bsOverallCalibration) and a second run is refused without --force, since
step 2 reads the current overall and a repeat would drift.
"""
import json, os, sys, statistics

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
MAIN = os.path.join(APP, 'public', 'rosters', 'BBGM_NBA_Roster_2026_Updated.json')

args = [a for a in sys.argv[1:] if not a.startswith('--')]
PATH = args[0] if args else MAIN
DRY = '--dry-run' in sys.argv
FORCE = '--force' in sys.argv

LAST = 2026                               # BBGM season of the newest full real season (2025-26)
SEASON_W = {LAST: 0.6, LAST - 1: 0.3, LAST - 2: 0.1}
MIN_SEASON_MIN = 250                      # a season below this says nothing
FULL_SAMPLE_MIN = 1800                    # weighted minutes for the full production share
MAX_PROD_SHARE = 0.8
PART_W = dict(gmsc=0.5, bpm=0.2, mpg=0.3)
BPM_SHRINK = 600                          # minutes of league-average play mixed into BPM

W = dict(hgt=(0.159, 47.5), stre=(0.0777, 50.2), spd=(0.123, 50.8), jmp=(0.051, 48.7), endu=(0.0632, 39.9),
         ins=(0.0126, 42.4), dnk=(0.0286, 49.5), ft=(0.0202, 47.0), tp=(0.0726, 47.1), oiq=(0.133, 46.8),
         diq=(0.159, 46.7), drb=(0.059, 54.8), pss=(0.062, 51.3), fg=(0.01, 47.0), reb=(0.01, 51.4))
SHIFT_KEYS = [k for k in W if k != 'hgt']


def bbgm_ovr(r):
    """BBGM's basketball overall (ovr.basketball.ts), unrounded. Same as bbgmOverall in leagueImport.ts."""
    p = 48.5 + sum(w * (r.get(k, m) - m) for k, (w, m) in W.items())
    if p >= 68:
        f = 8
    elif p >= 50:
        f = 4 + (p - 50) * 4 / 18
    elif p >= 42:
        f = -5 + (p - 42) * 9 / 8
    else:
        f = -5
    return p + f


def cur_row(p):
    rs = p['ratings']
    return rs[-1] if isinstance(rs, list) else rs


def pname(p):
    return p.get('name') or f"{p.get('firstName', '')} {p.get('lastName', '')}".strip()


def season_lines(p):
    """Regular-season totals per season (a traded player's team rows are summed)."""
    out = {}
    stats = p.get('stats') or []
    if isinstance(stats, dict):
        stats = [stats]
    for s in stats:
        if s.get('playoffs') or s.get('season') not in SEASON_W or not s.get('min'):
            continue
        t = out.setdefault(s['season'], dict(min=0, gp=0, gmsc=0.0, bpm=0.0))
        m = s['min']
        gmsc = (s.get('pts', 0) + 0.4 * s.get('fg', 0) - 0.7 * s.get('fga', 0) - 0.4 * (s.get('fta', 0) - s.get('ft', 0))
                + 0.7 * s.get('orb', 0) + 0.3 * s.get('drb', 0) + s.get('stl', 0) + 0.7 * s.get('ast', 0)
                + 0.7 * s.get('blk', 0) - 0.4 * s.get('pf', 0) - s.get('tov', 0))
        t['min'] += m
        t['gp'] += s.get('gp', 0)
        t['gmsc'] += gmsc
        t['bpm'] += (s.get('obpm', 0) + s.get('dbpm', 0)) * m
    res = {}
    for season, t in out.items():
        if t['min'] < MIN_SEASON_MIN or not t['gp']:
            continue
        res[season] = dict(min=t['min'], gmsc=t['gmsc'] / t['gp'], mpg=t['min'] / t['gp'],
                           bpm=(t['bpm'] / t['min']) * t['min'] / (t['min'] + BPM_SHRINK))
    return res


def shift_to(r, target):
    """Shift every non-height attribute by one amount so bbgm_ovr(r) == target (to the rounding)."""
    base = {k: r.get(k, W[k][1]) for k in SHIFT_KEYS}

    def at(d):
        t = dict(r)
        for k in SHIFT_KEYS:
            t[k] = max(0, min(100, round(base[k] + d)))
        return t
    lo, hi = -60.0, 60.0
    for _ in range(30):
        mid = (lo + hi) / 2
        if bbgm_ovr(at(mid)) < target:
            lo = mid
        else:
            hi = mid
    best = min((at(lo), at(hi)), key=lambda t: abs(bbgm_ovr(t) - target))
    for k in SHIFT_KEYS:
        r[k] = best[k]
    # The shift moves in steps of about one overall point; close the rest one attribute point at a time.
    for _ in range(12):
        gap = target - bbgm_ovr(r)
        if abs(gap) < 0.08:
            break
        step = 1 if gap > 0 else -1
        k = next((k for k in ('oiq', 'diq', 'spd', 'tp', 'pss', 'drb') if 0 <= r[k] + step <= 100 and W[k][0] <= abs(gap) * 1.6), None)
        if not k:
            break
        r[k] += step


def main():
    d = json.load(open(PATH))
    meta = d.setdefault('meta', {})
    if meta.get('bsOverallCalibration') and not FORCE:
        sys.exit(f'{os.path.basename(PATH)} is already calibrated ({meta["bsOverallCalibration"]}); pass --force to run again')

    pool = [p for p in d['players'] if p.get('tid', -9) >= -1 and p.get('ratings')]
    lines = {id(p): season_lines(p) for p in pool}

    ref = [l[LAST] for l in lines.values() if LAST in l]
    norm = {k: (statistics.mean(x[k] for x in ref), statistics.pstdev(x[k] for x in ref)) for k in PART_W}

    cur = {id(p): bbgm_ovr(cur_row(p)) for p in pool}
    cm, cs = statistics.mean(cur.values()), statistics.pstdev(cur.values())
    # Production z-scores are against NBA rotation players; the overall z-score is
    # against everyone incl. 400 free agents. Put production on the overall's scale
    # by matching the two among the players who have both.
    both = [p for p in pool if lines[id(p)]]

    def production(p):
        num = den = mins = 0.0
        for season, l in lines[id(p)].items():
            w = SEASON_W[season] * min(1.0, l['min'] / 1500)
            z = sum(PART_W[k] * (l[k] - norm[k][0]) / norm[k][1] for k in PART_W)
            num += w * z
            den += w
            mins += SEASON_W[season] * l['min']
        return num / den, mins / sum(SEASON_W.values())

    prod = {id(p): production(p) for p in both}
    pz = [v[0] for v in prod.values()]
    oz = [(cur[id(p)] - cm) / cs for p in both]
    pm, ps_, om, os_ = statistics.mean(pz), statistics.pstdev(pz), statistics.mean(oz), statistics.pstdev(oz)

    score = {}
    for p in pool:
        z_cur = (cur[id(p)] - cm) / cs
        if id(p) in prod:
            z, mins = prod[id(p)]
            z_prod = om + (z - pm) / ps_ * os_
            share = MAX_PROD_SHARE * min(1.0, mins / FULL_SAMPLE_MIN * sum(SEASON_W.values()) / SEASON_W[LAST] if LAST in lines[id(p)] else mins / FULL_SAMPLE_MIN)
            share = min(MAX_PROD_SHARE, share)
            score[id(p)] = share * z_prod + (1 - share) * z_cur
        else:
            score[id(p)] = z_cur

    ranked = sorted(pool, key=lambda p: -score[id(p)])
    values = sorted(cur.values(), reverse=True)
    rows = []
    for p, target in zip(ranked, values):
        before = cur[id(p)]
        if abs(target - before) >= 0.5:
            shift_to(cur_row(p), target)
        rows.append((pname(p), p.get('pos'), p.get('tid'), before, bbgm_ovr(cur_row(p))))

    print(f'{os.path.basename(PATH)}: {len(pool)} players, {sum(1 for r in rows if abs(r[4] - r[3]) >= 0.5)} moved')
    for i, (n, pos, tid, b, a) in enumerate(rows[:int(next((x.split("=")[1] for x in sys.argv if x.startswith("--top=")), 60))]):
        print(f'{i + 1:3d}  {a:5.1f} ({a - b:+5.1f})  {pos:3s} {n}')
    watch = [x.split('=')[1].split(',') for x in sys.argv if x.startswith('--watch=')]
    for w in (watch[0] if watch else []):
        for i, (n, pos, tid, b, a) in enumerate(rows):
            if w.lower() in n.lower():
                print(f'{i + 1:3d}  {a:5.1f} ({a - b:+5.1f})  {pos:3s} {n}')

    if DRY:
        return
    meta['bsOverallCalibration'] = f'production-blend v1, seasons {LAST - 2}-{LAST}'
    with open(PATH, 'w') as f:
        json.dump(d, f, ensure_ascii=False, allow_nan=False)
    print('written')


if __name__ == '__main__':
    main()
