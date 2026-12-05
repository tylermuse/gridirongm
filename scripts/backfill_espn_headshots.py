#!/usr/bin/env python3
"""Fill missing headshots on rostered players in the 2026 NFL roster files.

A real player with an empty imgURL gets a made-up face in the game (PlayerAvatar
treats "no photo" as "fictional player"). This pulls every team's current roster
from ESPN, matches our photo-less rostered players by name, and writes the ESPN
headshot URL in the same combiner format the rest of the file uses.

A match is written only when:
  - the normalized name matches exactly one ESPN player, and
  - ESPN has him on the same team, or (if he changed teams) his college or
    birth year also matches, and
  - the headshot image itself loads.
Everyone else is left alone and listed in the report.

Usage: python3 scripts/backfill_espn_headshots.py [--dry-run]
"""
import collections
import concurrent.futures as cf
import json
import re
import sys
import unicodedata
import urllib.request

ROSTERS = [
    'public/rosters/FBGM_NFL_Roster_2026_Updated.json',
    'public/rosters/FBGM_NFL_Roster_2026_Vanilla.json',
    'public/rosters/FBGM_NFL_Roster_2026_Week1.json',
]
API = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl'
UA = {'User-Agent': 'Mozilla/5.0'}
# ESPN abbreviation -> roster-file abbreviation, where they differ (none today).
ABBR = {}


def get_json(url):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20))


def norm(name):
    n = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode().lower()
    n = re.sub(r"[.'’-]", '', n)
    n = re.sub(r'\b(jr|sr|ii|iii|iv|v)\b', '', n)
    return ' '.join(n.split())


def norm_college(c):
    c = norm(c or '')
    c = re.sub(r'\b(university|of|the|state|st)\b', '', c)
    return ' '.join(c.split())


def headshot_url(espn_id):
    return f'https://a.espncdn.com/combiner/i?img=/i/headshots/nfl/players/full/{espn_id}.png&h=300&w=200&scale=crop'


def image_loads(espn_id):
    url = f'https://a.espncdn.com/i/headshots/nfl/players/full/{espn_id}.png'
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers=UA, method='HEAD'), timeout=15)
        return r.status == 200 and r.headers.get('Content-Type', '').startswith('image/')
    except Exception:
        return False


def has_photo(p):
    return (p.get('imgURL') or '').startswith(('http', 'data:'))


def espn_players():
    teams = [t['team'] for t in get_json(f'{API}/teams?limit=40')['sports'][0]['leagues'][0]['teams']]

    def roster(t):
        abbr = ABBR.get(t['abbreviation'], t['abbreviation'])
        r = get_json(f"{API}/teams/{t['id']}/roster")
        return [(abbr, a) for g in r['athletes'] for a in g['items']]

    with cf.ThreadPoolExecutor(8) as ex:
        return [x for lst in ex.map(roster, teams) for x in lst]


def main():
    dry = '--dry-run' in sys.argv
    by_name = collections.defaultdict(list)
    for abbr, a in espn_players():
        by_name[norm(a['fullName'])].append((abbr, a))

    # Decide once, from the main file, then apply the same pid -> URL map to all
    # three (they share pids).
    main_file = json.load(open(ROSTERS[0], encoding='utf-8'))
    abbrev = {t['tid']: t['abbrev'] for t in main_file['teams']}
    report = collections.defaultdict(list)
    candidates = {}
    for p in main_file['players']:
        if p['tid'] < 0 or has_photo(p):
            continue
        name = f"{p['firstName']} {p['lastName']}"
        label = f"{name} ({abbrev[p['tid']]})"
        matches = by_name.get(norm(name), [])
        if not matches:
            report['not on an ESPN roster'].append(label)
            continue
        if len(matches) > 1:
            report['name matches several ESPN players'].append(label)
            continue
        abbr, a = matches[0]
        if abbr != abbrev[p['tid']]:
            college_ok = norm_college(p.get('college')) and norm_college(p.get('college')) == norm_college((a.get('college') or {}).get('name'))
            born_ok = str(p.get('born', {}).get('year')) == (a.get('dateOfBirth') or '')[:4]
            if not (college_ok or born_ok):
                report['different team, identity not confirmed'].append(f'{label} vs ESPN {abbr}')
                continue
        candidates[p['pid']] = (label, a['id'], name)

    with cf.ThreadPoolExecutor(16) as ex:
        loads = dict(zip(candidates, ex.map(lambda pid: image_loads(candidates[pid][1]), candidates)))
    fills = {}
    for pid, (label, espn_id, name) in candidates.items():
        if loads[pid]:
            fills[pid] = (headshot_url(espn_id), name)
        else:
            report['ESPN headshot does not load'].append(label)

    print(f'filled: {len(fills)}')
    for reason, labels in sorted(report.items()):
        print(f'{reason}: {len(labels)}')
        for l in sorted(labels):
            print(f'  {l}')
    if dry:
        return

    for path in ROSTERS:
        league = main_file if path == ROSTERS[0] else json.load(open(path, encoding='utf-8'))
        n = 0
        for p in league['players']:
            fill = fills.get(p['pid'])
            if fill and not has_photo(p) and f"{p['firstName']} {p['lastName']}" == fill[1]:
                p['imgURL'] = fill[0]
                n += 1
        # Same serialization the files already use, so the diff is only the URLs.
        open(path, 'w', encoding='utf-8').write(json.dumps(league, ensure_ascii=False))
        print(f'{path}: {n} players updated')
    # Existing saves pick the new photos up from this index.
    import build_photo_index
    build_photo_index.main()


if __name__ == '__main__':
    main()
