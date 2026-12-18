#!/usr/bin/env python3
"""Fail if a BBGM NBA roster file is not consistent with CURRENT_SEASON.

Errors (exit 1):
  - startingSeason / gameAttributes.season are not CURRENT_SEASON
  - a player's latest ratings row is not for CURRENT_SEASON
  - a signed player's or free agent's contract expired before CURRENT_SEASON
  - a draftee from two drafts ago (the 2025 class in 2027) would still be a
    rookie in BBGM: no earlier season with games played. Players the stats
    source confirms never played (meta.statsBackfill) are exempt; players with
    no srID cannot be checked and are only warned about.
  - draft years: prospects must be in a future class (>= CURRENT_SEASON), every
    other player in a past one
  - draft picks or active-team season rows are not on CURRENT_SEASON
  - an implausible age for the current season
Warnings never fail the run.

Usage: python3 validate_roster.py [FILE ...]   (default: all three roster files)
"""
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from season_config import ALL_ROSTERS, CURRENT_SEASON, PREV_SEASON, ROOKIE_SCALE_YEARS

PROSPECT, RETIRED, FREE_AGENT = -2, -3, -1
ROOKIE_CLASS = PREV_SEASON        # 2026 draftees: the real rookies of 2026-27
SOPHOMORE_CLASS = PREV_SEASON - 1  # 2025 draftees: must NOT be rookies


def name(p):
    return p.get('name') or f"{p.get('firstName', '')} {p.get('lastName', '')}".strip()


def is_rookie_in_bbgm(p, season=CURRENT_SEASON):
    return not any(r.get('season', season) < season and (r.get('gp') or 0) > 0 for r in p.get('stats') or [])


def validate(d):
    """Returns (errors, warnings): dicts of check name -> list of messages."""
    err, warn = {}, {}
    e = lambda k, m: err.setdefault(k, []).append(m)
    w = lambda k, m: warn.setdefault(k, []).append(m)
    ga = d.get('gameAttributes') or {}
    if d.get('startingSeason') != CURRENT_SEASON:
        e('startingSeason', f"startingSeason is {d.get('startingSeason')}, expected {CURRENT_SEASON}")
    if ga.get('season') != CURRENT_SEASON:
        e('gameAttributes.season', f"gameAttributes.season is {ga.get('season')}, expected {CURRENT_SEASON}")
    exempt = set(((d.get('meta') or {}).get('statsBackfill') or {}).get('noGamesBeforeCurrentSeason') or [])

    for p in d['players']:
        tid, n = p.get('tid'), name(p)
        rs = p.get('ratings') or []
        if not rs or rs[-1].get('season') != CURRENT_SEASON:
            e('ratings', f"{n}: latest ratings row is {rs[-1].get('season') if rs else None}")
        if sum(1 for r in rs if r.get('season') == CURRENT_SEASON) > 1:
            e('ratings', f'{n}: more than one {CURRENT_SEASON} ratings row')
        dy = (p.get('draft') or {}).get('year')
        if tid == PROSPECT:
            if not isinstance(dy, int) or dy < CURRENT_SEASON:
                e('draft.year', f'{n}: prospect with draft.year {dy}')
            if isinstance(dy, int) and not 17 <= dy - p['born']['year'] <= 26:
                e('born.year', f"{n}: prospect aged {dy - p['born']['year']} at the {dy} draft")
            continue
        if tid == RETIRED:
            continue
        if not isinstance(dy, int) or dy > PREV_SEASON:
            e('draft.year', f'{n}: draft.year {dy} is not a past draft')
        age = CURRENT_SEASON - p['born']['year']
        if not 18 <= age <= 45 or (isinstance(dy, int) and dy - p['born']['year'] < 17):
            e('born.year', f"{n}: age {age} in {CURRENT_SEASON}, born {p['born']['year']}, drafted {dy}")
        c = p.get('contract') or {}
        if c.get('exp', 0) < CURRENT_SEASON:
            e('contract.exp', f"{n}: contract expired ({c.get('exp')})")
        if dy == SOPHOMORE_CLASS and is_rookie_in_bbgm(p):
            if not p.get('srID'):
                w('rookie (unverifiable, no srID)', n)
            elif p['srID'] not in exempt:
                e('rookie', f'{n}: {dy} draftee has no season with games played before {CURRENT_SEASON}')
        if dy == ROOKIE_CLASS and not is_rookie_in_bbgm(p):
            e('rookie', f'{n}: {dy} draftee already has games played before {CURRENT_SEASON}')
        rd = (p.get('draft') or {}).get('round')
        if tid >= 0 and rd in ROOKIE_SCALE_YEARS and dy in (ROOKIE_CLASS, SOPHOMORE_CLASS) \
                and c.get('exp') != dy + ROOKIE_SCALE_YEARS[rd]:
            w('rookie-scale contract end', f"{n}: {dy} round {rd} pick, exp {c.get('exp')} (scale ends {dy + ROOKIE_SCALE_YEARS[rd]})")

    for dp in d.get('draftPicks') or []:
        if isinstance(dp.get('season'), int) and dp['season'] < CURRENT_SEASON:
            e('draftPicks', f"pick {dp.get('dpid')}: season {dp['season']}")
    if d.get('draftPicks') and min(dp['season'] for dp in d['draftPicks'] if isinstance(dp.get('season'), int)) != CURRENT_SEASON:
        e('draftPicks', f'no {CURRENT_SEASON} draft picks')
    for t in d['teams']:
        if t.get('disabled'):
            continue
        last = (t.get('seasons') or [{}])[-1].get('season')
        if last != CURRENT_SEASON:
            e('teamSeasons', f"{t['abbrev']}: latest seasons row is {last}")
    for rp in d.get('releasedPlayers') or []:
        if (rp.get('contract') or {}).get('exp', CURRENT_SEASON) < CURRENT_SEASON:
            w('releasedPlayers (expired dead money)', f"pid {rp.get('pid')}")
    return err, warn


def main():
    files = sys.argv[1:] or ALL_ROSTERS
    failed = False
    for f in files:
        d = json.load(open(f))
        err, warn = validate(d)
        soph = [p for p in d['players'] if p.get('tid', RETIRED) >= FREE_AGENT and (p.get('draft') or {}).get('year') == SOPHOMORE_CLASS]
        print(f"{'FAIL' if err else 'PASS'}  {os.path.basename(f)}  (season {CURRENT_SEASON}; {len(d['players'])} players; "
              f"{SOPHOMORE_CLASS} class: {sum(1 for p in soph if not is_rookie_in_bbgm(p))}/{len(soph)} past their rookie year)")
        for k, msgs in err.items():
            print(f'  ERROR {k}: {len(msgs)}')
            for m in msgs[:8]:
                print(f'    - {m}')
            if len(msgs) > 8:
                print(f'    … {len(msgs) - 8} more')
        for k, msgs in warn.items():
            print(f"  warn  {k}: {len(msgs)}" + (f" — {'; '.join(msgs[:4])}" if len(msgs) <= 4 else ''))
        failed = failed or bool(err)
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
