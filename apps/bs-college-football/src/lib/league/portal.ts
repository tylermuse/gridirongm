/**
 * The transfer portal (docs/college/NEXT-BUILD.md step 17, spec 8.3).
 *
 * A ten-day window after departures and before development. Players enter
 * because they are stuck behind someone, running out of time, unhappy, or good
 * enough to move up. Their ratings are public. Each program offers the players
 * who fill a need, each player picks the offer he likes best on the day he
 * makes up his mind, and nobody is taken without a roster spot: a program's
 * roster plus its recruiting commitments never passes the limit.
 *
 * Coaching changes will add entries once coaches exist (step 19), and NIL will
 * add a price (step 18). Neither is wired yet.
 */
import { POSITIONS, type Position } from '@bs/sport-football/types';
import { newHeadCoach } from './coaches';
import { askOf, payBestFirst, portalPrice, potOf } from './nil';
import { gaussian, rngFor, type Rng } from './random';
import { userBoard } from './recruiting';
import { DRESSED_QUOTA, ROSTER_QUOTA, type CollegePlayer, type LeagueMeta, type LeaguePatch, type LeagueState, type PortalMove, type Program } from './types';

export const PORTAL_DAYS = 10;
/** Offers the coach can have open at once. */
export const PORTAL_OFFER_MAX = 12;
const STARTERS: Record<Position, number> = { QB: 1, RB: 1, WR: 3, TE: 1, OL: 5, DL: 4, LB: 3, CB: 2, S: 2, K: 1, P: 1 };
/** Chance of entering, before mood and class. (tune) */
const ENTRY = { blocked: 0.3, runningOut: 0.2, movingUp: 0.18, anyone: 0.03 };
const NEWS_MAX = 40;
/** A paid player's chance of entering is cut to this share; an unpaid one's is at least this. (tune) */
const PAID_STAYS = 0.5, UNPAID_LEAVES = 0.35;
/** How much more often players enter the portal the winter their head coach changes. (tune) */
const NEW_COACH = 1.5;
/** The least a program must appeal to a player for him to take a place there with no offer in hand. (tune) */
const SETTLE_FOR = 64;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const nameOf = (p: CollegePlayer) => `${p.firstName} ${p.lastName}`;

export const portalIsOpen = (meta: LeagueMeta) => meta.phase === 'portal' && !!meta.portal && !meta.portal.closed;
/** Players in the portal now. */
export const inPortal = (state: LeagueState) => state.players.filter(p => p.portal && !p.teamId);

interface Rooms {
  /** Rostered players by program, then by position (POSITIONS order), best first. */
  ovr: Map<string, number[][]>;
  size: Map<string, number>;
  /** Recruiting commitments by program, by position. */
  commits: Map<string, number[]>;
  /** Portal money each program has left, in $K. */
  money: Map<string, number>;
}

function rooms(state: LeagueState): Rooms {
  const ovr = new Map<string, number[][]>(), size = new Map<string, number>(), commits = new Map<string, number[]>(), money = new Map<string, number>();
  for (const program of state.programs) { ovr.set(program.id, POSITIONS.map(() => [])); size.set(program.id, 0); commits.set(program.id, POSITIONS.map(() => 0)); money.set(program.id, potOf(state.meta, program, 'portal')); }
  // What this window's transfers have already cost.
  for (const p of state.players) if (p.teamId && p.transfer?.season === state.meta.season && money.has(p.teamId)) money.set(p.teamId, money.get(p.teamId)! - (p.nil ?? 0));
  for (const p of state.players) if (p.teamId && ovr.has(p.teamId)) { ovr.get(p.teamId)![POSITIONS.indexOf(p.position)].push(p.ratings.overall); size.set(p.teamId, size.get(p.teamId)! + 1); }
  for (const lists of ovr.values()) for (const list of lists) list.sort((a, b) => b - a);
  for (const r of state.recruits) if (r.committedTo && commits.has(r.committedTo)) commits.get(r.committedTo)![POSITIONS.indexOf(r.position)]++;
  return { ovr, size, commits, money };
}
const promised = (r: Rooms, id: string) => r.commits.get(id)!.reduce((a, b) => a + b, 0);
/** Spots a program can still give a transfer without breaking a promise to a recruit. */
const spots = (r: Rooms, id: string, limit: number) => limit - r.size.get(id)! - promised(r, id);
const needAt = (r: Rooms, id: string, idx: number) => ROSTER_QUOTA[POSITIONS[idx]] - r.ovr.get(id)![idx].length - r.commits.get(id)![idx];

/** 0 to 100: how much he would play there. A starter's job is worth far more than a place on the bench. */
function playingTime(r: Rooms, programId: string, p: CollegePlayer): number {
  const list = r.ovr.get(programId)![POSITIONS.indexOf(p.position)];
  const ahead = list.filter(o => o >= p.ratings.overall).length;
  return ahead < STARTERS[p.position] ? 100 : ahead < DRESSED_QUOTA[p.position] ? 55 : 15;
}

/** 0 to 100: how much a player in the portal likes a program. The same every time it is asked. */
export function appeal(state: LeagueState, r: Rooms, program: Program, p: CollegePlayer): number {
  const taste = gaussian(rngFor(state.meta.seed, state.meta.season, 0, `portal:${p.id}:${program.id}`), 0, 6);
  return clamp(Math.round(0.4 * program.prestige + 0.4 * playingTime(r, program.id, p) + 0.2 * (program.state === p.homeState ? 100 : 35) + taste), 0, 100);
}

/** Why a player might leave, and how likely. */
function entryChance(p: CollegePlayer, program: Program, rank: number, leagueStarter: number, leagueStar: number, paid: boolean, shaken: boolean): { chance: number; why: PortalMove['why'] } {
  let chance = ENTRY.anyone, why: PortalMove['why'] = 'fresh start';
  const starter = rank < STARTERS[p.position];
  // A backup at a big program waits his turn more often than one at a small program: the name on the shirt is worth something.
  if (!starter && p.ratings.overall >= leagueStarter - 3) { chance = ENTRY.blocked * (1.3 - 0.7 * clamp((program.prestige - 25) / 70, 0, 1)); why = 'playing time'; }
  else if (rank >= DRESSED_QUOTA[p.position] && (p.classYear === 'JR' || p.classYear === 'SR')) { chance = ENTRY.runningOut; why = 'playing time'; }
  else if (starter && p.ratings.overall >= leagueStar && program.prestige < 55) { chance = ENTRY.movingUp; why = 'bigger program'; }
  // Mood 60 to 89 today: the unhappy leave more readily.
  chance *= clamp(1 + (70 - p.mood) / 50, 0.5, 1.8);
  if (p.mood < 65 && why === 'fresh start') why = 'unhappy';
  if (p.classYear === 'FR') chance *= 0.5;
  if (p.position === 'K' || p.position === 'P') chance *= 0.5;
  // A new head coach unsettles a roster.
  if (shaken) { chance *= NEW_COACH; if (why === 'fresh start') why = 'coaching change'; }
  // Money: a player who asked and was paid mostly stays. One who was turned down looks around.
  if (askOf(p.ratings.overall) > 0) {
    if (paid) chance *= PAID_STAYS;
    else if (chance < UNPAID_LEAVES) { chance = UNPAID_LEAVES; why = 'money'; }
  }
  return { chance, why };
}

/** Day 0: the portal opens and everyone who is leaving goes in. */
export function openPortal(state: LeagueState, rng: Rng): LeaguePatch {
  const { meta } = state;
  const byProgram = new Map<string, CollegePlayer[][]>(state.programs.map(p => [p.id, POSITIONS.map(() => [])]));
  for (const p of state.players) if (p.teamId) byProgram.get(p.teamId)?.[POSITIONS.indexOf(p.position)].push(p);
  for (const lists of byProgram.values()) for (const list of lists) list.sort((a, b) => b.ratings.overall - a.ratings.overall || a.id.localeCompare(b.id));
  // What a starter looks like at each position across the league, and what a very good one looks like.
  const leagueStarter: number[] = [], leagueStar: number[] = [];
  POSITIONS.forEach((pos, idx) => {
    const starters: number[] = [];
    for (const lists of byProgram.values()) for (const p of lists[idx].slice(0, STARTERS[pos])) starters.push(p.ratings.overall);
    starters.sort((a, b) => a - b);
    leagueStarter[idx] = starters[Math.floor(starters.length / 2)] ?? 60;
    leagueStar[idx] = starters[Math.floor(starters.length * 0.6)] ?? 68;
  });

  const entered: CollegePlayer[] = [];
  const left: PortalMove[] = [];
  const gone = new Set<string>();
  let unpaid = 0;
  for (const program of state.programs) {
    const lists = byProgram.get(program.id)!;
    // Who is paid to stay: the coach's own choices for his program, best first out of the pot everywhere else.
    const mine = program.id === meta.userProgramId;
    const shaken = newHeadCoach(state, program);
    const paid = mine ? new Map(lists.flat().filter(p => (p.nil ?? 0) > 0).map(p => [p.id, p.nil!])) : payBestFirst(lists.flat(), potOf(meta, program, 'retain'));
    if (mine) unpaid = lists.flat().filter(p => askOf(p.ratings.overall) > 0 && !paid.has(p.id)).length;
    // Nobody empties a position room: a program keeps enough to dress.
    lists.forEach((list, idx) => {
      let leaving = 0;
      list.forEach((p, rank) => {
        const { chance, why } = entryChance(p, program, rank, leagueStarter[idx], leagueStar[idx], paid.has(p.id), shaken);
        if (rng() >= chance || list.length - leaving <= DRESSED_QUOTA[p.position]) return;
        leaving++;
        gone.add(p.id);
        entered.push({ ...p, teamId: null, injury: null, nil: 0, portal: { from: program.id, why, decides: 2 + Math.floor(rng() * (PORTAL_DAYS - 2)), offers: [] } });
        if (program.id === meta.userProgramId) left.push({ playerId: p.id, name: nameOf(p), position: p.position, overall: p.ratings.overall, from: program.id, why });
      });
    });
  }
  const programs = state.programs.map(program => {
    const depthChart = { ...program.depthChart };
    for (const position of POSITIONS) depthChart[position] = (depthChart[position] ?? []).filter(id => !gone.has(id));
    return { ...program, depthChart };
  });
  left.sort((a, b) => b.overall - a.overall);
  return {
    meta: {
      ...meta, phase: 'portal',
      portal: { day: 0, closed: false, entered: entered.length, moved: 0, returned: 0, leftSport: 0, news: [] },
      offseason: { ...meta.offseason!, portal: { left, joined: [] }, unpaid },
    },
    programs, players: entered,
  };
}

/** Whether the coach's staff runs the portal for him: the same switch as auto-recruit. */
const userOnAuto = (state: LeagueState) => { try { return userBoard(state).auto; } catch { return false; } };

/** One day of the window. After the last day the portal closes: the unsigned go back if there is room, or leave. */
export function portalDay(state: LeagueState): LeaguePatch {
  const { meta } = state;
  const portal = meta.portal!;
  const day = portal.day + 1;
  const limit = meta.rosterLimit;
  const r = rooms(state);
  const programs = new Map(state.programs.map(p => [p.id, p]));
  const auto = userOnAuto(state);
  const pool = inPortal(state).map(p => ({ ...p, portal: { ...p.portal!, offers: [...p.portal!.offers] } }));
  const changed = new Map<string, CollegePlayer>();
  const touch = (p: CollegePlayer) => changed.set(p.id, p);

  // 1. Programs offer. Each one fills what it is short of with the best players it could really use and really get.
  const open = new Map<string, number[]>(state.programs.map(p => [p.id, POSITIONS.map(() => 0)]));
  for (const p of pool) for (const id of p.portal!.offers) if (open.has(id)) open.get(id)![POSITIONS.indexOf(p.position)]++;
  const byPosition = POSITIONS.map(pos => pool.filter(p => p.position === pos).sort((a, b) => b.ratings.overall - a.ratings.overall || a.id.localeCompare(b.id)));
  for (const program of state.programs) {
    if (program.id === meta.userProgramId && !auto) continue;
    const left = spots(r, program.id, limit);
    if (left <= 0) continue;
    // Never more offers out than it could honour, give or take two.
    let out = open.get(program.id)!.reduce((a, b) => a + b, 0);
    POSITIONS.forEach((pos, idx) => {
      // A hole to fill, or failing that room for one player good enough to start.
      const short = needAt(r, program.id, idx);
      const need = Math.max(short, 1);
      const list = r.ovr.get(program.id)![idx];
      const best = list[0] ?? 50;
      const useful = short > 0 ? list[Math.min(list.length, DRESSED_QUOTA[pos]) - 1] ?? 0 : (list[STARTERS[pos] - 1] ?? 0) + 1;
      for (const p of byPosition[idx]) {
        if (open.get(program.id)![idx] >= need + (short > 0 ? 1 : 0) || out >= left + 2) break;
        if (p.portal!.from === program.id || p.portal!.offers.includes(program.id) || portalPrice(p.ratings.overall) > r.money.get(program.id)!) continue;
        // Out of its league, or no better than what it has.
        if (p.ratings.overall > best + 6 || p.ratings.overall < useful) continue;
        p.portal!.offers.push(program.id);
        open.get(program.id)![idx]++;
        out++;
        touch(p);
      }
    });
  }

  // 2. Players who have made up their minds pick the offer they like best, best player first.
  const news = [...portal.news];
  const joined = [...(meta.offseason?.portal?.joined ?? [])];
  const leftRows = (meta.offseason?.portal?.left ?? []).map(row => ({ ...row }));
  let moved = portal.moved;
  const sorted = [...pool].sort((a, b) => b.ratings.overall - a.ratings.overall || a.id.localeCompare(b.id));
  for (const p of sorted) {
    if (day < p.portal!.decides && day < PORTAL_DAYS) continue;
    const idx = POSITIONS.indexOf(p.position);
    const price = portalPrice(p.ratings.overall);
    const choices = p.portal!.offers
      .filter(id => programs.has(id) && spots(r, id, limit) > 0 && r.ovr.get(id)![idx].length < ROSTER_QUOTA[p.position] + 2 && r.money.get(id)! >= price)
      .map(id => ({ id, score: appeal(state, r, programs.get(id)!, p) }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    let choice = choices[0];
    // Three days without an offer and he starts calling round: he takes a place at a program short at his position that
    // could use him, if he likes it well enough. Otherwise he would sooner go back.
    if (!choice && (day >= p.portal!.decides + 3 || day >= PORTAL_DAYS)) {
      choice = state.programs
        .filter(program => program.id !== p.portal!.from && (program.id !== meta.userProgramId || auto) && spots(r, program.id, limit) > 0 && needAt(r, program.id, idx) > 0 && r.money.get(program.id)! >= price
          && p.ratings.overall >= (r.ovr.get(program.id)![idx][DRESSED_QUOTA[p.position] - 1] ?? 0))
        .map(program => ({ id: program.id, score: appeal(state, r, program, p) }))
        .filter(c => c.score >= SETTLE_FOR)
        .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))[0];
    }
    if (!choice) continue;
    const from = p.portal!.from;
    const { portal: _gone, ...rest } = p; void _gone;
    touch({ ...rest, teamId: choice.id, nil: price, transfer: { from, season: meta.season } });
    r.money.set(choice.id, r.money.get(choice.id)! - price);
    const list = r.ovr.get(choice.id)![idx]; list.push(p.ratings.overall); list.sort((a, b) => b - a);
    r.size.set(choice.id, r.size.get(choice.id)! + 1);
    moved++;
    news.push({ playerId: p.id, name: nameOf(p), position: p.position, overall: p.ratings.overall, from, to: choice.id, why: p.portal!.why, day });
    if (choice.id === meta.userProgramId) joined.push(p.id);
    const mine = leftRows.find(row => row.playerId === p.id); if (mine) { mine.to = choice.id; mine.day = day; }
  }

  // 3. The last day: anyone unsigned goes back if his old school still has a spot, or gives up the game.
  let returned = portal.returned, leftSport = portal.leftSport;
  const deletePlayers: string[] = [];
  if (day >= PORTAL_DAYS) {
    for (const p of sorted) {
      if (changed.get(p.id)?.teamId) continue;
      const from = p.portal!.from;
      const mine = leftRows.find(row => row.playerId === p.id);
      if (programs.has(from) && limit - r.size.get(from)! - promised(r, from) > 0) {
        const { portal: _gone, ...rest } = p; void _gone;
        touch({ ...rest, teamId: from });
        r.size.set(from, r.size.get(from)! + 1);
        returned++;
        if (mine) { mine.to = from; mine.day = day; }
      } else {
        changed.delete(p.id);
        if (p.awards?.length) touch({ ...p, portal: undefined, departed: { season: meta.season, reason: 'left', programId: from } });
        else deletePlayers.push(p.id);
        leftSport++;
        if (mine) { mine.to = null; mine.day = day; }
      }
    }
  }
  const goneIds = new Set(deletePlayers);
  news.sort((a, b) => b.overall - a.overall || a.playerId.localeCompare(b.playerId));
  return {
    meta: {
      ...meta,
      portal: { ...portal, day, closed: day >= PORTAL_DAYS, moved, returned, leftSport, news: news.slice(0, NEWS_MAX) },
      offseason: { ...meta.offseason!, portal: { left: leftRows, joined } },
    },
    players: [...changed.values()],
    deletePlayers,
    deletePlayerStats: state.playerSeasonStats.filter(s => goneIds.has(s.playerId)).map(s => ({ playerId: s.playerId, season: s.season })),
  };
}

export type PortalAction = { type: 'offer' | 'withdraw'; playerId: string };

/** The coach offers a player in the portal a place, or takes the offer back. */
export function portalAction(state: LeagueState, action: PortalAction): { patch: LeaguePatch } | { error: string } {
  const { meta } = state;
  if (!portalIsOpen(meta)) return { error: 'The transfer portal is closed.' };
  const p = state.players.find(x => x.id === action.playerId);
  if (!p?.portal || p.teamId) return { error: 'He is no longer in the portal.' };
  const me = meta.userProgramId;
  const has = p.portal.offers.includes(me);
  if (action.type === 'withdraw') {
    if (!has) return { error: 'You have not offered him.' };
    return { patch: { players: [{ ...p, portal: { ...p.portal, offers: p.portal.offers.filter(id => id !== me) } }] } };
  }
  if (has) return { error: 'You have already offered him.' };
  if (p.portal.from === me) return { error: 'He just left your program. He will come back on the last day if nobody takes him and you still have a spot.' };
  const r = rooms(state);
  const price = portalPrice(p.ratings.overall);
  if (price > r.money.get(me)!) return { error: `He costs $${price}K and you have $${Math.max(0, r.money.get(me)!)}K of portal money left.` };
  if (spots(r, me, meta.rosterLimit) <= 0) return { error: `You have no open spot: your roster and your recruiting commitments already add up to ${meta.rosterLimit}.` };
  const mine = inPortal(state).filter(x => x.portal!.offers.includes(me)).length;
  if (mine >= PORTAL_OFFER_MAX) return { error: `You can have ${PORTAL_OFFER_MAX} offers open at once. Withdraw one first.` };
  return { patch: { players: [{ ...p, portal: { ...p.portal, offers: [...p.portal.offers, me] } }] } };
}

export interface PortalRow {
  player: CollegePlayer;
  /** How much he likes your program, 0 to 100. */
  appeal: number;
  offered: boolean;
  offers: number;
  /** Your place among his offers by how much he likes each, 1 for first. 0 if you have not offered. */
  place: number;
  /** The program he likes best of those that have offered, if it is not you. */
  leaderId?: string;
  /** Where he would sit on your depth chart: 1 is the starter. */
  depth: number;
  /** What he costs out of the portal pot, in $K. */
  price: number;
}
export interface PortalView {
  open: boolean;
  day: number;
  rows: PortalRow[];
  /** Roster spots you can still fill without breaking a promise to a recruit. */
  spots: number;
  roster: number;
  commits: number;
  offersOut: number;
  /** Portal money left, in $K. */
  money: number;
  /** Players you are short of at each position, counting commitments. */
  needs: { position: Position; short: number }[];
}

export function portalView(state: LeagueState): PortalView {
  const { meta } = state;
  const me = meta.userProgramId;
  const r = rooms(state);
  const programs = new Map(state.programs.map(p => [p.id, p]));
  const user = programs.get(me)!;
  const rows: PortalRow[] = inPortal(state).map(p => {
    const scored = p.portal!.offers.filter(id => programs.has(id)).map(id => ({ id, score: appeal(state, r, programs.get(id)!, p) })).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    const place = scored.findIndex(s => s.id === me) + 1;
    return {
      player: p, appeal: appeal(state, r, user, p), offered: place > 0, offers: scored.length, place,
      leaderId: scored[0] && scored[0].id !== me ? scored[0].id : undefined,
      depth: r.ovr.get(me)![POSITIONS.indexOf(p.position)].filter(o => o >= p.ratings.overall).length + 1,
      price: portalPrice(p.ratings.overall),
    };
  }).sort((a, b) => b.player.ratings.overall - a.player.ratings.overall || a.player.id.localeCompare(b.player.id));
  return {
    open: portalIsOpen(meta), day: meta.portal?.day ?? 0, rows,
    spots: Math.max(0, spots(r, me, meta.rosterLimit)), roster: r.size.get(me)!, commits: promised(r, me),
    offersOut: rows.filter(row => row.offered).length, money: Math.max(0, r.money.get(me)!),
    needs: POSITIONS.map((position, idx) => ({ position, short: needAt(r, me, idx) })).filter(n => n.short > 0),
  };
}
