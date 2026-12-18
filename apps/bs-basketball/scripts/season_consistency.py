#!/usr/bin/env python3
"""Keep a BBGM NBA roster file consistent with season_config.CURRENT_SEASON.

Why this exists: the file was rolled from the 2026 offseason into the 2026-27
regular season without the 2025-26 stat rows. BBGM decides who is a rookie from
stats, not from the draft year: a player is a rookie while he has no earlier
season with games played (zengm processAwards.ts), and "Experience" on the
player page counts seasons with games played. With no 2025-26 rows, every 2025
draftee (Cooper Flagg, Kon Knueppel, ...) was Rookie-of-the-Year eligible again
in 2026-27 and every veteran showed one year of experience too few.

apply() is idempotent and does three things:
  1. top-level startingSeason = CURRENT_SEASON (was left on the previous season;
     gameAttributes.startingSeason stays at the first season of the league
     history, which is what BBGM expects there).
  2. adds the real PREV_SEASON regular-season/playoff stat rows for every
     player who has none, from BBGM's own real-player dataset keyed by srID —
     the same source the older stat rows in the file came from. Ratings,
     rosters and contracts are not touched.
  3. signed players and free agents cannot belong to a draft class that has not
     happened yet: draft.year is capped at PREV_SEASON (prospects are skipped).

Usage:
  python3 season_consistency.py [--stats PATH] [--dry-run] [FILE ...]
With no FILE it fixes the main roster. --stats (or $BBGM_REAL_STATS) points at
a local real-player-stats.basketball.json; otherwise it is downloaded once.
"""
import json, os, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from season_config import CURRENT_SEASON, PREV_SEASON, ROSTER

STATS_URL = 'https://raw.githubusercontent.com/zengm-games/zengm/master/data/real-player-stats.basketball.json'
STATS_SOURCE = 'Basketball GM real-player-stats.basketball.json (zengm-games/zengm)'
# BBGM's dataset abbreviations that differ from the ones in the roster file.
ABBREV = {'GS': 'GSW', 'NOL': 'NOP', 'NYC': 'NYK', 'PHO': 'PHX', 'SA': 'SAS'}
PROSPECT, RETIRED = -2, -3


def load_real_stats(path=None):
    path = path or os.environ.get('BBGM_REAL_STATS')
    if not path:
        path = os.path.join(tempfile.gettempdir(), 'bbgm-real-player-stats.basketball.json')
        if not os.path.exists(path):
            subprocess.run(['curl', '-fsSL', '--retry', '3', '-o', path + '.part', STATS_URL], check=True)
            os.replace(path + '.part', path)
    return json.load(open(path))['stats']


def played_before(p, season):
    """BBGM's rookie test: any earlier season with games played."""
    return any(r.get('season', season) < season and (r.get('gp') or 0) > 0 for r in p.get('stats') or [])


def backfill_prev_season_stats(d, stats, log):
    tid_of = {t['abbrev']: t['tid'] for t in d['teams'] if not t.get('disabled')}
    players = rows = 0
    no_games = []
    for p in d['players']:
        sid = p.get('srID')
        if not sid or p.get('tid') == PROSPECT:
            continue
        cur = p.get('stats') or []
        if any(r.get('season') == PREV_SEASON for r in cur):
            continue
        add = []
        for r in stats.get(sid, []):
            if r.get('season') != PREV_SEASON:
                continue
            tid = tid_of.get(ABBREV.get(r['abbrev'], r['abbrev']))
            if tid is None:
                raise SystemExit(f"season_consistency: unknown team {r['abbrev']!r} in the {PREV_SEASON} stats of {sid}")
            row = {'playoffs': bool(r.get('playoffs')), 'season': PREV_SEASON, 'tid': tid}
            row.update({k: v for k, v in r.items() if k not in ('abbrev', 'playoffs', 'season')})
            add.append(row)
        if add:
            # Stat rows are chronological; nothing in the file is newer than PREV_SEASON yet.
            at = next((i for i, r in enumerate(cur) if r.get('season', 0) > PREV_SEASON), len(cur))
            cur[at:at] = add
            p['stats'] = cur
            players += 1
            rows += len(add)
        elif p.get('tid', RETIRED) != RETIRED and (p.get('draft') or {}).get('year', 0) < CURRENT_SEASON - 1 \
                and not played_before(p, CURRENT_SEASON):
            no_games.append(sid)
    d.setdefault('meta', {})['statsBackfill'] = {
        'season': PREV_SEASON, 'source': STATS_SOURCE,
        # Drafted before the last draft but with no NBA game on record: still a
        # rookie by BBGM's (and the NBA's) definition. validate_roster.py exempts them.
        'noGamesBeforeCurrentSeason': sorted(no_games),
    }
    log.append(f'Stats: added {rows} real {PREV_SEASON - 1}-{str(PREV_SEASON)[2:]} stat rows for {players} players '
               f'({len(no_games)} earlier draftees have no NBA games yet)')
    return players, rows


def apply(d, log, stats_path=None):
    """Mutates d. Returns a dict of change counts per field."""
    counts = {'startingSeason': 0, 'statsPlayers': 0, 'statsRows': 0, 'draftYear': 0}
    if d.get('startingSeason') != CURRENT_SEASON:
        log.append(f"startingSeason {d.get('startingSeason')} → {CURRENT_SEASON}")
        d['startingSeason'] = CURRENT_SEASON
        counts['startingSeason'] = 1
    if ((d.get('meta') or {}).get('statsBackfill') or {}).get('season') != PREV_SEASON:
        counts['statsPlayers'], counts['statsRows'] = backfill_prev_season_stats(d, load_real_stats(stats_path), log)
    for p in d['players']:
        dr = p.get('draft') or {}
        if p.get('tid') != PROSPECT and isinstance(dr.get('year'), int) and dr['year'] > PREV_SEASON:
            dr['year'] = PREV_SEASON
            counts['draftYear'] += 1
    if counts['draftYear']:
        log.append(f"draft.year capped at {PREV_SEASON} for {counts['draftYear']} non-prospects")
    return counts


def main():
    args = sys.argv[1:]
    dry = '--dry-run' in args
    stats_path = args[args.index('--stats') + 1] if '--stats' in args else None
    files = [a for i, a in enumerate(args) if not a.startswith('--') and (i == 0 or args[i - 1] != '--stats')] or [ROSTER]
    for f in files:
        d = json.load(open(f))
        log = []
        counts = apply(d, log, stats_path)
        print(f'{os.path.basename(f)}: {counts}')
        for line in log:
            print(f'  - {line}')
        if not dry and any(counts.values()):
            json.dump(d, open(f, 'w'), ensure_ascii=False, allow_nan=False)


if __name__ == '__main__':
    main()
