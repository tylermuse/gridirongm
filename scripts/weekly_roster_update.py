#!/usr/bin/env python3
"""
Weekly NFL roster refresh for FBGM_NFL_Roster_2026_Updated.json.

Run from the repo root:  python3 scripts/weekly_roster_update.py

Pulls current ESPN data and updates the 2026 roster in place:
  - reconciles each team's roster (signings / cuts / IR / practice squad / un-retirements)
    against ESPN active rosters (active + IR + practice squad kept on the team)
  - sets per-player injuries from the ESPN injury report (Out / Doubtful / IR)
  - refreshes the BS-only `bsCoaches` block: real head coach per team (ESPN core API),
    real coordinators + position coaches (Wikipedia staff navboxes, scripts/nfl_coach_staff.py)
    and publicly reported HC contracts (scripts/data/nfl2026_coach_contracts.json);
    `--coaches-only` rewrites just that block and the vanilla variant
  - refreshes the rosters-page card: title date, lastUpdated, cacheBust, and a
    "records through Week N" note with the division leaders
  - writes a dated changelog with full standings + a move/injury summary

Then runs build_midseason_start.py (real schedule, records, stats and
performance-based ratings) and build_vanilla_fbgm.py, and appends the biggest
rating moves to the changelog.
Idempotent-ish: re-running against the same ESPN state yields the same result.

Every run also tags each player ESPN lists on a practice squad or injured reserve
(`bsRosterStatus`: 'ps' / 'ir'; untagged = active roster), so a league that picks
up the real season seats the user's team at 53 instead of asking them to cut 22.
`--status-only` refreshes just those tags (no moves, injuries or rating changes).
"""
import json, re, sys, subprocess, datetime, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from collections import defaultdict, Counter

ROSTER = "public/rosters/FBGM_NFL_Roster_2026_Updated.json"
PAGE   = "src/app/rosters/page.tsx"
# Trades ESPN's team-roster feed hasn't reflected yet. normalized "first last" -> tid.
# Forced every run so an ESPN lag can't flip the player back; harmless once ESPN catches up.
MANUAL_OVERRIDES = {
    "joey porter jr": 8,     # Joey Porter Jr. -> Cowboys (Oct 2026)
    # Trade deadline, Nov 10 2026
    "ryan neuzil": 2,        # C, Falcons -> Ravens
    "andrew vorhees": 1,     # G, Ravens -> Falcons
    "josh downs": 15,        # WR, Colts -> Chiefs
    "daiyan henley": 9,      # LB, Chargers -> Broncos
    "kirk cousins": 20,      # QB, Raiders -> Vikings
    "amani hooker": 3,       # S, Titans -> Bills
    "keenan allen": 27,      # WR, Colts -> 49ers
}
# Contract years in this file follow BS Football's convention: contract.exp is the
# year the player reaches free agency, one past his last paid season (a 1-year deal
# for 2026 has exp 2027; src/lib/data/leagueImport.ts reads it that way).
# build_vanilla_fbgm.py converts to stock FBGM's convention for the downloads.
# reconcile() moves players onto teams without touching contracts, so a signing can
# arrive with an expired deal (BS then drops him straight to free agency) and a
# drafted rookie can arrive on a 1-year placeholder. Repair both every run.
def fix_contracts(d, season=2026):
    n=0
    for p in d['players']:
        tid=p.get('tid'); c=p.get('contract') or {}
        if not (isinstance(tid,int) and 0<=tid<=31 and isinstance(c.get('exp'),int)): continue
        dr=p.get('draft') or {}
        draftee=dr.get('year')==season and (dr.get('round') or 0)>=1 and p.get('bsRosterStatus')!='ps'
        if draftee and c['exp']<=season+1: new=season+4  # this year's pick: 4-year rookie deal
        elif c['exp']<=season or c['exp']>season+10: new=season+1  # in-season signing on a stale deal, or a typo (2207)
        else: continue
        c['exp']=new; n+=1
    return n
def _rawkey(p):
    import re as _re
    return _re.sub(r'[^a-z0-9 ]','',((p.get('firstName') or '')+' '+(p.get('lastName') or '')).lower()).strip()
def apply_overrides(d):
    n=0
    for p in d['players']:
        k=_rawkey(p)  # keeps the Jr./Sr. suffix so we don't hit the wrong player
        if k in MANUAL_OVERRIDES and p.get('tid')!=MANUAL_OVERRIDES[k]:
            p['tid']=MANUAL_OVERRIDES[k]; n+=1
    return n
TID_ABBR = {0:'ari',1:'atl',2:'bal',3:'buf',4:'car',5:'chi',6:'cin',7:'cle',8:'dal',9:'den',10:'det',11:'gb',12:'hou',13:'ind',14:'jax',15:'kc',16:'lv',17:'lac',18:'lar',19:'mia',20:'min',21:'ne',22:'no',23:'nyg',24:'nyj',25:'phi',26:'pit',27:'sf',28:'sea',29:'tb',30:'ten',31:'wsh'}

# In-season draft-pick trades (season, round, original team, from -> to), forced every run.
# A pick is moved only while the sending team still holds it; anything else is reported, not guessed.
PICK_TRADES = [
    # Sep 27  J.J. McCarthy -> NYG
    (2027,5,'nyg','nyg','min'),
    # Oct 1   Joey Porter Jr. -> DAL
    (2027,6,'dal','dal','pit'), (2028,2,'dal','dal','pit'),
    # Oct 7   Cam Jurgens -> BAL
    (2027,7,'phi','phi','bal'), (2027,5,'bal','bal','phi'), (2028,2,'bal','bal','phi'),
    # Oct 11  Marvin Harrison Jr. -> HOU
    (2027,6,'ari','ari','hou'), (2027,2,'hou','hou','ari'), (2027,7,'hou','hou','ari'),
    # Oct 27  DeForest Buckner -> SF; Quenton Nelson -> SEA
    (2027,4,'sf','sf','ind'), (2027,3,'sea','sea','ind'), (2028,5,'sea','sea','ind'),
    # Oct 29  Jeffery Simmons -> CHI
    (2028,5,'ten','ten','chi'), (2027,1,'chi','chi','ten'), (2027,4,'chi','chi','ten'), (2028,1,'chi','chi','ten'),
    # Nov 6   Jacoby Brissett -> BAL
    (2027,5,'ari','ari','bal'), (2027,4,'bal','bal','ari'), (2028,7,'bal','bal','ari'),
    # Nov 9   Jessie Bates -> JAX; Davon Godchaux -> JAX; Jordan Davis -> JAX; Andre Cisco -> DET
    (2027,2,'jax','jax','atl'), (2028,5,'jax','jax','atl'), (2028,6,'jax','jax','no'),
    (2027,1,'jax','jax','phi'), (2029,2,'jax','jax','phi'), (2028,6,'det','det','nyj'),
    # Nov 10 (deadline)
    (2028,6,'bal','bal','atl'),                                   # Neuzil/Vorhees
    (2027,7,'ind','ind','kc'), (2027,4,'kc','kc','ind'), (2027,5,'kc','kc','ind'),  # Josh Downs -> KC
    (2027,4,'den','den','lac'), (2028,5,'den','den','lac'),       # Daiyan Henley -> DEN
    (2027,3,'min','min','lv'),                                    # Kirk Cousins -> MIN
    (2027,5,'ten','ten','buf'), (2027,2,'buf','buf','ten'),       # Amani Hooker -> BUF
    (2027,6,'sf','sf','ind'),                                     # Keenan Allen -> SF
]
def apply_pick_trades(d):
    tid = {v: k for k, v in TID_ABBR.items()}
    moved, skipped = 0, []
    for season, rnd, orig, frm, to in PICK_TRADES:
        pk = [p for p in d.get('draftPicks', []) if p.get('season') == season and p.get('round') == rnd and p.get('originalTid') == tid[orig]]
        if not pk: skipped.append(f"{season} R{rnd} {orig.upper()}: not in file"); continue
        p = pk[0]
        if p['tid'] == tid[to]: continue
        if p['tid'] != tid[frm]:
            skipped.append(f"{season} R{rnd} {orig.upper()}: held by {TID_ABBR.get(p['tid'],'?').upper()}, expected {frm.upper()}"); continue
        p['tid'] = tid[to]; moved += 1
    for s_ in skipped: print(f"pick trade skipped: {s_}", file=sys.stderr)
    return moved
TEAM_NAME = {0:'Cardinals',1:'Falcons',2:'Ravens',3:'Bills',4:'Panthers',5:'Bears',6:'Bengals',7:'Browns',8:'Cowboys',9:'Broncos',10:'Lions',11:'Packers',12:'Texans',13:'Colts',14:'Jaguars',15:'Chiefs',16:'Raiders',17:'Chargers',18:'Rams',19:'Dolphins',20:'Vikings',21:'Patriots',22:'Saints',23:'Giants',24:'Jets',25:'Eagles',26:'Steelers',27:'49ers',28:'Seahawks',29:'Buccaneers',30:'Titans',31:'Commanders'}

import time
def curl(url):
    for _ in range(4):
        try:
            r = subprocess.run(["curl","-s","--max-time","30",url], capture_output=True, text=True)
            if r.stdout.strip():
                return json.loads(r.stdout)
        except Exception:
            pass
        time.sleep(1.5)
    return {}

# ---------- ESPN fetch ----------
def fetch_espn():
    sb = curl("https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard")
    week = sb.get("week",{}).get("number")
    def classify_group(g):
        return {'offense':'active','defense':'active','specialTeam':'active','injuredReserveOrOut':'ir','practiceSquad':'ps','suspended':'susp'}.get(g,'active')
    teams={}; ok=set()
    for tid,ab in TID_ABBR.items():
        d = curl(f"https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/{ab}/roster")
        players=[]
        if d.get('athletes'):
            for grp in d['athletes']:
                g=grp.get('position')
                for it in grp.get('items',[]):
                    st=it.get('status',{})
                    ri=(it.get('injuries') or [{}])[0]  # the roster item's own injury entry (status/date/details)
                    players.append({'name':it.get('fullName') or it.get('displayName'),'jersey':str(it.get('jersey') or '').lstrip('#'),'pos':(it.get('position') or {}).get('abbreviation'),'unit':classify_group(g),'status':st.get('name') if isinstance(st,dict) else st,
                                    'injStatus':ri.get('status'),'injType':(ri.get('details') or {}).get('type'),'injReturn':(ri.get('details') or {}).get('returnDate'),'injDate':(ri.get('date') or '')[:10]})
        else:  # ARI /roster 404s on a broken contract sub-fetch -> team?enable=roster fallback
            d2 = curl(f"https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/{ab}?enable=roster")
            for it in d2.get('team',{}).get('athletes',[]):
                st=it.get('status',{}); nm=(st.get('name') if isinstance(st,dict) else st) or ''
                unit='ir' if 'injured' in nm.lower() else ('ps' if 'practice' in nm.lower() else 'active')
                players.append({'name':it.get('fullName') or it.get('displayName'),'jersey':str(it.get('jersey') or '').lstrip('#'),'pos':(it.get('position') or {}).get('abbreviation'),'unit':unit,'status':nm})
        teams[tid]={'abbr':ab,'players':players}
        if players: ok.add(tid)
    # records (per-team; the teams-list endpoint returns 0-0 during the season)
    for tid,ab in TID_ABBR.items():
        rec='0-0'
        try:
            td=curl(f"https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/{ab}")
            items=(td.get('team',{}).get('record') or {}).get('items',[])
            tot=next((i for i in items if i.get('type')=='total'), items[0] if items else None)
            if tot and tot.get('summary'): rec=tot['summary']
        except Exception: pass
        teams[tid]['record']=rec
    # injuries
    inj = curl("https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries")
    injured=[]
    for t in inj.get('injuries',[]):
        for a in t.get('injuries',[]):
            ath=a.get('athlete',{})
            injured.append({'name':ath.get('displayName'),'pos':(ath.get('position') or {}).get('abbreviation'),
                            'status':a.get('status'),'type':(a.get('details') or {}).get('type') or a.get('type'),
                            'returnDate':(a.get('details') or {}).get('returnDate'),'source':'feed'})
    # The league feed only lists players with a recent news item: on Nov 3 2026 it
    # had 55 IR entries while the team rosters' IR/Out group held 315 (Jaxson Dart
    # and De'Von Achane, both on season-ending IR since September, were missing;
    # RussOverBron flagged it in #content-creators). Add every roster IR/Out-group
    # player the feed doesn't already cover, with the roster item's own entry.
    seen={' '.join(normtoks(a['name'])) for a in injured}
    for tid,t in teams.items():
        for pl in t['players']:
            if pl.get('unit')!='ir' or ' '.join(normtoks(pl['name'])) in seen: continue
            injured.append({'name':pl['name'],'pos':pl.get('pos'),'status':pl.get('injStatus') or 'Injured Reserve',
                            'type':pl.get('injType'),'returnDate':pl.get('injReturn'),'source':'roster'})
    return week, teams, injured, ok

# ---------- real head coaches (BS-only `bsCoaches` block) ----------
# ESPN's core API lists the current head coach per team (HC only); the rest of
# the staff comes from Wikipedia via nfl_coach_staff.py.
# `experience` = seasons as an NFL head coach including this one.
SEASON = 2026
COACH_SEASON = 2026
def fetch_coaches():
    """{file abbrev: {"name","experience","age"?}} for every team, or {} on failure."""
    core = f"https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/{COACH_SEASON}"
    tl = curl("https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams")
    ids = {}
    for t in ((tl.get('sports') or [{}])[0].get('leagues') or [{}])[0].get('teams', []):
        tm = t.get('team') or {}
        if tm.get('id') and tm.get('abbreviation'): ids[tm['abbreviation'].upper()] = tm['id']
    out = {}
    for ab in sorted(a.upper() for a in TID_ABBR.values()):
        eid = ids.get(ab)
        if not eid: continue
        refs = curl(f"{core}/teams/{eid}/coaches").get('items') or []
        if not refs: continue
        c = curl(refs[0]['$ref'].replace('http://', 'https://'))
        name = ' '.join(x for x in (c.get('firstName'), c.get('lastName')) if x).strip()
        if not name: continue
        entry = {"name": name, "experience": int(c.get('experience') or 0)}
        dob = (c.get('dateOfBirth') or '')[:4]
        if dob.isdigit(): entry["age"] = COACH_SEASON - int(dob)
        out[ab] = entry
    return out

COACH_CONTRACTS = "scripts/data/nfl2026_coach_contracts.json"
def _norm(n): return re.sub(r'[^a-z]', '', (n or '').lower())

def apply_contracts(coaches, season=COACH_SEASON):
    """Add the publicly reported HC contract (years left incl. this season, $M/yr) where one exists.
    Only applied while the researched coach is still the HC, so a firing can't hand his deal to the replacement."""
    try:
        book = json.load(open(COACH_CONTRACTS))['teams']
    except Exception:
        return 0
    n = 0
    for ab, e in coaches.items():
        c = book.get(ab)
        if not c or _norm(c.get('coach')) != _norm(e.get('name')): continue
        k = {}
        if c.get('throughSeason'): k['years'] = max(1, c['throughSeason'] - season + 1)
        if c.get('salaryM'): k['salary'] = c['salaryM']
        if k: e['contract'] = k; n += 1
    return n

def apply_staff(coaches, old=None):
    """Attach real coordinators + position coaches (Wikipedia staff navboxes) to each team's entry.
    A team Wikipedia can't serve this week keeps last week's staff."""
    try:
        from nfl_coach_staff import fetch_staffs
        staffs = fetch_staffs(coaches)
    except Exception as ex:
        print(f"staff: fetch failed ({ex}); keeping existing staffs", file=sys.stderr); staffs = {}
    n = 0
    for ab, e in coaches.items():
        st = staffs.get(ab) or ((old or {}).get(ab) or {}).get('staff')
        if st: e['staff'] = st; n += len(st)
    return n

def apply_coaches(d):
    """Replace d['bsCoaches'] with the live ESPN head coaches (+ real staff and reported HC contracts);
    keep the old block if ESPN fails."""
    coaches = fetch_coaches()
    if len(coaches) < 30:
        print(f"coaches: only {len(coaches)}/32 fetched from ESPN; keeping existing bsCoaches ({len(d.get('bsCoaches') or {})})", file=sys.stderr)
        return len(d.get('bsCoaches') or {})
    nstaff = apply_staff(coaches, d.get('bsCoaches'))
    ncon = apply_contracts(coaches)
    print(f"coaches: {len(coaches)} HCs, {nstaff} staff coaches, {ncon} reported HC contracts", file=sys.stderr)
    d['bsCoaches'] = coaches
    return len(coaches)

# ---------- name matching (ported from the reconciliation) ----------
SUF={'jr','sr','ii','iii','iv','v'}
def normtoks(n):
    if not n: return []
    n=n.lower().replace('’',"'").replace('‘',"'").replace('ʼ',"'")
    n=re.sub(r'"[^"]*"',' ',n).replace("'",'').replace('.','').replace('-',' ').replace(',',' ')
    t=[x for x in n.split() if x]
    while t and t[-1] in SUF: t.pop()
    return t
def keyset(name):
    t=normtoks(name); ks=set()
    if not t: return ks
    ks.add(' '.join(t))
    if len(t)>=2: ks.add(t[0]+' '+t[-1])
    return ks
def gkeys(first,last):
    raw=(first or '')+' '+(last or ''); ks=keyset(raw)
    m=re.search(r'"([^"]+)"',raw)
    if m:
        t=normtoks(raw); nk=normtoks(m.group(1))
        if t and nk: ks.add(' '.join(nk)+' '+t[-1])
    return ks
def lastn(first,last):
    t=normtoks((first or '')+' '+(last or '')); return t[-1] if t else ''
GRP={'QB':'QB','RB':'RB','FB':'RB','WR':'WR','TE':'TE','G':'OL','OG':'OL','T':'OL','OT':'OL','C':'OL','OL':'OL','LS':'OL','DE':'DL','DT':'DL','NT':'DL','DL':'DL','EDGE':'DL','LB':'LB','ILB':'LB','OLB':'LB','MLB':'LB','CB':'CB','DB':'CB','S':'S','FS':'S','SS':'S','K':'K','PK':'K','P':'P'}
def grp(p): return GRP.get((p or '').upper())
def latest_ovr(p):
    r=p.get('ratings') or []; return (r[-1].get('ovr') if r else 0) or 0
def gpos(p):
    if p.get('pos'): return p['pos']
    r=p.get('ratings') or []; return r[-1].get('pos') if r else None
NICK={('pat','patrick'),('mike','michael'),('rob','robert'),('chris','christopher'),('will','william'),('nate','nathaniel'),('joe','joseph'),('greg','gregory'),('cam','cameron'),('dax','daxton'),('kam','kamren'),('kenny','kenneth'),('josh','joshua'),('jake','jacob'),('pop','demario')}

def roster_status(ep):
    """'ps' / 'ir' for a player ESPN lists off the active roster, else None."""
    u=ep.get('unit')
    if u=='ps': return 'ps'
    if u=='ir':
        # ESPN's group is "injured reserve OR out": a player who is only Out this
        # week is still on the 53.
        s=(ep.get('injStatus') or ep.get('status') or '').strip().lower()
        return None if s in ('out','doubtful','questionable') else 'ir'
    return None

def reconcile(d, espn, ok, status_only=False):
    """Match ESPN's rosters to the file and apply them. status_only: change no
    team, jersey or contract — only (re)write the bsRosterStatus tags, and only
    for players the file already has on the team ESPN lists them with."""
    P=d['players']; recs={}; gindex=defaultdict(list); by_last=defaultdict(list)
    for p in P:
        r={'pid':p['pid'],'tid':p.get('tid'),'pos':gpos(p),'ovr':latest_ovr(p),
           'jersey':str(p.get('jerseyNumber') or '').lstrip('#'),
           'first':(normtoks(p.get('firstName') or '') or [''])[0],'ln':lastn(p.get('firstName'),p.get('lastName'))}
        recs[p['pid']]=r
        for k in gkeys(p.get('firstName'),p.get('lastName')): gindex[k].append(r)
        by_last[lastn(p.get('firstName'),p.get('lastName'))].append(r)
    claimed=set(); assign={}
    order=['active','ir','ps','susp']
    def urank(u):
        try: return order.index(u)
        except: return 9
    jersey_by_pid={}; status_by_pid={}
    for tid in range(32):
        for ep in sorted(espn[tid]['players'], key=lambda x: urank(x.get('unit'))):
            ej=ep.get('jersey') or ''; eg=grp(ep.get('pos'))
            pool={}; exact=set()
            for k in keyset(ep['name']):
                for c in gindex.get(k,[]): pool[c['pid']]=c; exact.add(c['pid'])
            eln=(normtoks(ep['name']) or [''])[-1]
            for c in by_last.get(eln,[]):
                if c['tid']==tid: pool.setdefault(c['pid'],c)
            elig=[c for c in pool.values() if c['pid'] not in claimed and (c['pid'] in exact or c['tid']==tid)]
            # A full-name match always beats a same-team last-name guess, and the
            # guess needs a first name that could be the same person. Without this, ESPN's Jayden
            # Williams (ARI, IR) claimed the file's Jonah Williams and Paris
            # Johnson Jr. lost his IR tag to Xavier Johnson; the wrong player got
            # the IR tag with no injury, and the guessed jersey made the same
            # mistake stick the next week (Dec 30 2026).
            exact_elig=[c for c in elig if c['pid'] in exact]
            if exact_elig: elig=exact_elig
            else:
                ef=(normtoks(ep['name']) or [''])[0]
                # Same initial is enough: ESPN spells first names its own way
                # (Nate/Nathan Landman, Kain/Kaim Medrano, J.T./Jaylahn Tuimoloau).
                elig=[c for c in elig if ef and c['first'] and (ef[0]==c['first'][0] or (ef,c['first']) in NICK or (c['first'],ef) in NICK)]
            if not elig: continue
            def st(c): return (3 if ej and c['jersey']==ej else 0)+(2 if eg and grp(c['pos'])==eg else 0)+(2 if c['tid']==tid else 0)
            ch=max(elig,key=lambda c:(st(c),c['ovr'],1 if c['pid'] in exact else 0))
            claimed.add(ch['pid']); assign[ch['pid']]=tid
            status_by_pid[ch['pid']]=roster_status(ep)
            if ej: jersey_by_pid[ch['pid']]=ej
    # dedup-swap: keep higher-rated of same-person duplicates on a team
    def same(a,b):
        fa,fb=recs[a]['first'],recs[b]['first']
        return bool(fa and fb and (fa in fb or fb in fa)) or (fa,fb) in NICK or (fb,fa) in NICK
    abt=defaultdict(list)
    for pid,tid in list(assign.items()): abt[(tid,recs[pid]['ln'])].append(pid)
    for p in P:
        xp=p['pid']; xt=p.get('tid')
        if xp in assign or not(isinstance(xt,int) and 0<=xt<=31): continue
        ln=lastn(p.get('firstName'),p.get('lastName'))
        for yp in sorted(abt.get((xt,ln),[]),key=lambda q:recs[q]['ovr']):
            if yp!=xp and same(xp,yp) and recs[xp]['ovr']>recs[yp]['ovr']:
                assign[xp]=xt; del assign[yp]; abt[(xt,ln)].remove(yp); abt[(xt,ln)].append(xp)
                status_by_pid[xp]=status_by_pid.pop(yp,None); break
    # apply: assigned -> team (un-retire if needed); on-team-not-assigned & ovr<65 -> FA
    moves=0; unret=0; cuts=0; jset=0
    for p in P:
        pid=p['pid']; cur=p.get('tid')
        p.pop('bsRosterStatus',None)
        if status_only:
            if assign.get(pid)==cur and status_by_pid.get(pid): p['bsRosterStatus']=status_by_pid[pid]
            continue
        if pid in assign and status_by_pid.get(pid): p['bsRosterStatus']=status_by_pid[pid]
        if pid in assign:
            nt=assign[pid]
            if cur!=nt:
                if cur==-3: p['retiredYear']=None; unret+=1
                p['tid']=nt; moves+=1
            j=jersey_by_pid.get(pid)
            if j and str(p.get('jerseyNumber') or '').lstrip('#')!=j:
                p['jerseyNumber']=j; jset+=1
        elif isinstance(cur,int) and 0<=cur<=31 and cur in ok and latest_ovr(p)<65:
            p['tid']=-1; cuts+=1
    return moves,unret,cuts,jset

def lastn_by_pid(P,pid):
    for p in P:
        if p['pid']==pid: return lastn(p.get('firstName'),p.get('lastName'))
    return ''

# ---------- injuries ----------
def apply_injuries(d, injured, week=None, today=None):
    """Mark injured players. Duration in games:
      - a returnDate from ESPN -> weeks until it (min 1); a date after the regular
        season ends -> the rest of the season incl. playoffs
      - IR / PUP / NFI with no returnDate -> the rest of the season incl. playoffs.
        ESPN attaches a returnDate (and a feed entry) once a player is designated
        to return, so an IR player still without one is a long-termer. A fresh IR
        stint is over-marked for a week at most: injuries are rebuilt every run.
      - Out -> 2, Doubtful -> 1, Questionable / Day-To-Day / suspension -> healthy"""
    today=today or datetime.date.today()
    week=week or 1
    season_end_games=max(1,19-week)+4   # remaining regular-season weeks + a playoff run
    reg_season_ends=datetime.date(SEASON+1,1,5)
    P=d['players']
    idx=defaultdict(list)
    for p in P:
        if isinstance(p.get('tid'),int) and 0<=p['tid']<=31:
            idx[' '.join(normtoks((p.get('firstName') or '')+' '+(p.get('lastName') or '')))].append(p)
    # reset
    for p in P: p['injury']={'type':'Healthy','gamesRemaining':0}
    def games(status, return_date):
        s=(status or '').lower()
        long_term=any(w in s for w in ('injured reserve','ir','physically unable','pup','non-football','non football'))
        if not (long_term or 'out' in s or 'doubtful' in s):
            return 0  # Questionable / Day-To-Day / Active / Suspension -> healthy, whatever returnDate says
        if return_date:
            try:
                rd=datetime.date.fromisoformat(return_date[:10])
                if rd>reg_season_ends: return season_end_games
                return max(1,-(-(rd-today).days//7))
            except ValueError: pass
        if long_term: return season_end_games
        return 1 if 'doubtful' in s else 2  # Out / Doubtful with no return date
    n=0
    for a in injured:
        g=games(a.get('status'), a.get('returnDate'))
        if g<=0: continue
        cands=idx.get(' '.join(normtoks(a.get('name'))),[])
        if not cands: continue
        pick=cands[0]
        if len(cands)>1 and a.get('pos'):
            eg=grp(a['pos'])
            m=[c for c in cands if grp(gpos(c))==eg]
            if m: pick=m[0]
        pick['injury']={'type':a.get('type') or 'Injury','gamesRemaining':g}
        n+=1
    return n

# ---------- page + changelog ----------
def update_page(week, teams, today):
    s=open(PAGE,encoding='utf-8').read()
    a=s.index("id: 'nfl-2026-updated'"); b=s.index("id: 'nfl-1994-montana-era'"); seg=s[a:b]; orig=seg
    datestr=today.strftime('%B %-d, %Y')
    seg=re.sub(r"title: 'NFL 2026 Roster — Updated [^']*',", f"title: 'NFL 2026 Roster — Updated {datestr}',", seg, count=1)
    seg=re.sub(r"lastUpdated: '[^']*',", f"lastUpdated: '{datestr}',", seg, count=1)
    m=re.search(r'cacheBust: (\d+),', seg); cb=int(m.group(1))+1 if m else 16
    seg=re.sub(r'cacheBust: \d+,', f'cacheBust: {cb},', seg, count=1)
    # division leaders line
    def wl(rec):
        try: w,l=rec.split('-')[:2]; return int(w),int(l)
        except: return 0,0
    order=sorted(range(32), key=lambda t:(-wl(teams[t]['record'])[0], wl(teams[t]['record'])[1]))
    leaders=', '.join(f"{TEAM_NAME[t]} {teams[t]['record']}" for t in order[:5])
    note=f" Weekly refresh (through Week {week}): rosters + injuries updated; best records so far — {leaders}."
    seg=re.sub(r"(Starts at the 2026 regular season\.)(?: Weekly refresh \(through Week \d+\)[^']*?\.)?",
               r"\1"+note, seg, count=1)
    open(PAGE,'w',encoding='utf-8').write(s[:a]+seg+s[b:])
    return cb

def write_changelog(week, teams, today, moves, unret, cuts, ninj):
    def wl(rec):
        try: w,l=rec.split('-')[:2]; return int(w),int(l)
        except: return 0,0
    order=sorted(range(32), key=lambda t:(-wl(teams[t]['record'])[0], wl(teams[t]['record'])[1]))
    L=[f"# NFL 2026 Roster — Weekly Refresh (through Week {week})", f"_{today.strftime('%B %-d, %Y')}_", "",
       "## Changes", f"- {moves} roster moves (signings/cuts/IR/practice-squad/team changes)",
       f"- {unret} players un-retired to match active rosters", f"- {cuts} players released to free agency",
       f"- {ninj} players flagged injured (Out / Doubtful / IR) from ESPN's injury report plus each team roster's IR/Out group; IR with no return date = out for the season", "",
       "## Standings through Week "+str(week)]
    for t in order: L.append(f"- {TEAM_NAME[t]}: {teams[t]['record']}")
    os.makedirs("roster-updates",exist_ok=True)
    fn=f"roster-updates/{today.strftime('%Y-%m-%d')}.md"
    open(fn,'w').write("\n".join(L)); return fn

def append_rating_changes(fn, n=12):
    """List the biggest performance-based rating moves (build_midseason_start.py's log)."""
    adj=json.load(open("scripts/data/nfl2026_perf_adjustments.json"))["players"].values()
    ranked=sorted(adj,key=lambda e:e["delta"])
    untouched=[p for p in ("QB","RB","WR","TE","OL","DL","LB","CB","S","K","P") if not any(e["pos"]==p for e in ranked)]
    fmt=lambda e:f"- {e['name']} ({e['pos']}, {TEAM_NAME.get(e['tid'],'FA')}): {e['ovrBefore']} → {e['ovrAfter']}"
    L=["","## Performance rating changes",f"_{len(ranked)} players adjusted vs. what their rating predicts; {', '.join(untouched) or 'no positions'} untouched (box scores don't measure them well enough)._",
       "","### Biggest risers"]+[fmt(e) for e in ranked[::-1][:n] if e["delta"]>0]+["","### Biggest fallers"]+[fmt(e) for e in ranked[:n] if e["delta"]<0]
    open(fn,'a').write("\n"+"\n".join(L)+"\n")

def coaches_only():
    """`--coaches-only`: refresh just the bsCoaches block in place (no roster, page, or changelog changes)."""
    d=json.load(open(ROSTER))
    n=apply_coaches(d)
    json.dump(d, open(ROSTER,'w'), ensure_ascii=False, allow_nan=False)
    subprocess.run([sys.executable,"scripts/build_vanilla_fbgm.py"],check=True)
    print(json.dumps({"coaches":n,"sample":dict(list((d.get('bsCoaches') or {}).items())[:5])}))

def status_only():
    """Refresh only the practice-squad / IR tags from ESPN's current rosters."""
    week, teams, injured, ok = fetch_espn()
    if len(ok)<30:
        print(json.dumps({"error":f"only {len(ok)}/32 team rosters fetched; aborting"})); sys.exit(1)
    d=json.load(open(ROSTER))
    n0=len(d['players'])
    reconcile(d, teams, ok, status_only=True)
    assert len(d['players'])==n0
    json.dump(d, open(ROSTER,'w'), ensure_ascii=False, allow_nan=False)
    # the rosters page serves the file with ?v=cacheBust: bump it or nobody gets the tags
    s=open(PAGE,encoding='utf-8').read()
    a=s.index("id: 'nfl-2026-updated'"); b=s.index("id: 'nfl-1994-montana-era'"); seg=s[a:b]
    cb=int(re.search(r'cacheBust: (\d+),', seg).group(1))+1
    seg=re.sub(r'cacheBust: \d+,', f'cacheBust: {cb},', seg, count=1)
    open(PAGE,'w',encoding='utf-8').write(s[:a]+seg+s[b:])
    tags=Counter(p.get('bsRosterStatus') for p in d['players'] if p.get('bsRosterStatus'))
    print(json.dumps({"week":week,"tagged":dict(tags),"cacheBust":cb}))

def main():
    if '--coaches-only' in sys.argv:
        coaches_only(); return
    if '--status-only' in sys.argv:
        status_only(); return
    today=datetime.date.today()
    week, teams, injured, ok = fetch_espn()
    if len(ok)<30:
        print(json.dumps({"error":f"only {len(ok)}/32 team rosters fetched; aborting"})); sys.exit(1)
    d=json.load(open(ROSTER))
    n0=len(d['players'])
    moves,unret,cuts,jset = reconcile(d, teams, ok)
    nov = apply_overrides(d)
    npk = apply_pick_trades(d)
    ninj = apply_injuries(d, injured, week, today)
    ncoach = apply_coaches(d)
    ncon = fix_contracts(d)
    assert len(d['players'])==n0
    json.dump(d, open(ROSTER,'w'), ensure_ascii=False, allow_nan=False)
    cb = update_page(week, teams, today)
    fn = write_changelog(week, teams, today, moves, unret, cuts, ninj)
    subprocess.run([sys.executable,"scripts/build_midseason_start.py"],check=True)
    subprocess.run([sys.executable,"scripts/build_vanilla_fbgm.py"],check=True)  # FBGM download variants (Current + Week 1 start)
    subprocess.run([sys.executable,"scripts/build_mock_draft.py"],check=True)  # /mock-draft data: 2027 class, draft order, pick owners, team needs
    append_rating_changes(fn)
    print(json.dumps({"week":week,"moves":moves,"unretired":unret,"cuts":cuts,"jerseys":jset,"overrides":nov,"pickTrades":npk,"injuries":ninj,"coaches":ncoach,"contractFixes":ncon,"cacheBust":cb,"changelog":fn,"players":n0}))

if __name__=="__main__":
    main()
