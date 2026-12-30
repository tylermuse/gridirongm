/**
 * The regular-season schedule: 12 games for every program in 14 weeks
 * (docs/college/NEXT-BUILD.md section 5.2).
 *
 * Built in three passes:
 * 1. Conference games. Nine in the Big Ten, SEC, Big 12 and ACC, eight
 *    elsewhere, everyone once in a conference too small for that. Which
 *    opponents a team misses rotates by season, and no two conference mates
 *    go four seasons without meeting. Same-conference rivals play every year.
 *    The ACC has 17 teams, and 17 teams cannot all play nine: one team, a
 *    different one each year, plays eight.
 * 2. Non-conference games, up to 12 each. Rivals from other conferences play
 *    every year, and every power-conference team gets at least one power
 *    opponent. Independents play all 12 this way.
 * 3. Weeks. Rivalry games late, non-conference games early, at most one game
 *    a week. Home and away come out at six each.
 *
 * Pure: the same programs, season and stream give the same schedule.
 */
import rivalryData from '../data/rivalries.json';
import { pick, type Rng } from './random';
import {
  DEFAULT_CONFERENCE_GAMES, NINE_GAME_CONFERENCES, NON_CONFERENCE_WEEKS, POWER_CONFERENCES, POWER_INDEPENDENTS, RIVALRY_WEEKS, isIndependent,
} from './tuning';
import { GAMES_PER_PROGRAM, REGULAR_SEASON_WEEKS, type Game, type Program } from './types';

interface Pairing { a: number; b: number; conference: boolean; rivalry: boolean }

const RIVALRIES = rivalryData as [string, string][];
const key = (a: number, b: number) => (a < b ? a * 1000 + b : b * 1000 + a);

function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** Conference games a team in this conference plays, before the "one ACC team plays eight" exception. */
export function conferenceGamesFor(conference: string, members: number): number {
  if (isIndependent(conference)) return 0;
  return Math.min(members - 1, NINE_GAME_CONFERENCES.includes(conference) ? 9 : DEFAULT_CONFERENCE_GAMES);
}

/**
 * The pairs of one conference that do NOT play this season, as positions in the
 * conference's member list (which is in a fixed order, so the rotation carries
 * from season to season).
 */
function skippedPairs(n: number, games: number, season: number): [number, number][] {
  const skipEach = n - 1 - games;
  const out: [number, number][] = [];
  if (skipEach <= 0) return out;
  if (n % 2 === 0) {
    // Even: the round-robin "circle" splits all pairs into n-1 rounds of n/2. Skip a block of rounds, moving on each season.
    const rounds = n - 1;
    for (let j = 0; j < skipEach; j++) {
      const r = (season * skipEach + j) % rounds;
      out.push([n - 1, r]);
      for (let i = 1; i < n / 2; i++) out.push([(r + i) % rounds, (r - i + rounds) % rounds]);
    }
    return out;
  }
  // Odd: skip whole "steps" around the circle (everyone misses the two teams that many seats away).
  const steps = (n - 1) / 2;
  const full = Math.floor(skipEach / 2);
  const perSeason = full + (skipEach % 2);
  const stepAt = (j: number) => ((season * perSeason + j) % steps) + 1;
  for (let j = 0; j < full; j++) for (let i = 0; i < n; i++) out.push([i, (i + stepAt(j)) % n]);
  if (skipEach % 2) {
    // One more skipped game each is impossible with an odd number of teams. Walk one more step's circle taking
    // every other pair, plus one extra: a single team (a different one each season) sits out two and plays one fewer.
    const step = stepAt(full);
    let at = (season * step) % n;
    for (let e = 0; e < (n - 1) / 2; e++) { out.push([at, (at + step) % n]); at = (at + 2 * step) % n; }
    out.push([at, (at + step) % n]);
  }
  return out;
}

/** The first season of any league. Conference rotation is worked out from here forward, so it needs no saved history. */
const BASE_SEASON = 2026;
/** Conference mates should not go this many seasons without meeting. */
const MAX_SEASONS_APART = 4;
const conferenceCache = new Map<string, Map<number, Set<number>>>();

/**
 * Who plays whom inside one conference in a season, as a set of pair keys over
 * positions in `ids` (a fixed order). Starts from the rotation above, then
 * trades games two at a time (a-c and b-d become a-b and c-d, so nobody's
 * total changes) until rivals play and no pair has gone too long without
 * meeting. It replays every season from BASE_SEASON to know who met when,
 * which is cheap and keeps the function pure.
 */
function conferenceGamesIn(ids: string[], games: number, rivalPairs: Set<number>, season: number): Set<number> {
  const cacheKey = `${ids.join(',')}|${games}|${[...rivalPairs].join(',')}`;
  let bySeason = conferenceCache.get(cacheKey);
  if (!bySeason) { bySeason = new Map(); conferenceCache.set(cacheKey, bySeason); }
  const n = ids.length;
  const lastMet = new Map<number, number>();
  const met = (k: number) => lastMet.get(k) ?? BASE_SEASON - 1;
  let playing = new Set<number>();
  for (let year = Math.min(season, BASE_SEASON); year <= season; year++) {
    const cached = bySeason.get(year);
    if (cached) {
      playing = cached;
    } else {
      const skipped = new Set(skippedPairs(n, games, year).map(([x, y]) => key(x, y)));
      playing = new Set<number>();
      for (let x = 0; x < n; x++) for (let y = x + 1; y < n; y++) if (!skipped.has(key(x, y))) playing.add(key(x, y));
      // Pairs that must play this year: rivals first, then anyone about to go too long without meeting.
      const must: number[] = [];
      for (let x = 0; x < n; x++) for (let y = x + 1; y < n; y++) if (rivalPairs.has(key(x, y)) && !playing.has(key(x, y))) must.push(key(x, y));
      for (let x = 0; x < n; x++) for (let y = x + 1; y < n; y++) {
        const k = key(x, y);
        if (!rivalPairs.has(k) && !playing.has(k) && year - met(k) >= MAX_SEASONS_APART) must.push(k);
      }
      const locked = new Set<number>(rivalPairs);
      for (const k of must) {
        if (playing.has(k)) continue;   // an earlier trade already brought this pair in
        const a = Math.floor(k / 1000), b = k % 1000;
        // Give up the two games whose teams met most recently, and add the c-d pair that has waited longest.
        let best: [number, number] | null = null, bestScore = -Infinity;
        for (let c = 0; c < n; c++) {
          if (c === a || c === b || !playing.has(key(a, c)) || locked.has(key(a, c))) continue;
          for (let d = 0; d < n; d++) {
            if (d === a || d === b || d === c || !playing.has(key(b, d)) || locked.has(key(b, d)) || playing.has(key(c, d))) continue;
            const giveUp = Math.max(year - 1 - met(key(a, c)), year - 1 - met(key(b, d)));
            const score = (year - met(key(c, d))) - 10 * giveUp;
            if (score > bestScore) { bestScore = score; best = [c, d]; }
          }
        }
        if (!best) continue;
        const [c, d] = best;
        playing.delete(key(a, c)); playing.delete(key(b, d)); playing.add(k); playing.add(key(c, d));
        locked.add(k); locked.add(key(c, d));
      }
      bySeason.set(year, playing);
    }
    for (const k of playing) lastMet.set(k, year);
  }
  return playing;
}

function conferencePairings(programs: Program[], season: number, rivals: Set<number>): Pairing[] {
  const out: Pairing[] = [];
  const members = new Map<string, number[]>();
  programs.forEach((p, i) => { if (!members.has(p.conference)) members.set(p.conference, []); members.get(p.conference)!.push(i); });
  for (const [conference, unsorted] of members) {
    const list = [...unsorted].sort((x, y) => programs[x].id.localeCompare(programs[y].id));
    const n = list.length;
    const games = conferenceGamesFor(conference, n);
    if (games <= 0) continue;
    const rivalPairs = new Set<number>();
    for (let x = 0; x < n; x++) for (let y = x + 1; y < n; y++) if (rivals.has(key(list[x], list[y]))) rivalPairs.add(key(x, y));
    for (const k of conferenceGamesIn(list.map(i => programs[i].id), games, rivalPairs, season)) {
      const a = list[Math.floor(k / 1000)], b = list[k % 1000];
      out.push({ a, b, conference: true, rivalry: rivals.has(key(a, b)) });
    }
  }
  return out;
}

/** Fills every program up to 12 games with opponents from other conferences. Null if this shuffle paints itself into a corner. */
function nonConferencePairings(rng: Rng, programs: Program[], needIn: number[], rivals: Set<number>): Pairing[] | null {
  const need = [...needIn];
  const met = new Set<number>();
  const out: Pairing[] = [];
  const canMeet = (x: number, y: number) =>
    x !== y && need[x] > 0 && need[y] > 0 && !met.has(key(x, y))
    && (programs[x].conference !== programs[y].conference || isIndependent(programs[x].conference));
  const add = (x: number, y: number) => { met.add(key(x, y)); need[x]--; need[y]--; out.push({ a: x, b: y, conference: false, rivalry: rivals.has(key(x, y)) }); };

  // Rivals in different conferences play every year.
  for (const k of rivals) {
    const a = Math.floor(k / 1000), b = k % 1000;
    if (programs[a].conference !== programs[b].conference && canMeet(a, b)) add(a, b);
  }
  // Every power team gets a power opponent from another conference.
  const isPower = (i: number) => POWER_CONFERENCES.includes(programs[i].conference) || POWER_INDEPENDENTS.includes(programs[i].id);
  const hasPower = new Set<number>();
  for (const p of out) if (isPower(p.a) && isPower(p.b)) { hasPower.add(p.a); hasPower.add(p.b); }
  const power = shuffled(rng, programs.map((_, i) => i).filter(isPower));
  for (const x of power) {
    if (hasPower.has(x)) continue;
    const y = power.find(c => !hasPower.has(c) && canMeet(x, c)) ?? power.find(c => canMeet(x, c));
    if (y === undefined) return null;
    add(x, y); hasPower.add(x); hasPower.add(y);
  }
  // Everyone else: the program needing the most games takes the programs needing the most. Ties are random.
  const tiebreak = programs.map(() => rng());
  for (;;) {
    let t = -1;
    for (let i = 0; i < need.length; i++) if (need[i] > 0 && (t < 0 || need[i] > need[t] || (need[i] === need[t] && tiebreak[i] < tiebreak[t]))) t = i;
    if (t < 0) return out;
    const candidates = programs.map((_, i) => i).filter(i => canMeet(t, i)).map(i => ({ i, r: rng() })).sort((x, y) => need[y.i] - need[x.i] || x.r - y.r);
    if (candidates.length < need[t]) return null;
    for (const { i } of candidates.slice(0, need[t])) add(t, i);
  }
}

/** Gives every game a week so that no program plays twice in one. Null if this ordering cannot be finished. */
function assignWeeks(rng: Rng, teamCount: number, games: Pairing[]): number[] | null {
  const W = REGULAR_SEASON_WEEKS;
  // at[team][week] = game index + 1, or 0 when the team is open that week.
  const at = Array.from({ length: teamCount }, () => new Int32Array(W + 1));
  const week = new Array<number>(games.length).fill(0);
  const set = (g: number, w: number) => { week[g] = w; at[games[g].a][w] = g + 1; at[games[g].b][w] = g + 1; };
  const indexes = games.map((_, i) => i);
  const order = [
    ...shuffled(rng, indexes.filter(i => games[i].rivalry)),
    ...shuffled(rng, indexes.filter(i => !games[i].rivalry && !games[i].conference)),
    ...shuffled(rng, indexes.filter(i => !games[i].rivalry && games[i].conference)),
  ];
  for (const g of order) {
    const { a: u, b: v, conference, rivalry } = games[g];
    const both: number[] = [];
    for (let w = 1; w <= W; w++) if (!at[u][w] && !at[v][w]) both.push(w);
    if (both.length) {
      if (rivalry) {
        set(g, RIVALRY_WEEKS.find(w => both.includes(w)) ?? Math.max(...both));
      } else {
        const preferred = both.filter(w => (conference ? w > NON_CONFERENCE_WEEKS : w <= NON_CONFERENCE_WEEKS));
        set(g, pick(rng, preferred.length ? preferred : both));
      }
      continue;
    }
    // No week is open for both. Take a week `a` open for u and a week `b` open for v, and swap a and b along the
    // chain of games that starts at v. That opens `a` for v, unless the chain runs back into u.
    let placed = false;
    for (let a = 1; a <= W && !placed; a++) {
      if (at[u][a]) continue;
      for (let b = 1; b <= W && !placed; b++) {
        if (at[v][b]) continue;
        const chain: number[] = [];
        let team = v, w = a, reachesU = false;
        while (at[team][w]) {
          const h = at[team][w] - 1;
          chain.push(h);
          team = games[h].a === team ? games[h].b : games[h].a;
          if (team === u) { reachesU = true; break; }
          w = w === a ? b : a;
        }
        if (reachesU) continue;
        for (const h of chain) { at[games[h].a][week[h]] = 0; at[games[h].b][week[h]] = 0; }
        for (const h of chain) set(h, week[h] === a ? b : a);
        set(g, a);
        placed = true;
      }
    }
    if (!placed) return null;
  }
  return week;
}

/** Six home games each: start from a coin flip, then pass home games from programs with too many to programs with too few. */
function assignHosts(rng: Rng, teamCount: number, pairings: Pairing[]): number[] {
  const host = pairings.map(p => (rng() < 0.5 ? p.a : p.b));
  const homeGames = new Array<number>(teamCount).fill(0);
  host.forEach(h => { homeGames[h]++; });
  const half = GAMES_PER_PROGRAM / 2;
  const gamesOf: number[][] = Array.from({ length: teamCount }, () => []);
  pairings.forEach((p, i) => { gamesOf[p.a].push(i); gamesOf[p.b].push(i); });
  for (;;) {
    const from = homeGames.findIndex(h => h > half);
    if (from < 0) break;
    // Follow "hosts" links from `from` to a program hosting too few, then reverse every game on the way.
    const via = new Int32Array(teamCount).fill(-1);
    const seen = new Uint8Array(teamCount); seen[from] = 1;
    const queue = [from];
    let to = -1;
    while (queue.length && to < 0) {
      const t = queue.shift()!;
      for (const g of gamesOf[t]) {
        if (host[g] !== t) continue;
        const other = pairings[g].a === t ? pairings[g].b : pairings[g].a;
        if (seen[other]) continue;
        seen[other] = 1; via[other] = g;
        if (homeGames[other] < half) { to = other; break; }
        queue.push(other);
      }
    }
    if (to < 0) break;
    for (let t = to; t !== from;) {
      const g = via[t];
      const previous = pairings[g].a === t ? pairings[g].b : pairings[g].a;
      host[g] = t; t = previous;
    }
    homeGames[from]--; homeGames[to]++;
  }
  return host;
}

const MAX_TRIES = 50;

export function buildSchedule(programs: Program[], season: number, rng: Rng): Game[] {
  const indexOf = new Map(programs.map((p, i) => [p.id, i]));
  const rivals = new Set<number>();
  for (const [x, y] of RIVALRIES) { const a = indexOf.get(x), b = indexOf.get(y); if (a !== undefined && b !== undefined) rivals.add(key(a, b)); }

  // Conference games do not depend on the dice: the rotation is by season.
  const conference = conferencePairings(programs, season, rivals);
  const need = programs.map(() => GAMES_PER_PROGRAM);
  for (const p of conference) { need[p.a]--; need[p.b]--; }

  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    const nonConference = nonConferencePairings(rng, programs, need, rivals);
    if (!nonConference) continue;
    const pairings = [...conference, ...nonConference];
    const weeks = assignWeeks(rng, programs.length, pairings);
    if (!weeks) continue;
    const host = assignHosts(rng, programs.length, pairings);
    return pairings
      .map((p, i) => ({ ...p, week: weeks[i], home: host[i] }))
      .sort((x, y) => x.week - y.week || x.a - y.a)
      .map((p, i): Game => ({
        id: `${season.toString(36)}.${i.toString(36)}`, season, week: p.week,
        homeId: programs[p.home].id, awayId: programs[p.home === p.a ? p.b : p.a].id,
        conference: p.conference, ...(p.rivalry ? { rivalry: true } : {}), played: false, homeScore: 0, awayScore: 0,
      }));
  }
  throw new Error(`buildSchedule: no valid ${season} schedule after ${MAX_TRIES} tries`);
}
