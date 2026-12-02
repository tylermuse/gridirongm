/**
 * Phase 0 scale-and-balance spike for BS College Football (throwaway).
 * See docs/college/BUILD-SPEC.md section 7 and docs/college/SPIKE-RESULTS.md.
 *
 * Uses the existing BS Football engine as it is (generatePlayer, simulateGame).
 * Nothing under src/ is changed. Math.random is replaced by a seeded PRNG so
 * every run gives the same numbers.
 */
import type { Player, Position, GameResult, PlayerStats, PlayerRatings } from '@/types';
import { emptyStats } from '@/types';
import { generatePlayer, generateRoster, recalculateOvr, POSITION_WEIGHTS } from '@/lib/engine/playerGen';
import { simulateGame } from '@/lib/engine/simulate';

// ── seeded randomness ───────────────────────────────────────────────────────
export function seedRandom(seed: number): void {
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// ids come from their own stream so they are stable and the same length as the
// uuids BS Football uses (id length matters for save size)
let idState = 0x9e3779b9;
function idRand(): number {
  idState ^= idState << 13; idState ^= idState >>> 17; idState ^= idState << 5;
  return (idState >>> 0) / 4294967296;
}
export function resetIds(seed = 0x9e3779b9): void { idState = seed; }
function uuidLike(): string {
  const h = (n: number) => { let s = ''; for (let i = 0; i < n; i++) s += Math.floor(idRand() * 16).toString(16); return s; };
  return `${h(8)}-${h(4)}-4${h(3)}-a${h(3)}-${h(12)}`;
}
function gaussian(mean: number, sd: number): number {
  const u = 1 - Math.random(); const v = Math.random();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ── league shape ────────────────────────────────────────────────────────────
export const TEAM_COUNT = 138;
export const ROSTER_SPEC: [Position, number][] = [
  ['QB', 5], ['RB', 6], ['WR', 11], ['TE', 5], ['OL', 15], ['DL', 12], ['LB', 10], ['CB', 10], ['S', 7], ['K', 2], ['P', 2],
]; // 85
export const STARTERS: Partial<Record<Position, number>> = { QB: 1, RB: 1, WR: 3, TE: 1, OL: 5, DL: 4, LB: 3, CB: 2, S: 2 }; // 22
/** A "dressed" two-deep, used to test what passing fewer players to the sim does. */
export const TWO_DEEP: Partial<Record<Position, number>> = { QB: 2, RB: 4, WR: 7, TE: 3, OL: 8, DL: 8, LB: 6, CB: 5, S: 4, K: 1, P: 1 }; // 49
const CLASS_YEARS = ['FR', 'SO', 'JR', 'SR'] as const;
const CLASS_SHARE = [0.30, 0.26, 0.23, 0.21];
const CLASS_ADJ = [-7, -3, 0, 3];
const STATES = ['TX', 'CA', 'FL', 'GA', 'OH', 'PA', 'AL', 'LA', 'NC', 'MI', 'IL', 'TN', 'VA', 'NJ', 'SC', 'MS', 'OK', 'AZ', 'WA', 'MO'];
/** talent-mean passed to generatePlayer for the best and worst program (a junior of average ability).
 *  Tuned so measured starting-22 OVR lands in the spec's bands; see results. */
export const TOP_MEAN = 80;
export const BOTTOM_MEAN = 56;

export interface Meta { classIdx: number; stars: 2 | 3 | 4 | 5; homeState: string; firstSeason: number; awards: { award: string; season: number }[]; drafted?: boolean }
export interface Program {
  id: string; school: string; nickname: string; abbreviation: string;
  primaryColor: string; secondaryColor: string; conferenceId: string; state: string;
  prestige: number; facilities: number; academics: number; fanbase: number; nilBudget: number;
  depthChart: Record<string, string[]>; baseFormation: '3-4' | '4-3' | 'Nickel';
  coaches: { id: string; firstName: string; lastName: string; role: string; rating: number; age: number }[];
  rivals: string[]; record: { wins: number; losses: number; ties: number; pointsFor: number; pointsAgainst: number };
}
export interface League {
  programs: Program[];
  mean: Map<string, number>;           // generator talent mean per program (not persisted)
  power: Set<string>;
  conferences: string[][];
  players: Player[];                   // active, full BS Football Player shape (what the sim reads)
  byId: Map<string, Player>;
  roster: Map<string, Player[]>;       // per-team, sorted by depth
  meta: Map<string, Meta>;
  retired: Player[];                   // BS Football keeps retired players in the save forever
  statRows: StatRow[];                 // slim model: playerSeasonStats
  prunedIds: Set<string>;              // departed players reduced to a one-line summary (spec 6.2)
  summaries: object[];
  keptDeparted: object[];              // departed but drafted or decorated: kept as slim rows
  gameLines: object[];                 // slim model: compact line for every game, all seasons
  fullBoxes: GameResult[];             // slim model: full box for user + playoff-sized sample
  currentGames: GameResult[];          // full model: this season's schedule with full results
  history: object[];
  userTeamId: string;
  season: number;
}
export type StatRow = { playerId: string; season: number; teamId: string } & Partial<PlayerStats>;

function newPlayer(lg: Pick<League, 'mean' | 'meta'>, teamId: string, pos: Position, classIdx: number, season: number): Player {
  const talent = lg.mean.get(teamId)! + CLASS_ADJ[classIdx] + gaussian(0, 4);
  const p = generatePlayer(pos, talent, { age: 18 + classIdx, experience: 0, teamId });
  p.id = uuidLike();
  const ovr = p.ratings.overall;
  lg.meta.set(p.id, {
    classIdx, homeState: STATES[Math.floor(Math.random() * STATES.length)], firstSeason: season - classIdx, awards: [],
    stars: (ovr - CLASS_ADJ[classIdx] >= 78 ? 5 : ovr - CLASS_ADJ[classIdx] >= 70 ? 4 : ovr - CLASS_ADJ[classIdx] >= 60 ? 3 : 2),
  });
  return p;
}
function pickClass(): number {
  const r = Math.random(); let acc = 0;
  for (let i = 0; i < 4; i++) { acc += CLASS_SHARE[i]; if (r < acc) return i; }
  return 3;
}
const POS_ORDER: Position[] = ROSTER_SPEC.map(([p]) => p);
export function rebuildRosters(lg: League): void {
  lg.roster = new Map(lg.programs.map(t => [t.id, []]));
  for (const p of lg.players) lg.roster.get(p.teamId!)!.push(p);
  for (const t of lg.programs) {
    const r = lg.roster.get(t.id)!;
    r.sort((a, b) => POS_ORDER.indexOf(a.position) - POS_ORDER.indexOf(b.position) || b.ratings.overall - a.ratings.overall);
    const dc: Record<string, string[]> = {};
    for (const p of r) (dc[p.position] ??= []).push(p.id);
    t.depthChart = dc;
  }
}
export function starterOvr(roster: Player[]): number {
  let sum = 0, n = 0;
  const seen: Record<string, number> = {};
  for (const p of roster) { // roster is sorted by OVR within position
    const want = STARTERS[p.position] ?? 0;
    const have = seen[p.position] ?? 0;
    if (have < want) { sum += p.ratings.overall; n++; seen[p.position] = have + 1; }
  }
  return n ? sum / n : 0;
}
export function subset(roster: Player[], spec: Partial<Record<Position, number>>): Player[] {
  const seen: Record<string, number> = {};
  return roster.filter(p => { const have = seen[p.position] ?? 0; if (have < (spec[p.position] ?? 0)) { seen[p.position] = have + 1; return true; } return false; });
}

export function generateLeague(season: number, opts: { top?: number; bottom?: number } = {}): League {
  const top = opts.top ?? TOP_MEAN, bottom = opts.bottom ?? BOTTOM_MEAN;
  const lg: League = {
    programs: [], mean: new Map(), power: new Set(), conferences: [], players: [], byId: new Map(), roster: new Map(), meta: new Map(),
    retired: [], statRows: [], prunedIds: new Set(), summaries: [], keptDeparted: [], gameLines: [], fullBoxes: [], currentGames: [], history: [],
    userTeamId: '', season,
  };
  // program strength: rank 0 = best. Slightly convex so there are few elite programs.
  const q: number[] = [];
  for (let i = 0; i < TEAM_COUNT; i++) {
    q.push(Math.pow(1 - i / (TEAM_COUNT - 1), 1.3));
    const id = uuidLike();
    lg.mean.set(id, bottom + (top - bottom) * q[i]);
    lg.programs.push({
      id, school: `Program ${String(i + 1).padStart(3, '0')} State University`, nickname: `Mascots${i}`, abbreviation: `P${String(i + 1).padStart(3, '0')}`,
      primaryColor: '#1a3c6e', secondaryColor: '#f2c14e', conferenceId: '', state: STATES[i % STATES.length],
      prestige: Math.round(30 + 65 * q[i]), facilities: Math.round(30 + 60 * q[i]), academics: 50, fanbase: Math.round(25 + 70 * q[i]), nilBudget: Math.round(800 + 19000 * q[i]),
      depthChart: {}, baseFormation: '4-3',
      coaches: Array.from({ length: 10 }, (_, c) => ({ id: uuidLike(), firstName: 'Coach', lastName: `Number${c}`, role: ['HC', 'OC', 'DC', 'QB', 'RB', 'WR', 'OL', 'DL', 'LB', 'DB'][c], rating: 50 + Math.floor(Math.random() * 40), age: 35 + Math.floor(Math.random() * 30) })),
      rivals: [], record: { wins: 0, losses: 0, ties: 0, pointsFor: 0, pointsAgainst: 0 },
    });
  }
  // conferences: 4 power leagues of 17, 5 others of 14. Membership follows strength with noise.
  const scored = lg.programs.map((t, i) => ({ t, s: q[i] + gaussian(0, 0.12) })).sort((a, b) => b.s - a.s);
  const powerTeams = shuffle(scored.slice(0, 68).map(x => x.t));
  const otherTeams = shuffle(scored.slice(68).map(x => x.t));
  for (let c = 0; c < 4; c++) lg.conferences.push(powerTeams.slice(c * 17, c * 17 + 17).map(t => t.id));
  for (let c = 0; c < 5; c++) lg.conferences.push(otherTeams.slice(c * 14, c * 14 + 14).map(t => t.id));
  lg.conferences.forEach((ids, c) => ids.forEach(id => { lg.programs.find(t => t.id === id)!.conferenceId = `conf-${c}`; if (c < 4) lg.power.add(id); }));
  for (const t of lg.programs) {
    for (const [pos, count] of ROSTER_SPEC) for (let i = 0; i < count; i++) {
      const p = newPlayer(lg, t.id, pos, pickClass(), season);
      lg.players.push(p); lg.byId.set(p.id, p);
    }
  }
  rebuildRosters(lg);
  lg.userTeamId = lg.programs[40].id;
  return lg;
}

// ── schedule + week sim ─────────────────────────────────────────────────────
export function weekPairings(lg: League, week: number): [string, string][] {
  const pairs: [string, string][] = [];
  const pairUp = (ids: string[]) => { const s = shuffle(ids); const left: string[] = []; for (let i = 0; i + 1 < s.length; i += 2) pairs.push(Math.random() < 0.5 ? [s[i], s[i + 1]] : [s[i + 1], s[i]]); if (s.length % 2) left.push(s[s.length - 1]); return left; };
  if (week <= 4) pairUp(lg.programs.map(t => t.id));   // non-conference: anyone
  else { const left: string[] = []; for (const c of lg.conferences) left.push(...pairUp(c)); pairUp(left); }
  return pairs;
}
export interface GameRec { season: number; week: number; gap: number; home: number; away: number; powerGap?: number }
export interface WeekTiming { simMs: number; mergeMs: number; games: number }
const now = () => performance.now();

/** offset: what-if only. Adds a flat number to every rating the sim sees (the league's own ratings are untouched). */
function shifted(roster: Player[], offset: number): Player[] {
  return roster.map(p => { const r = { ...p.ratings } as unknown as Record<string, number>; for (const k in r) r[k] = Math.max(25, Math.min(99, r[k] + offset)); return { ...p, ratings: r as unknown as PlayerRatings }; });
}
export function simWeek(lg: League, week: number, recs: GameRec[], rosterSpec?: Partial<Record<Position, number>>, offset = 0): { games: GameResult[]; timing: WeekTiming } {
  const pairs = weekPairings(lg, week);
  const games: GameResult[] = [];
  let simMs = 0, mergeMs = 0;
  const teamById = new Map(lg.programs.map(t => [t.id, t]));
  for (let i = 0; i < pairs.length; i++) {
    const [h, a] = pairs[i];
    const hr = lg.roster.get(h)!, ar = lg.roster.get(a)!;
    let hIn = rosterSpec ? subset(hr, rosterSpec) : hr, aIn = rosterSpec ? subset(ar, rosterSpec) : ar;
    if (offset) { hIn = shifted(hIn, offset); aIn = shifted(aIn, offset); }
    const stub: GameResult = { id: uuidLike(), week, season: lg.season, homeTeamId: h, awayTeamId: a, homeScore: 0, awayScore: 0, played: false, playerStats: {} };
    const t0 = now();
    const res = simulateGame(stub, hIn, aIn, 0, 0, 0, false, false, undefined, teamById.get(h)!.depthChart, teamById.get(a)!.depthChart);
    const t1 = now();
    for (const pid in res.playerStats) {
      const p = lg.byId.get(pid); if (!p) continue;
      const s = res.playerStats[pid] as Record<string, number>; const dst = p.stats as unknown as Record<string, number>;
      for (const k in s) dst[k] = (dst[k] ?? 0) + s[k];
    }
    const ht = teamById.get(h)!, at = teamById.get(a)!;
    ht.record.pointsFor += res.homeScore; ht.record.pointsAgainst += res.awayScore; at.record.pointsFor += res.awayScore; at.record.pointsAgainst += res.homeScore;
    if (res.homeScore > res.awayScore) { ht.record.wins++; at.record.losses++; } else if (res.homeScore < res.awayScore) { at.record.wins++; ht.record.losses++; } else { ht.record.ties++; at.record.ties++; }
    mergeMs += now() - t1; simMs += t1 - t0;
    recs.push({ season: lg.season, week, gap: starterOvr(hr) - starterOvr(ar), home: res.homeScore, away: res.awayScore });
    games.push(res);
  }
  return { games, timing: { simMs, mergeMs, games: pairs.length } };
}

// ── slim rows (spec 6.1 / 6.2) ──────────────────────────────────────────────
export function slimPlayer(p: Player, m: Meta) {
  return {
    id: p.id, firstName: p.firstName, lastName: p.lastName, position: p.position, subPosition: p.subPosition, age: p.age,
    ratings: p.ratings, potential: p.potential, teamId: p.teamId, classYear: CLASS_YEARS[Math.min(3, m.classIdx)],
    redshirted: false, seasonsPlayed: m.classIdx + 1, homeState: m.homeState, stars: m.stars, injury: p.injury, mood: p.mood,
    personality: p.personality, discipline: p.discipline, nil: 0, jerseyNumber: 0, height: p.height, weight: p.weight,
    ...(m.awards.length ? { awards: m.awards } : {}),
  };
}
export function sparseStats(s: PlayerStats): Partial<PlayerStats> {
  const out: Record<string, number> = {};
  for (const k in s) { const v = (s as unknown as Record<string, number>)[k]; if (v) out[k] = v; }
  return out as Partial<PlayerStats>;
}
export function currentStatRows(lg: League): StatRow[] {
  const rows: StatRow[] = [];
  for (const p of lg.players) if (p.stats.gamesPlayed > 0) rows.push({ playerId: p.id, season: lg.season, teamId: p.teamId!, ...sparseStats(p.stats) });
  return rows;
}
export function gameLine(lg: League, g: GameResult) {
  const tot = (teamId: string) => {
    let pass = 0, rush = 0, to = 0; const perf: { id: string; y: number }[] = [];
    for (const pid in g.playerStats) {
      const p = lg.byId.get(pid); if (!p || p.teamId !== teamId) continue; const s = g.playerStats[pid];
      pass += s.passYards ?? 0; rush += s.rushYards ?? 0; to += (s.interceptions ?? 0);
      const y = (s.passYards ?? 0) / 2.5 + (s.rushYards ?? 0) + (s.receivingYards ?? 0) + (s.tackles ?? 0) * 8;
      if (y > 0) perf.push({ id: pid, y: Math.round(y) });
    }
    perf.sort((a, b) => b.y - a.y);
    return { pass, rush, to, top: perf.slice(0, 3).map(x => x.id) };
  };
  return { id: g.id, season: g.season, week: g.week, home: g.homeTeamId, away: g.awayTeamId, hs: g.homeScore, as: g.awayScore, h: tot(g.homeTeamId), a: tot(g.awayTeamId) };
}

// ── offseason: BS Football bookkeeping + college turnover ───────────────────
const ALL_KEYS = ['speed', 'strength', 'agility', 'awareness', 'stamina', 'throwing', 'catching', 'carrying', 'blocking', 'tackling', 'coverage', 'passRush', 'kicking'] as const;
export interface TurnoverStats { graduated: number; earlyDeclare: number; quit: number; transferred: number; arrived: number; drafted: number; decorated: number }

export function endSeason(lg: League): TurnoverStats {
  const season = lg.season;
  // slim: one stat row per player who played
  lg.statRows.push(...currentStatRows(lg));
  // awards: 15 national + first-team all-conference (24 per league) to the best players
  const give = (p: Player, award: string) => { lg.meta.get(p.id)!.awards.push({ award, season }); (p.awards ??= []).push({ award, season }); };
  const byOvr = [...lg.players].sort((a, b) => b.ratings.overall - a.ratings.overall);
  byOvr.slice(0, 15).forEach((p, i) => give(p, `National Award ${i + 1}`));
  for (const conf of lg.conferences) {
    const set = new Set(conf);
    byOvr.filter(p => set.has(p.teamId!)).slice(0, 24).forEach(p => give(p, 'All-Conference First Team'));
  }
  // full model: what BS Football's rollover does to every player (store.ts ~9740)
  for (const p of lg.players) {
    if (p.stats.gamesPlayed > 0) (p.seasonLog ??= []).push({ season, teamId: p.teamId!, stats: { ...p.stats } });
    const c = p.careerStats as unknown as Record<string, number>; const s = p.stats as unknown as Record<string, number>;
    for (const k in s) c[k] = (c[k] ?? 0) + s[k];
    p.ratingHistory.push({ season, overall: p.ratings.overall });
    p.previousSeasonStats = { ...p.stats };
    p.stats = emptyStats();
  }
  // departures
  const t: TurnoverStats = { graduated: 0, earlyDeclare: 0, quit: 0, transferred: 0, arrived: 0, drafted: 0, decorated: 0 };
  const juniors = lg.players.filter(p => lg.meta.get(p.id)!.classIdx === 2).sort((a, b) => b.ratings.overall - a.ratings.overall);
  const early = new Set(juniors.slice(0, Math.round(juniors.length * 0.05)).map(p => p.id));
  const leaving: Player[] = []; const staying: Player[] = [];
  for (const p of lg.players) {
    const m = lg.meta.get(p.id)!;
    if (m.classIdx >= 3) { t.graduated++; leaving.push(p); }
    else if (early.has(p.id)) { t.earlyDeclare++; leaving.push(p); }
    else if (Math.random() < 0.04) { t.quit++; leaving.push(p); }
    else staying.push(p);
  }
  // the draft takes the best of those leaving: 224 picks + 40% priority free agents (spec 9.1)
  const pros = new Set([...leaving].filter(p => lg.meta.get(p.id)!.classIdx >= 2).sort((a, b) => b.ratings.overall - a.ratings.overall).slice(0, 314).map(p => p.id));
  for (const p of leaving) {
    const m = lg.meta.get(p.id)!;
    const programId = p.teamId!;
    p.retired = true; p.teamId = null;         // BS Football keeps the record in players[] (store.ts 9770)
    lg.retired.push(p); lg.byId.delete(p.id);
    if (pros.has(p.id) || m.awards.length) {
      if (pros.has(p.id)) { m.drafted = true; t.drafted++; } else t.decorated++;
      lg.keptDeparted.push({ ...slimPlayer(p, m), teamId: null, lastProgramId: programId, drafted: !!m.drafted });
    } else {
      lg.prunedIds.add(p.id);
      lg.summaries.push({ id: p.id, name: `${p.firstName} ${p.lastName}`, position: p.position, programId, from: m.firstSeason, to: season, gp: p.careerStats.gamesPlayed, ovr: p.ratings.overall });
    }
  }
  // portal: 10% of those staying change programs (swap with a player at the same position, so depth stays 85)
  const byPos: Record<string, Player[]> = {};
  for (const p of staying) if (Math.random() < 0.10) (byPos[p.position] ??= []).push(p);
  for (const pos in byPos) { const s = shuffle(byPos[pos]); for (let i = 0; i + 1 < s.length; i += 2) { const x = s[i].teamId; s[i].teamId = s[i + 1].teamId; s[i + 1].teamId = x; t.transferred += 2; } }
  // development on a college-like curve, then a new freshman class fills each program back to 85
  for (const p of staying) {
    const m = lg.meta.get(p.id)!; m.classIdx++; p.age++;
    const d = Math.round(gaussian(3.3, 2.5));
    const w = POSITION_WEIGHTS[p.position] as Record<string, number>;
    const r = p.ratings as unknown as Record<string, number>;
    for (const k of ALL_KEYS) if ((w[k] ?? 0) > 0 || k === 'stamina') r[k] = Math.max(25, Math.min(99, r[k] + d));
    p.ratings.overall = recalculateOvr(p.ratings as PlayerRatings, p.position);
  }
  lg.players = staying;
  lg.season = season + 1;
  const counts = new Map<string, Record<string, number>>(lg.programs.map(pr => [pr.id, {}]));
  for (const p of staying) { const c = counts.get(p.teamId!)!; c[p.position] = (c[p.position] ?? 0) + 1; }
  for (const pr of lg.programs) for (const [pos, want] of ROSTER_SPEC) {
    for (let i = counts.get(pr.id)![pos] ?? 0; i < want; i++) { const p = newPlayer(lg, pr.id, pos, 0, lg.season); lg.players.push(p); lg.byId.set(p.id, p); t.arrived++; }
  }
  lg.history.push({ season, standings: lg.programs.map(pr => ({ id: pr.id, ...pr.record })), awards: byOvr.slice(0, 15).map(p => p.id) });
  for (const pr of lg.programs) pr.record = { wins: 0, losses: 0, ties: 0, pointsFor: 0, pointsAgainst: 0 };
  rebuildRosters(lg);
  return t;
}

// ── synthetic recruiting tables, for in-season size only ────────────────────
export function recruitTables(lg: League) {
  const recruits: { id: string; [key: string]: unknown }[] = [];
  for (let i = 0; i < 3200; i++) {
    const pos = ROSTER_SPEC[Math.floor(Math.random() * ROSTER_SPEC.length)][0];
    const p = generatePlayer(pos, 50 + gaussian(0, 8), { age: 17, experience: 0, teamId: null });
    p.id = uuidLike();
    const m: Meta = { classIdx: 0, stars: 3, homeState: 'TX', firstSeason: lg.season + 1, awards: [] };
    const player: Record<string, unknown> = { ...slimPlayer(p, m) };
    delete player.teamId; delete player.classYear;
    recruits.push({
      id: p.id, player, stars: 3, nationalRank: i + 1,
      priorities: { playingTime: 0.31, proximity: 0.12, prestige: 0.22, nil: 0.18, coachStability: 0.07, proPipeline: 0.1 },
      considering: shuffle(lg.programs).slice(0, 12).map(pr => ({ programId: pr.id, interest: Math.round(Math.random() * 100) })),
      committedTo: null, signed: false,
    });
  }
  const boards = lg.programs.map(pr => ({ programId: pr.id, entries: shuffle(recruits).slice(0, 35).map(r => ({ recruitId: r.id, points: Math.floor(Math.random() * 40), offered: Math.random() < 0.4, scoutTier: Math.floor(Math.random() * 4) })) }));
  return { recruits, boards };
}

// ── scoring analysis ────────────────────────────────────────────────────────
export function scoring(recs: GameRec[]) {
  const n = recs.length;
  let pts = 0, shut = 0, sixty = 0, ties = 0, homeW = 0, homeMargin = 0, gamesShut = 0, gamesSixty = 0, absMargin = 0;
  const hist: Record<string, number> = {};
  for (const r of recs) {
    pts += r.home + r.away; if (r.home === 0) shut++; if (r.away === 0) shut++; if (r.home >= 60) sixty++; if (r.away >= 60) sixty++;
    if (r.home === 0 || r.away === 0) gamesShut++; if (r.home >= 60 || r.away >= 60) gamesSixty++;
    if (r.home === r.away) ties++; if (r.home > r.away) homeW++; homeMargin += r.home - r.away; absMargin += Math.abs(r.home - r.away);
    for (const s of [r.home, r.away]) { const b = s >= 70 ? '70+' : `${Math.floor(s / 10) * 10}-${Math.floor(s / 10) * 10 + 9}`; hist[b] = (hist[b] ?? 0) + 1; }
  }
  // regression: home margin on rating gap
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const r of recs) { const y = r.home - r.away; sx += r.gap; sy += y; sxx += r.gap * r.gap; sxy += r.gap * y; }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx); const intercept = (sy - slope * sx) / n;
  const edges = [0, 1, 2, 4, 6, 8, 11, 15, 99];
  const bins = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const g = recs.filter(r => Math.abs(r.gap) >= edges[i] && Math.abs(r.gap) < edges[i + 1]);
    if (!g.length) continue;
    let favW = 0, dogW = 0, tie = 0, m = 0, m2 = 0, favPts = 0, dogPts = 0, gapSum = 0, within7 = 0;
    for (const r of g) {
      const fm = r.gap >= 0 ? r.home - r.away : r.away - r.home;
      if (fm > 0) favW++; else if (fm < 0) dogW++; else tie++;
      m += fm; m2 += fm * fm; favPts += r.gap >= 0 ? r.home : r.away; dogPts += r.gap >= 0 ? r.away : r.home; gapSum += Math.abs(r.gap); if (Math.abs(fm) <= 7) within7++;
    }
    const k = g.length; const mean = m / k;
    bins.push({ gap: edges[i + 1] === 99 ? `${edges[i]}+` : `${edges[i]}-${edges[i + 1]}`, games: k, meanGap: gapSum / k, favWinPct: favW / k, upsetPct: dogW / k, tiePct: tie / k, avgMargin: mean, sdMargin: Math.sqrt(m2 / k - mean * mean), favPts: favPts / k, dogPts: dogPts / k, oneScorePct: within7 / k });
  }
  return {
    games: n, ppgPerTeam: pts / (2 * n), avgAbsMargin: absMargin / n, tiePct: ties / n, homeWinPct: homeW / n, homeMargin: homeMargin / n,
    shutoutTeamGamePct: shut / (2 * n), sixtyTeamGamePct: sixty / (2 * n), gamesWithShutoutPct: gamesShut / n, gamesWithSixtyPct: gamesSixty / n,
    marginPerOvrPoint: slope, homeEdgeAtEvenRating: intercept, scoreHistogramTeamGames: hist, bins,
  };
}

/** Mirror matchups between teams built at one talent level, to see whether absolute rating level moves scoring. */
export function levelTest(mean: number, games: number) {
  const lg = generateLeague(2027, { top: mean, bottom: mean });
  const teams = lg.programs.slice(0, 16);
  const recs: GameRec[] = []; let ovr = 0;
  for (const t of teams) ovr += starterOvr(lg.roster.get(t.id)!);
  for (let i = 0; i < games; i++) {
    const [h, a] = shuffle(teams);
    const res = simulateGame({ id: 'x', week: 1, season: 2027, homeTeamId: h.id, awayTeamId: a.id, homeScore: 0, awayScore: 0, played: false, playerStats: {} }, lg.roster.get(h.id)!, lg.roster.get(a.id)!, 0, 0, 0, false, false, undefined, h.depthChart, a.depthChart);
    recs.push({ season: 2027, week: 1, gap: 0, home: res.homeScore, away: res.awayScore });
  }
  const s = scoring(recs);
  return { generatorMean: mean, starterOvr: ovr / teams.length, games, ppgPerTeam: s.ppgPerTeam, shutoutTeamGamePct: s.shutoutTeamGamePct, sixtyTeamGamePct: s.sixtyTeamGamePct };
}

/** BS Football's own generated league (53-man rosters, tier mean 55-75) through the same harness, as the reference point. */
export function nflBaseline(games: number) {
  const teams = Array.from({ length: 32 }, (_, i) => { const id = `nfl${i}`; const r = generateRoster(id, 55 + Math.random() * 20); r.forEach(p => { p.id = uuidLike(); }); return { id, r }; });
  const recs: GameRec[] = []; let ovr = 0;
  const so = (r: Player[]) => starterOvr([...r].sort((a, b) => POS_ORDER.indexOf(a.position) - POS_ORDER.indexOf(b.position) || b.ratings.overall - a.ratings.overall));
  for (const t of teams) ovr += so(t.r);
  const t0 = now();
  for (let i = 0; i < games; i++) {
    const [h, a] = shuffle(teams);
    const res = simulateGame({ id: 'x', week: 1, season: 2027, homeTeamId: h.id, awayTeamId: a.id, homeScore: 0, awayScore: 0, played: false, playerStats: {} }, h.r, a.r);
    recs.push({ season: 2027, week: 1, gap: so(h.r) - so(a.r), home: res.homeScore, away: res.awayScore });
  }
  const ms = (now() - t0) / games;
  return { starterOvr: ovr / 32, msPerGame: ms, ...scoring(recs) };
}

export function topVsBottom(lg: League, reps: number, spec?: Partial<Record<Position, number>>) {
  const byStrength = [...lg.programs].sort((a, b) => starterOvr(lg.roster.get(b.id)!) - starterOvr(lg.roster.get(a.id)!));
  const top = byStrength.slice(0, 5), bottom = byStrength.slice(-20), mid = byStrength.slice(59, 79);
  const run = (as: Program[], bs: Program[]) => {
    let m = 0, w = 0, l = 0, n = 0, gap = 0;
    for (let r = 0; r < reps; r++) for (const a of as) for (const b of bs) {
      const home = Math.random() < 0.5; const h = home ? a : b, v = home ? b : a;
      const hr = lg.roster.get(h.id)!, vr = lg.roster.get(v.id)!;
      const res = simulateGame({ id: 'x', week: 1, season: 2027, homeTeamId: h.id, awayTeamId: v.id, homeScore: 0, awayScore: 0, played: false, playerStats: {} }, spec ? subset(hr, spec) : hr, spec ? subset(vr, spec) : vr, 0, 0, 0, false, false, undefined, h.depthChart, v.depthChart);
      const d = home ? res.homeScore - res.awayScore : res.awayScore - res.homeScore;
      m += d; if (d > 0) w++; else if (d < 0) l++; n++; gap += starterOvr(lg.roster.get(a.id)!) - starterOvr(lg.roster.get(b.id)!);
    }
    return { games: n, avgGap: gap / n, avgMargin: m / n, winPct: w / n, lossPct: l / n };
  };
  return { top5VsBottom20: run(top, bottom), top5VsMid20: run(top, mid) };
}

export { emptyStats };
