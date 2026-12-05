#!/usr/bin/env python3
"""Build public/rosters/nfl-2026-photos.json from the bundled 2026 roster.

The game stamps a player's photo once, at league import. This small index
(pid -> [name, headshot URL]) lets src/lib/data/photoBackfill.ts give existing
saves a headshot that was added to the roster file later, without downloading
the 36 MB roster again. Re-run after any change to imgURL values in
FBGM_NFL_Roster_2026_Updated.json; tests/unit/photoBackfill.test.ts fails if
the two drift apart.

Usage: python3 scripts/build_photo_index.py
"""
import json

ROSTER = 'public/rosters/FBGM_NFL_Roster_2026_Updated.json'
OUT = 'public/rosters/nfl-2026-photos.json'


def build(league):
    players = {}
    for p in league['players']:
        url = p.get('imgURL') or ''
        # Same rule as absoluteImageUrl() in leagueImport.ts.
        if not (url.startswith(('http://', 'https://', '//')) or url.startswith('data:image/')):
            continue
        players[str(p['pid'])] = [f"{p['firstName']} {p['lastName']}", url]
    return {'players': players}


def main():
    index = build(json.load(open(ROSTER, encoding='utf-8')))
    open(OUT, 'w', encoding='utf-8').write(json.dumps(index, ensure_ascii=False, separators=(',', ':')))
    print(f"{OUT}: {len(index['players'])} players")


if __name__ == '__main__':
    main()
