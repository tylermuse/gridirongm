#!/usr/bin/env python3
"""Repair the skill ratings of the players added by the May 2026 ESPN
reconciliation (PR #33).

Those ~726 depth players (practice squad, camp bodies, free agents) were
written with a sensible overall (35-55) but skill ratings that have nothing to
do with it: a 45 OVR running back with 95 carrying and 97 elusiveness, 35 OVR
defensive linemen with 98 pass rush, 42 OVR receivers with 97 hands. The game
shows and simulates the skill ratings, so they looked like a bug on the player
card and played far above their overall.

They are recognisable by their single ratings row: locked, season 2022. Each
one takes the skill profile of a normally-built player at the same position
with about the same overall (picked deterministically from the pid), so the
profile is internally coherent. Overall, potential, position and the height
rating (it comes from the player's real height) are kept.

Idempotent: a repaired row is marked bsRatingsRepaired and skipped next run.
Run build_vanilla_fbgm.py afterwards and bump cacheBust in rosters/page.tsx.
"""
import hashlib, json, sys
from collections import defaultdict

ROSTER = "public/rosters/FBGM_NFL_Roster_2026_Updated.json"
SKILLS = ["stre", "spd", "endu", "thv", "thp", "tha", "bsc", "elu", "rtr", "hnd",
          "rbk", "pbk", "pcv", "tck", "prs", "rns", "kpw", "kac", "ppw", "pac"]
MIN_DONORS = 8


def is_reconciled(p):
    rs = p.get("ratings") or []
    if len(rs) != 1:
        return False
    r = rs[0]
    return bool(r.get("locked")) and r.get("season") == 2022 and not r.get("bsRatingsRepaired")


def main():
    d = json.load(open(ROSTER))
    donors = defaultdict(list)  # pos -> [(ovr, pid, rating row)]
    targets = []
    for p in d["players"]:
        if is_reconciled(p):
            targets.append(p)
        elif p.get("ratings") and not p["ratings"][-1].get("bsRatingsRepaired"):
            r = p["ratings"][-1]
            if all(k in r for k in SKILLS) and "ovr" in r:
                donors[r["pos"]].append((r["ovr"], p["pid"], r))
    for pos in donors:
        donors[pos].sort(key=lambda t: (t[0], t[1]))

    fixed = defaultdict(int)
    for p in targets:
        r = p["ratings"][0]
        pool = donors.get(r["pos"])
        if not pool:
            continue
        width = 1
        while True:
            near = [t for t in pool if abs(t[0] - r["ovr"]) <= width]
            if len(near) >= MIN_DONORS or width > 40:
                break
            width += 1
        if not near:
            continue
        h = int(hashlib.md5(f"ratings-repair-{p['pid']}".encode()).hexdigest(), 16)
        donor = near[h % len(near)][2]
        for k in SKILLS:
            r[k] = donor[k]
        # Off-position overalls follow the new skills; own position keeps its overall.
        if isinstance(donor.get("ovrs"), dict):
            r["ovrs"] = dict(donor["ovrs"])
            r["ovrs"][r["pos"]] = r["ovr"]
        if isinstance(donor.get("pots"), dict):
            r["pots"] = dict(donor["pots"])
            r["pots"][r["pos"]] = r.get("pot", r["ovr"])
        r["skills"] = []
        r["bsRatingsRepaired"] = True
        fixed[r["pos"]] += 1

    if "--dry-run" not in sys.argv:
        json.dump(d, open(ROSTER, "w"), ensure_ascii=False, allow_nan=False)
    print(json.dumps({"repaired": sum(fixed.values()), "byPos": dict(fixed)}))


if __name__ == "__main__":
    main()
