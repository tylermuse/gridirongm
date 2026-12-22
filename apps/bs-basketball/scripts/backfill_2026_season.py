#!/usr/bin/env python3
"""
Backfill the real 2025-26 NBA season (BBGM season 2026) into the NBA roster files.

The base file was a 2025-26 *preseason* roster that BS Hoops rolled straight
into the 2026 offseason and then the 2026-27 season, so the 2025-26 season was
never in it: no player stat lines for 2026, every team 0-0 for 2026, no 2026
playoff bracket or awards. Basketball GM shows that as a hole in every
player's career table and in league history.

  python3 apps/bs-basketball/scripts/backfill_2026_season.py --fetch [--cache DIR]
      Download the 2025-26 pages from Basketball-Reference (plus ESPN's
      double-double counts) and rebuild scripts/data/nba_2026_season.json.
      --cache DIR reuses/saves the raw pages there.

  python3 apps/bs-basketball/scripts/backfill_2026_season.py
      Apply scripts/data/nba_2026_season.json to the main roster file and the
      frozen opening-night file, rebuild the stock-BBGM variant, and bump the
      rosters-page cache keys. Idempotent: re-running changes nothing.

weekly_roster_update.py calls apply() on every run (offline, from the cached
JSON) so a player the refresh creates later still gets his 2025-26 line.

What goes in, per player (matched by Basketball-Reference id, else by name):
  - one regular-season row per team he played for, in order, and one playoff
    row: box totals, PER, win shares, BPM, VORP, usage and rebound/assist
    rates, ORtg/DRtg, on-court +/- per 100 and on-off, EWA, triple-doubles
  - `dd` is ESPN's season double-double count (split across a traded player's
    teams by games played); `pm` is on-court +/- per 100 scaled by team pace
    and minutes (a close estimate — the exact total isn't published per team)
  - per-game highs (ptsMax etc.) are left out; BBGM treats them as optional
  - his 2026 awards (MVP, All-League, All-Star, title, ...)
Per team: the real 2025-26 record with home/away/division/conference splits and
playoff rounds won. League: the 2026 playoff bracket and awards page.
"""
import datetime, html, json, os, re, subprocess, sys, time, unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.abspath(os.path.join(HERE, '..'))
DATA = os.path.join(HERE, 'data', 'nba_2026_season.json')
MAIN = os.path.join(APP, 'public', 'rosters', 'BBGM_NBA_Roster_2026_Updated.json')
OPENING = os.path.join(APP, 'public', 'rosters', 'BBGM_NBA_Roster_2026_OpeningNight.json')
PAGE = os.path.join(APP, 'src', 'app', 'rosters', 'page.tsx')

SEASON = 2026
BBREF = 'https://www.basketball-reference.com/'
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
PAGES = {
    'totals': f'leagues/NBA_{SEASON}_totals.html', 'advanced': f'leagues/NBA_{SEASON}_advanced.html',
    'per_poss': f'leagues/NBA_{SEASON}_per_poss.html', 'pbp': f'leagues/NBA_{SEASON}_play-by-play.html',
    'season': f'leagues/NBA_{SEASON}.html', 'playoffs': f'playoffs/NBA_{SEASON}.html',
    'standings': f'leagues/NBA_{SEASON}_standings.html', 'all_rookie': 'awards/all_rookie.html',
    'ecf_mvp': 'awards/ecf_mvp.html', 'wcf_mvp': 'awards/wcf_mvp.html', 'all_star_mvp': 'awards/all_star_mvp.html',
}
ESPN_BY = ('https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?region=us&lang=en'
           '&contentorigin=espn&isqualified=false&page=1&limit=700&season={season}&seasontype={stype}')
TEAM_ALIAS = {'BRK': 'BKN', 'CHO': 'CHA', 'PHO': 'PHX'}   # Basketball-Reference -> roster file
SEASON_LABEL = f'{SEASON - 1}-{str(SEASON)[2:]}'
MIN_GAMES_LEADER = 58   # NBA per-game leader qualification (70% of 82)
# BBGM's position replacement levels for EWA (zengm: player/value advanced stats).
PRL = {'PG': 11, 'SG': 10.5, 'SF': 10.5, 'PF': 11.5, 'C': 10.6, 'G': 10.75, 'F': 11}
DIV_COL = {0: 'A', 1: 'C', 2: 'SE', 3: 'SW', 4: 'NW', 5: 'P'}   # file did -> standings column
CONF_COL = {0: 'E', 1: 'W'}
AWARD_TOKENS = {
    'MVP-1': 'Most Valuable Player', 'ROY-1': 'Rookie of the Year', 'DPOY-1': 'Defensive Player of the Year',
    'MIP-1': 'Most Improved Player', '6MOY-1': 'Sixth Man of the Year', 'AS': 'All-Star',
    'NBA1': 'First Team All-League', 'NBA2': 'Second Team All-League', 'NBA3': 'Third Team All-League',
    'DEF1': 'First Team All-Defensive', 'DEF2': 'Second Team All-Defensive',
}
# Key order of a BBGM stats row, matching the rows already in the file.
BOX = ['gp', 'gs', 'min', 'fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ba', 'ast', 'stl', 'blk', 'tov', 'pf', 'pts',
       'pm', 'pm100', 'onOff100', 'per', 'ortg', 'drtg', 'orbp', 'drbp', 'trbp', 'astp', 'stlp', 'blkp', 'usgp',
       'ows', 'dws', 'obpm', 'dbpm', 'vorp', 'ewa', 'dd', 'td']


def norm(name):
    s = unicodedata.normalize('NFKD', name or '').encode('ascii', 'ignore').decode().lower()
    s = re.sub(r'[^a-z ]', '', s.replace('-', ' '))
    s = re.sub(r'\b(jr|sr|ii|iii|iv|v)\b', '', s)
    return re.sub(r'\s+', ' ', s).strip()


# ---------- fetch + parse (--fetch) ----------
def get(url, cache, name):
    path = os.path.join(cache, name) if cache else None
    if path and os.path.exists(path) and os.path.getsize(path) > 1000:
        return open(path, encoding='utf-8', errors='replace').read()
    time.sleep(4)   # Basketball-Reference allows ~20 requests a minute
    r = subprocess.run(['curl', '-s', '--compressed', '--max-time', '40', '-A', UA, url], capture_output=True)
    body = r.stdout.decode('utf-8', 'replace')
    if len(body) < 1000:
        sys.exit(f'Fetch failed: {url}')
    if path:
        os.makedirs(cache, exist_ok=True)
        open(path, 'w', encoding='utf-8').write(body)
    return body


def text(s):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s))).strip()


def table(page, table_id):
    """Rows of a Basketball-Reference table as dicts keyed by data-stat (+ _id, _team)."""
    page = page.replace('<!--', '').replace('-->', '')
    m = re.search(r'<table[^>]*id="%s"[^>]*>(.*?)</table>' % re.escape(table_id), page, re.S)
    if not m:
        sys.exit(f'Table {table_id} not found')
    out = []
    for r in re.findall(r'<tr[^>]*>(.*?)</tr>', m.group(1), re.S):
        row = {k: text(v) for k, v in re.findall(r'<t[dh][^>]*data-stat="([^"]+)"[^>]*>(.*?)</t[dh]>', r, re.S)}
        pid = re.search(r'data-append-csv="([a-z0-9]+)"', r) or re.search(r'/players/./([a-z0-9]+)\.html', r)
        tm = re.search(r'/teams/([A-Z]{3})/', r)
        row['_id'] = pid.group(1) if pid else None
        row['_team'] = TEAM_ALIAS.get(tm.group(1), tm.group(1)) if tm else None
        out.append(row)
    return out


def num(v, default=0):
    v = (v or '').strip().replace('+', '')
    if v in ('', '-', '—'):
        return default
    try:
        f = float(v)
    except ValueError:
        return default
    return int(f) if f == int(f) and '.' not in v else f


def split_total(total, weights):
    """Split an integer across rows in proportion to weights (largest remainder)."""
    s = sum(weights)
    if not s or not total:
        return [0] * len(weights)
    raw = [total * w / s for w in weights]
    out = [int(x) for x in raw]
    for i in sorted(range(len(raw)), key=lambda i: raw[i] - out[i], reverse=True)[: total - sum(out)]:
        out[i] += 1
    return out


def espn_double_doubles(cache, stype):
    name = f'espn_by_{stype}.json'
    raw = get(ESPN_BY.format(season=SEASON, stype=stype), cache, name)
    d = json.loads(raw)
    cats = {c['name']: c['names'] for c in d['categories']}
    i = cats['general'].index('doubleDouble')
    out, dup = {}, set()
    for a in d.get('athletes', []):
        k = norm(a['athlete'].get('displayName'))
        gen = next(c for c in a['categories'] if c['name'] == 'general')
        if k in out:
            dup.add(k)
        out[k] = int(gen['values'][i] or 0)
    for k in dup:
        out.pop(k, None)
    return out


def build(cache):
    pg = {k: get(BBREF + v, cache, k + '.html') for k, v in PAGES.items()}

    pace = {}
    for key, src in (('reg', pg['season']), ('po', pg['playoffs'])):
        pace[key] = {r['_team']: num(r.get('pace')) for r in table(src, 'advanced-team') if r['_team']}

    players = {}
    for key, suffix in (('reg', ''), ('po', '_post')):
        rows = {}
        for r in table(pg['totals'], 'totals_stats' + suffix):
            sid, tm = r['_id'], r.get('team_name_abbr', '')
            if not sid:
                continue
            p = players.setdefault(sid, {'name': r['name_display'], 'pos': r.get('pos', ''), 'age': num(r.get('age')),
                                         'reg': [], 'po': [], 'awards': []})
            for tok in (r.get('awards') or '').split(','):
                tok = tok.strip()
                typ = AWARD_TOKENS.get(tok) or ('Finals MVP' if tok == 'Finals MVP-1' else None)
                if typ and typ not in p['awards']:
                    p['awards'].append(typ)
            if re.fullmatch(r'\dTM', tm) or not r['_team']:
                continue   # multi-team total line
            row = {'team': r['_team'], 'pos': r.get('pos', ''), 'gp': num(r['games']), 'gs': num(r.get('games_started')),
                   'min': num(r['mp']), 'fg': num(r['fg']), 'fga': num(r['fga']), 'tp': num(r['fg3']), 'tpa': num(r['fg3a']),
                   'ft': num(r['ft']), 'fta': num(r['fta']), 'orb': num(r['orb']), 'drb': num(r['drb']), 'ast': num(r['ast']),
                   'stl': num(r['stl']), 'blk': num(r['blk']), 'tov': num(r['tov']), 'pf': num(r['pf']), 'pts': num(r['pts']),
                   'td': num(r.get('tpl_dbl'))}
            p[key].append(row)
            rows[(sid, r['_team'])] = row
        for r in table(pg['advanced'], 'advanced' + suffix):
            row = rows.get((r['_id'], r['_team']))
            if row is not None and not re.fullmatch(r'\dTM', r.get('team_name_abbr', '')):
                row.update(per=num(r['per']), orbp=num(r['orb_pct']), drbp=num(r['drb_pct']), trbp=num(r['trb_pct']),
                           astp=num(r['ast_pct']), stlp=num(r['stl_pct']), blkp=num(r['blk_pct']), usgp=num(r['usg_pct']),
                           ows=num(r['ows']), dws=num(r['dws']), obpm=num(r['obpm']), dbpm=num(r['dbpm']), vorp=num(r['vorp']))
        for r in table(pg['per_poss'], 'per_poss' + suffix):
            row = rows.get((r['_id'], r['_team']))
            if row is not None and not re.fullmatch(r'\dTM', r.get('team_name_abbr', '')):
                row.update(ortg=num(r['off_rtg']), drtg=num(r['def_rtg']))
        for r in table(pg['pbp'], 'pbp_stats' + suffix):
            row = rows.get((r['_id'], r['_team']))
            if row is not None and not re.fullmatch(r'\dTM', r.get('team_name_abbr', '')):
                row.update(pm100=num(r['plus_minus_on']), onOff100=num(r['plus_minus_net']), ba=num(r['own_shots_blk']))
        dd = espn_double_doubles(cache, 2 if key == 'reg' else 3)
        missed = 0
        for sid, p in players.items():
            rs = p[key]
            if not rs:
                continue
            total = dd.get(norm(p['name']))
            if total is None:
                missed += 1
                total = sum(r['td'] for r in rs)
            total = max(total, sum(r['td'] for r in rs))
            for r, n in zip(rs, split_total(total, [r['gp'] for r in rs])):
                r['dd'] = max(n, r['td'])
        print(f'{key}: {len(rows)} player-team rows; {missed} players without an ESPN double-double count')
        for (sid, tm), row in rows.items():
            for k in BOX:
                row.setdefault(k, 0)
            row['pm'] = round(row['pm100'] * pace[key].get(tm, 99) * row['min'] / 48 / 100)
            row['ewa'] = round(row['min'] * (row['per'] - PRL.get(row.pop('pos'), 11)) / 67 / 30, 1)

    # --- standings ---
    teams = {}
    for r in table(pg['standings'], 'expanded_standings'):
        if not r['_team']:
            continue
        wl = lambda k: [int(x) for x in r[k].split('-')]
        t = {'won': wl('Overall')[0], 'lost': wl('Overall')[1], 'home': wl('Home'), 'road': wl('Road'), 'playoffRoundsWon': -1}
        for k in ('E', 'W', 'A', 'C', 'SE', 'NW', 'P', 'SW'):
            t[k] = wl(k)
        teams[r['_team']] = t
    assert len(teams) == 30, len(teams)
    rank = {}
    for ci, conf in enumerate('EW'):
        for i, r in enumerate(x for x in table(pg['season'], 'confs_standings_' + conf) if x['_team']):
            rank[r['_team']] = (ci, i)

    # --- playoff bracket ---
    po_page = pg['playoffs'].replace('<!--', '').replace('-->', '')
    found = []
    for m in re.finditer(r'<strong>([^<]*(?:Finals|Round|Semifinals)[^<]*)</strong>.{0,700}?\((\d)-(\d)\)', po_page, re.S):
        tms = [TEAM_ALIAS.get(x, x) for x in re.findall(r'/teams/([A-Z]{3})/%d' % SEASON, m.group(0))]
        label = m.group(1)
        rnd = 0 if 'First Round' in label else 1 if 'Semifinals' in label else 2 if 'Conference Finals' in label else 3
        found.append((rnd, tms[0], tms[1], int(m.group(2)), int(m.group(3))))
    assert [sum(1 for f in found if f[0] == r) for r in range(4)] == [8, 4, 2, 1], found
    seed = {}
    for ci in (0, 1):
        r1 = [f for f in found if f[0] == 0 and rank[f[1]][0] == ci]
        his = sorted((min(f[1], f[2], key=lambda t: rank[t]) for f in r1), key=lambda t: rank[t])
        for s, hi in enumerate(his, 1):
            f = next(f for f in r1 if hi in f[1:3])
            seed[hi], seed[f[2] if f[1] == hi else f[1]] = s, 9 - s

    def matchup(f, finals=False):
        _, w, l, ww, lw = f
        better = (lambda t: (-teams[t]['won'], rank[t][1])) if finals else (lambda t: seed[t])
        home, away = sorted((w, l), key=better)
        side = lambda t: {'team': t, 'seed': seed[t], 'won': ww if t == w else lw}
        return {'home': side(home), 'away': side(away)}

    series = []
    for rnd in range(4):
        ms = [matchup(f, rnd == 3) for f in found if f[0] == rnd]
        # BBGM bracket order: by conference, then 1v8, 4v5, 3v6, 2v7 (and the pairs they feed).
        order = {1: 0, 4: 1, 3: 2, 2: 3}
        ms.sort(key=lambda m: (rank[m['home']['team']][0], min(order.get(m['home']['seed'], 9), order.get(m['away']['seed'], 9))))
        series.append(ms)
    for a, b in ((0, 1), (2, 3), (4, 5), (6, 7)):   # each semifinal pairs the winners of adjacent first-round series
        winners = {max(m.values(), key=lambda s: s['won'])['team'] for m in series[0][a:b + 1]}
        assert any(winners == {m['home']['team'], m['away']['team']} for m in series[1]), ('bracket/seed mismatch', winners)
    for f in found:
        teams[f[1]]['playoffRoundsWon'] = max(teams[f[1]]['playoffRoundsWon'], f[0] + 1)
        teams[f[2]]['playoffRoundsWon'] = max(teams[f[2]]['playoffRoundsWon'], f[0])
    champion = next(f[1] for f in found if f[0] == 3)
    assert teams[champion]['playoffRoundsWon'] == 4

    # --- awards ---
    def season_total(sid, key='reg'):
        rs = players[sid][key]
        return {k: sum(r[k] for r in rs) for k in ('gp', 'pts', 'orb', 'drb', 'ast', 'stl', 'blk')}

    def winner(typ):
        ids = [sid for sid, p in players.items() if typ in p['awards']]
        assert len(ids) == 1, (typ, ids)
        return ids[0]

    def team_list(typ):
        ids = [sid for sid, p in players.items() if typ in p['awards']]
        assert len(ids) == 5, (typ, ids)
        return ids

    leaders = {}
    qual = {sid: season_total(sid) for sid in players if players[sid]['reg']}
    qual = {sid: t for sid, t in qual.items() if t['gp'] >= MIN_GAMES_LEADER}
    for typ, f in (('League Scoring Leader', lambda t: t['pts']), ('League Rebounding Leader', lambda t: t['orb'] + t['drb']),
                   ('League Assists Leader', lambda t: t['ast']), ('League Steals Leader', lambda t: t['stl']),
                   ('League Blocks Leader', lambda t: t['blk'])):
        leaders[typ] = max(qual, key=lambda sid: f(qual[sid]) / qual[sid]['gp'])

    def award_row(key):
        rows = [r for r in table(pg[key], key + '_NBA') if r.get('season', '').startswith(SEASON_LABEL)]
        assert rows and rows[0]['_id'], key
        return rows[0]

    all_rookie = [r for r in pg['all_rookie'].replace('<!--', '').replace('-->', '').split('<tr') if r.split('</th>')[0].endswith(f'>{SEASON_LABEL}</a>') and '>1st<' in r]
    assert all_rookie
    all_rookie = re.findall(r'/players/./([a-z0-9]+)\.html', all_rookie[0].split('</tr>')[0])
    assert len(all_rookie) == 5, all_rookie
    fm = re.search(r'Finals MVP\s*:\s*[^()]*\(\s*([\d.]+)\s*/\s*([\d.]+)\s*/\s*([\d.]+)\s*\)', text(po_page))
    sf = []
    for key in ('ecf_mvp', 'wcf_mvp'):
        r = award_row(key)
        sf.append({'id': r['_id'], 'pts': num(r.get('pts_per_g')), 'trb': num(r.get('trb_per_g')), 'ast': num(r.get('ast_per_g'))})
    awards = {
        'champion': champion, 'mvp': winner('Most Valuable Player'), 'roy': winner('Rookie of the Year'),
        'dpoy': winner('Defensive Player of the Year'), 'mip': winner('Most Improved Player'),
        'smoy': winner('Sixth Man of the Year'),
        'finalsMvp': {'id': winner('Finals MVP'), 'pts': float(fm.group(1)), 'trb': float(fm.group(2)), 'ast': float(fm.group(3))},
        'sfmvp': sf, 'allRookie': all_rookie, 'allStarMvp': award_row('all_star_mvp')['_id'],
        'allLeague': [team_list(f'{n} Team All-League') for n in ('First', 'Second', 'Third')],
        'allDefensive': [team_list(f'{n} Team All-Defensive') for n in ('First', 'Second')],
        'leaders': leaders,
    }
    extra = {s['id']: ['Semifinals MVP'] for s in sf}
    for sid in all_rookie:
        extra.setdefault(sid, []).append('All-Rookie Team')
    extra.setdefault(awards['allStarMvp'], []).append('All-Star MVP')
    for typ, sid in leaders.items():
        extra.setdefault(sid, []).append(typ)
    for sid, p in players.items():
        if any(r['team'] == champion for r in p['po']):
            extra.setdefault(sid, []).append('Won Championship')
    for sid, types in extra.items():
        for typ in types:
            if typ not in players[sid]['awards']:
                players[sid]['awards'].append(typ)

    data = {
        'meta': {'season': SEASON, 'label': f'{SEASON_LABEL} NBA season', 'built': datetime.date.today().isoformat(),
                 'source': 'Basketball-Reference season, playoff, standings and award pages; ESPN double-double counts',
                 'notes': 'pm is estimated (on-court +/- per 100 x team pace x minutes); dd is split by games for traded players.'},
        'players': players, 'teams': teams, 'series': series, 'awards': awards,
    }
    os.makedirs(os.path.dirname(DATA), exist_ok=True)
    json.dump(data, open(DATA, 'w'), ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    name = lambda sid: players[sid]['name']
    print(f'Wrote {DATA}: {len(players)} players, champion {champion}, MVP {name(awards["mvp"])}, '
          f'leaders ' + ', '.join(f'{k.split()[1]} {name(v)}' for k, v in leaders.items()))


# ---------- apply ----------
def apply(d, data=None, log=None):
    """Write the 2025-26 season into a loaded roster file `d`. Idempotent.

    Returns {'players': n matched, 'rows': n stat rows, 'unmatched': [names with 20+ games not in the file]}.
    """
    data = data or json.load(open(DATA))
    P = d['players']
    name_of = lambda p: p.get('name') or f"{p.get('firstName', '')} {p.get('lastName', '')}".strip()
    by_sr = {p['srID']: i for i, p in enumerate(P) if p.get('srID')}
    by_name = {}
    for i, p in enumerate(P):
        if not p.get('srID'):
            by_name.setdefault(norm(name_of(p)), []).append(i)
    tid_of = {t['abbrev']: t['tid'] for t in d['teams'] if not t.get('disabled') and 0 <= t['tid'] < 30}
    team_of = {t['tid']: t for t in d['teams']}

    pid_of, rows_written, unmatched = {}, 0, []
    for sid, rec in data['players'].items():
        i = by_sr.get(sid)
        if i is None:
            cands = [j for j in by_name.get(norm(rec['name']), [])
                     if abs((SEASON - 1 - rec['age']) - (P[j].get('born') or {}).get('year', 0)) <= 1]
            if len(cands) == 1:
                i = cands[0]
                P[i]['srID'] = sid
        if i is None:
            if sum(r['gp'] for r in rec['reg']) >= 20:
                unmatched.append(rec['name'])
            continue
        pid_of[sid] = i
        p = P[i]
        if isinstance(p.get('stats'), dict):
            p['stats'] = [p['stats']]
        stats = [s for s in p.get('stats') or [] if s.get('season') != SEASON]
        before = [s for s in stats if s.get('season', 0) < SEASON]
        after = [s for s in stats if s.get('season', 0) > SEASON]
        jersey = next((s['jerseyNumber'] for s in reversed(before) if s.get('jerseyNumber')), None)
        new = []
        for key in ('reg', 'po'):
            for r in rec[key]:
                tid = tid_of[r['team']]
                row = {'playoffs': key == 'po'}
                if key == 'reg':
                    prev = next((s for s in reversed(before + new) if not s.get('playoffs')), None)
                    same = prev and prev.get('tid') == tid and prev.get('season') == SEASON - 1
                    row['yearsWithTeam'] = (prev.get('yearsWithTeam') or 1) + 1 if same else 1
                row['season'] = SEASON
                if jersey:
                    row['jerseyNumber'] = jersey
                row['tid'] = tid
                row.update((k, r[k]) for k in BOX)
                new.append(row)
        p['stats'] = before + new + after
        rows_written += len(new)
        aw = p.setdefault('awards', [])
        for typ in rec['awards']:
            if not any(a.get('season') == SEASON and a.get('type') == typ for a in aw):
                aw.append({'season': SEASON, 'type': typ})

    for ab, rec in data['teams'].items():
        t = team_of[tid_of[ab]]
        s = next((x for x in t['seasons'] if x.get('season') == SEASON), None)
        if s is None:
            prev = [x for x in t['seasons'] if x.get('season', 0) < SEASON]
            s = {**(prev[-1] if prev else {}), 'season': SEASON}
            t['seasons'].append(s)
            t['seasons'].sort(key=lambda x: x.get('season', 0))
        conf, div = rec[CONF_COL[t['cid']]], rec[DIV_COL[t['did']]]
        s.update(won=rec['won'], lost=rec['lost'], playoffRoundsWon=rec['playoffRoundsWon'],
                 wonHome=rec['home'][0], lostHome=rec['home'][1], wonAway=rec['road'][0], lostAway=rec['road'][1],
                 wonDiv=div[0], lostDiv=div[1], wonConf=conf[0], lostConf=conf[1])

    side = lambda s: {'tid': tid_of[s['team']], 'cid': team_of[tid_of[s['team']]]['cid'], 'seed': s['seed'], 'won': s['won']}
    bracket = {'season': SEASON, 'currentRound': len(data['series']) - 1,
               'series': [[{'home': side(m['home']), 'away': side(m['away'])} for m in rnd] for rnd in data['series']]}
    d['playoffSeries'] = sorted([x for x in d.get('playoffSeries') or [] if x.get('season') != SEASON] + [bracket],
                                key=lambda x: x.get('season', 0))

    A = data['awards']

    def person(sid, *keys, per_game=None):
        rec = data['players'][sid]
        out = {'pid': pid_of.get(sid, -1), 'name': name_of(P[pid_of[sid]]) if sid in pid_of else rec['name'], 'tid': tid_of[(rec['reg'] or rec['po'])[-1]['team']]}
        if per_game:
            out.update(per_game)
        elif keys:
            gp = sum(r['gp'] for r in rec['reg']) or 1
            tot = lambda k: sum(r['orb'] + r['drb'] if k == 'trb' else r[k] for r in rec['reg'])
            out.update((k, round(tot(k) / gp, 1)) for k in keys)
        return out

    def best(abbrevs):
        ab = max(abbrevs, key=lambda a: data['teams'][a]['won'])
        t = team_of[tid_of[ab]]
        return {'tid': t['tid'], 'region': t['region'], 'name': t['name'], 'won': data['teams'][ab]['won'], 'lost': data['teams'][ab]['lost']}

    stat3 = ('pts', 'trb', 'ast')
    award = {
        'season': SEASON, 'bestRecord': best(list(data['teams'])),
        'bestRecordConfs': [best([a for a in data['teams'] if team_of[tid_of[a]]['cid'] == c]) for c in (0, 1)],
        'roy': person(A['roy'], *stat3), 'allRookie': [person(s) for s in A['allRookie']],
        'mip': person(A['mip'], *stat3), 'mvp': person(A['mvp'], *stat3), 'smoy': person(A['smoy'], *stat3),
        'allLeague': [{'title': f'{n} Team', 'players': [person(s) for s in ids]} for n, ids in zip(('First', 'Second', 'Third'), A['allLeague'])],
        'dpoy': person(A['dpoy'], 'trb', 'blk', 'stl'),
        'allDefensive': [{'title': f'{n} Team', 'players': [person(s) for s in ids]} for n, ids in zip(('First', 'Second'), A['allDefensive'])],
        'finalsMvp': person(A['finalsMvp']['id'], per_game={k: A['finalsMvp'][k] for k in stat3}),
        'sfmvp': [person(s['id'], per_game={k: s[k] for k in stat3}) for s in A['sfmvp']],
    }
    d['awards'] = sorted([x for x in d.get('awards') or [] if x.get('season') != SEASON] + [award], key=lambda x: x.get('season', 0))
    d.setdefault('meta', {})['season2026'] = (f'Real {SEASON_LABEL} season backfilled (player stats, team records, playoffs, awards) '
                                              f'from {data["meta"]["source"]}; data built {data["meta"]["built"]}.')
    msg = f'{SEASON_LABEL} season history: {len(pid_of)} players, {rows_written} stat rows'
    if unmatched:
        msg += f'; not in the file (20+ games): {", ".join(sorted(unmatched))}'
    if log is not None:
        log.append(msg)
    return {'players': len(pid_of), 'rows': rows_written, 'unmatched': unmatched, 'message': msg}


def main():
    if '--fetch' in sys.argv:
        cache = sys.argv[sys.argv.index('--cache') + 1] if '--cache' in sys.argv else None
        build(cache)
        return
    data = json.load(open(DATA))
    changed = False
    for path in (MAIN, OPENING):
        before = open(path).read()
        d = json.loads(before)
        res = apply(d, data)
        after = json.dumps(d, ensure_ascii=False, allow_nan=False)
        print(f'{os.path.basename(path)}: {res["message"]}' + ('' if after != before else ' (no change)'))
        if after != before:
            open(path, 'w').write(after)
            changed = True
    if not changed:
        return
    subprocess.run([sys.executable, os.path.join(HERE, 'build_vanilla_bbgm.py')], check=True)
    # Both downloads changed: bump the weekly cache key and the frozen opening-night file's own key.
    src = open(PAGE).read()
    m = re.search(r'const CACHE_BUST = (\d+);', src)
    src = src.replace(m.group(0), f'const CACHE_BUST = {int(m.group(1)) + 1};')
    o = re.search(r'const nbaOpeningUrl = `\$\{NBA_OPENING_FILE\}\?v=(\d+)`;', src)
    src = src.replace(o.group(0), 'const nbaOpeningUrl = `${NBA_OPENING_FILE}?v=%d`;' % (int(o.group(1)) + 1))
    open(PAGE, 'w').write(src)
    print(f'CACHE_BUST → {int(m.group(1)) + 1}, opening-night ?v= → {int(o.group(1)) + 1}')


if __name__ == '__main__':
    main()
