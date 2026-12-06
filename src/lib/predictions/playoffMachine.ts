/**
 * Playoff machine: re-simulates the rest of the NFL season in the browser with
 * some games' winners fixed by the user.
 *
 * Pure (no node imports) so the /predictions/playoff-machine client component
 * can run it. It mirrors the season model in nflOdds.ts — same standings
 * maths, same simplified tiebreakers, same playoff format — and starts from
 * the per-game win probabilities that model computed at build time. The one
 * difference: playoff games use each team's current rating (`rating`) rather
 * than its end-of-season, injuries-healed rating, so with no picks the odds
 * here land within a few points of /predictions rather than exactly on them.
 */

export interface MachineTeam {
  abbrev: string;
  city: string;
  name: string;
  conference: 'AFC' | 'NFC' | string;
  division: string;
  /** Points better than an average team (nflOdds `rating`). */
  rating: number;
}

export interface MachineGame {
  week: number;
  date: string;
  home: string;
  away: string;
  neutral: boolean;
  done: boolean;
  homePts: number;
  awayPts: number;
  /** Model's chance the home team wins; null once played. */
  homeWinProb: number | null;
}

/** Abbrev of the picked winner (or TIE), keyed by gameKey(). */
export type Picks = Record<string, string>;
/** Pick value for a game the user calls a tie. */
export const TIE = 'TIE';

export interface MachineTeamResult {
  abbrev: string;
  playoffs: number;
  division: number;
  topSeed: number;
  conference: number;
  champion: number;
  projectedWins: number;
  /** Share of sims finishing as seed 1..7 (index 0 = #1 seed). */
  seeds: number[];
}

export interface MachineResult {
  sims: number;
  teams: MachineTeamResult[];
}

const HOME_FIELD = 2.0;
const LOGISTIC_SCALE = 5.5;

/** A team plays once a week, so week + the two teams identifies a game. */
export function gameKey(g: Pick<MachineGame, 'week' | 'home' | 'away'>): string {
  return `${g.week}:${g.away}@${g.home}`;
}

// ─── Share links: ?p=13BUF.13DET.14KC (week + picked winner) ────────────
export function encodePicks(games: MachineGame[], picks: Picks): string {
  return games
    .filter((g) => !g.done && picks[gameKey(g)] && picks[gameKey(g)] !== TIE)
    .map((g) => `${g.week}${picks[gameKey(g)]}`)
    .join('.');
}

/** Ties ride in their own param: ?t=13BUF (week + either team). */
export function encodeTies(games: MachineGame[], picks: Picks): string {
  return games
    .filter((g) => !g.done && picks[gameKey(g)] === TIE)
    .map((g) => `${g.week}${g.home}`)
    .join('.');
}

export function decodePicks(games: MachineGame[], encoded: string | null | undefined): Picks {
  const picks: Picks = {};
  if (!encoded) return picks;
  for (const token of encoded.split('.')) {
    const m = /^(\d{1,2})([A-Z]{2,3})$/.exec(token.trim().toUpperCase());
    if (!m) continue;
    const week = Number(m[1]);
    const winner = m[2];
    const g = games.find((x) => !x.done && x.week === week && (x.home === winner || x.away === winner));
    if (g) picks[gameKey(g)] = winner;
  }
  return picks;
}

/** The model's favorite for every unplayed game (the machine's default picks). */
export function favoritePicks(games: MachineGame[]): Picks {
  const picks: Picks = {};
  for (const g of games) {
    if (!g.done) picks[gameKey(g)] = (g.homeWinProb ?? 0.5) >= 0.5 ? g.home : g.away;
  }
  return picks;
}

/**
 * Share links store only what differs from the favorites default:
 * ?p=13BUF.14KC (week + winner, picks against the favorite) and
 * ?u=13BUF (week + either team, games left unpicked). Starting from no picks,
 * the link is ?u=all plus every pick (?p=12GB.13KC).
 * Older links (?p= with plain picks) still decode: picks of the favorite are no-ops.
 */
export function encodeScenario(games: MachineGame[], picks: Picks, base: 'favorites' | 'none' = 'favorites'): { p: string; u: string; t: string } {
  const t = encodeTies(games, picks);
  // Starting from no picks: ?u=all plus every pick made.
  if (base === 'none') return { p: encodePicks(games, picks), u: 'all', t };
  const fav = favoritePicks(games);
  const p: string[] = [];
  const u: string[] = [];
  for (const g of games) {
    if (g.done) continue;
    const k = gameKey(g);
    if (!picks[k]) u.push(`${g.week}${g.home}`);
    else if (picks[k] !== fav[k] && picks[k] !== TIE) p.push(`${g.week}${picks[k]}`);
  }
  const open = games.filter((g) => !g.done).length;
  return { p: p.join('.'), u: u.length && u.length === open ? 'all' : u.join('.'), t };
}

export function decodeScenario(
  games: MachineGame[],
  p: string | null | undefined,
  u: string | null | undefined,
  t?: string | null,
): Picks {
  const ties: Picks = {};
  for (const k of Object.keys(decodePicks(games, t))) ties[k] = TIE;
  if (u === 'all') return { ...decodePicks(games, p), ...ties };
  const picks: Picks = { ...favoritePicks(games), ...decodePicks(games, p) };
  for (const k of Object.keys(decodePicks(games, u))) delete picks[k];
  return { ...picks, ...ties };
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Simulate the rest of the season `sims` times with `picks` locked in.
 * Uses a fixed seed so two runs differ only because of the picks (the same
 * random draws decide every unpicked game), which keeps "change vs. no picks"
 * from jittering.
 */
export function runPlayoffMachine(
  teamsIn: MachineTeam[],
  games: MachineGame[],
  picks: Picks,
  sims = 2000,
  seed = 20260,
): MachineResult {
  const teams = [...teamsIn].sort((a, b) => a.abbrev.localeCompare(b.abbrev));
  const T = teams.length;
  const idx = new Map(teams.map((t, i) => [t.abbrev, i]));
  const conf = teams.map((t) => t.conference);
  const div = teams.map((t) => t.division);
  const rating = teams.map((t) => t.rating);

  const base = teams.map(() => ({ w: 0, l: 0, t: 0, dw: 0, dl: 0, cw: 0, cl: 0 }));
  const baseH2H: number[][] = teams.map(() => teams.map(() => 0));
  // p = home win prob, or 1 / 0 for a locked pick. A picked tie only adds to
  // both teams' tie column (as in the played-games branch above).
  const remaining: Array<{ h: number; a: number; p: number; tie: boolean; sameDiv: boolean; sameConf: boolean }> = [];
  for (const g of games) {
    const h = idx.get(g.home);
    const a = idx.get(g.away);
    if (h === undefined || a === undefined) continue;
    const sameDiv = div[h] === div[a];
    const sameConf = conf[h] === conf[a];
    if (g.done) {
      if (g.homePts === g.awayPts) { base[h].t++; base[a].t++; continue; }
      const [win, lose] = g.homePts > g.awayPts ? [h, a] : [a, h];
      base[win].w++; base[lose].l++;
      baseH2H[win][lose]++;
      if (sameDiv) { base[win].dw++; base[lose].dl++; }
      if (sameConf) { base[win].cw++; base[lose].cl++; }
      continue;
    }
    const pick = picks[gameKey(g)];
    const p = pick === g.home ? 1 : pick === g.away ? 0 : g.homeWinProb ?? 0.5;
    remaining.push({ h, a, p, tie: pick === TIE, sameDiv, sameConf });
  }

  const wpCache = new Map<number, number>();
  const playoffHomeWP = (home: number, away: number, neutral: boolean) => {
    const key = (home * T + away) * 2 + (neutral ? 1 : 0);
    let p = wpCache.get(key);
    if (p === undefined) {
      const margin = rating[home] - rating[away] + (neutral ? 0 : HOME_FIELD);
      p = 1 / (1 + Math.exp(-margin / LOGISTIC_SCALE));
      wpCache.set(key, p);
    }
    return p;
  };

  const rand = mulberry32(seed);
  const tally = teams.map(() => ({ wins: 0, playoffs: 0, division: 0, seed1: 0, conference: 0, champion: 0, seeds: [0, 0, 0, 0, 0, 0, 0] }));
  const w = new Float64Array(T), l = new Float64Array(T), tt = new Float64Array(T);
  const dw = new Float64Array(T), dl = new Float64Array(T), cw = new Float64Array(T), cl = new Float64Array(T);
  const coin = new Float64Array(T);
  const pct = (wi: number, lo: number, ti = 0) => (wi + lo + ti === 0 ? 0 : (wi + 0.5 * ti) / (wi + lo + ti));
  const confMembers = ['AFC', 'NFC'].map((c) => teams.map((_, i) => i).filter((i) => conf[i] === c));

  for (let s = 0; s < sims; s++) {
    for (let i = 0; i < T; i++) {
      const b = base[i];
      w[i] = b.w; l[i] = b.l; tt[i] = b.t; dw[i] = b.dw; dl[i] = b.dl; cw[i] = b.cw; cl[i] = b.cl;
      coin[i] = rand();
    }
    const h2h = baseH2H.map((r) => [...r]);
    for (const g of remaining) {
      // Always draw, so a pick in one game doesn't shift the draws for the rest.
      const r = rand();
      if (g.tie) { tt[g.h]++; tt[g.a]++; continue; }
      const homeWins = r < g.p;
      const win = homeWins ? g.h : g.a;
      const lose = homeWins ? g.a : g.h;
      w[win]++; l[lose]++; h2h[win][lose]++;
      if (g.sameDiv) { dw[win]++; dl[lose]++; }
      if (g.sameConf) { cw[win]++; cl[lose]++; }
    }

    const better = (a: number, b: number) => {
      const d = pct(w[b], l[b], tt[b]) - pct(w[a], l[a], tt[a]);
      if (d !== 0) return d;
      const hh = h2h[b][a] - h2h[a][b];
      if (hh !== 0) return hh;
      if (div[a] === div[b]) {
        const dd = pct(dw[b], dl[b]) - pct(dw[a], dl[a]);
        if (dd !== 0) return dd;
      }
      const cc = pct(cw[b], cl[b]) - pct(cw[a], cl[a]);
      if (cc !== 0) return cc;
      return coin[b] - coin[a];
    };

    const seedsByConf: number[][] = [];
    for (const members of confMembers) {
      if (members.length < 7) continue;
      const divs = [...new Set(members.map((i) => div[i]))];
      const winners = divs.map((d) => members.filter((i) => div[i] === d).sort(better)[0]).sort(better);
      const wild = members.filter((i) => !winners.includes(i)).sort(better).slice(0, 3);
      const seeds = [...winners, ...wild];
      seeds.forEach((i, k) => { tally[i].playoffs++; tally[i].seeds[k]++; });
      winners.forEach((i) => { tally[i].division++; });
      tally[seeds[0]].seed1++;
      seedsByConf.push(seeds);
    }

    if (seedsByConf.length === 2) {
      const playGame = (homeSeed: number, awaySeed: number, seeds: number[]) =>
        (rand() < playoffHomeWP(seeds[homeSeed], seeds[awaySeed], false) ? homeSeed : awaySeed);
      const champs: number[] = [];
      for (const seeds of seedsByConf) {
        let alive = [0, playGame(1, 6, seeds), playGame(2, 5, seeds), playGame(3, 4, seeds)].sort((a, b) => a - b);
        const d1 = playGame(alive[0], alive[3], seeds);
        const d2 = playGame(alive[1], alive[2], seeds);
        alive = [d1, d2].sort((a, b) => a - b);
        const confWinner = seeds[playGame(alive[0], alive[1], seeds)];
        tally[confWinner].conference++;
        champs.push(confWinner);
      }
      const sb = rand() < playoffHomeWP(champs[0], champs[1], true) ? champs[0] : champs[1];
      tally[sb].champion++;
    }
    for (let i = 0; i < T; i++) tally[i].wins += w[i];
  }

  const r1 = (x: number) => Math.round((x / sims) * 1000) / 10;
  return {
    sims,
    teams: teams.map((t, i) => ({
      abbrev: t.abbrev,
      playoffs: r1(tally[i].playoffs),
      division: r1(tally[i].division),
      topSeed: r1(tally[i].seed1),
      conference: r1(tally[i].conference),
      champion: r1(tally[i].champion),
      projectedWins: Math.round((tally[i].wins / sims) * 10) / 10,
      seeds: tally[i].seeds.map(r1),
    })),
  };
}

/** Current W-L(-T) after played games plus locked picks (unpicked games ignored). */
export function recordWithPicks(abbrev: string, games: MachineGame[], picks: Picks): { w: number; l: number; t: number; picked: number } {
  let w = 0, l = 0, t = 0, picked = 0;
  for (const g of games) {
    if (g.home !== abbrev && g.away !== abbrev) continue;
    if (g.done) {
      const us = g.home === abbrev ? g.homePts : g.awayPts;
      const them = g.home === abbrev ? g.awayPts : g.homePts;
      if (us > them) w++; else if (us < them) l++; else t++;
      continue;
    }
    const pick = picks[gameKey(g)];
    if (!pick) continue;
    picked++;
    if (pick === TIE) t++; else if (pick === abbrev) w++; else l++;
  }
  return { w, l, t, picked };
}

// ─── Deterministic projection (the bracket view) ────────────────────────

/** NFL tiebreak steps the projection applies, in order. */
export type TiebreakStep = 'divisionRank' | 'h2h' | 'division' | 'common' | 'conference' | 'sov' | 'sos' | 'rating';

export const TIEBREAK_LABEL: Record<TiebreakStep, string> = {
  divisionRank: 'division finish',
  h2h: 'head-to-head',
  division: 'division record',
  common: 'record in common games',
  conference: 'conference record',
  sov: 'strength of victory',
  sos: 'strength of schedule',
  rating: 'team strength',
};

/** One tie the projection had to break: `winner` got the spot over `losers`. */
export interface TieNote {
  /** 'division' = order inside a division; 'seed' = conference seeding. */
  kind: 'division' | 'seed';
  winner: string;
  losers: string[];
  step: TiebreakStep;
}

export interface ProjectedTeam {
  abbrev: string;
  w: number;
  l: number;
  t: number;
  /** 1-7 if in the playoffs, else null. */
  seed: number | null;
  /** 1-4 within the division. */
  divRank: number;
  /** Conference rank 1-16 (seeds first, then the rest in tiebreak order). */
  confRank: number;
}

export interface Projection {
  teams: Map<string, ProjectedTeam>;
  /** Abbrevs in seed order (index 0 = #1 seed), per conference. */
  seeds: Record<string, string[]>;
  /** Non-playoff teams in order, per conference ("in the hunt" first). */
  rest: Record<string, string[]>;
  /** Teams in finishing order, per division. */
  divisions: Record<string, string[]>;
  /** Every tie that was broken, in the order the spots were handed out. */
  ties: TieNote[];
}

/**
 * One concrete season: played results, then the user's picks, then every
 * other game to the model's favorite (ESPN-machine style).
 *
 * Ties in the standings follow the NFL procedure through strength of
 * schedule: head-to-head, division record (division ties), common games,
 * conference record, strength of victory, strength of schedule. The steps
 * after that need points scored, which a picked game doesn't have, so the
 * last resort is team rating. Multi-team ties restart from the top each time
 * a step drops a club, and wild-card ties first keep only the best club from
 * each division, as the league does.
 */
export function projectSeason(teamsIn: MachineTeam[], games: MachineGame[], picks: Picks): Projection {
  const teams = [...teamsIn].sort((a, b) => a.abbrev.localeCompare(b.abbrev));
  const T = teams.length;
  const idx = new Map(teams.map((t, i) => [t.abbrev, i]));
  const conf = teams.map((t) => t.conference);
  const div = teams.map((t) => t.division);
  const rec = teams.map(() => ({ w: 0, l: 0, t: 0, dw: 0, dl: 0, dt: 0, cw: 0, cl: 0, ct: 0 }));
  // vs[i][j] = i's wins / losses / ties against j.
  const vw: number[][] = teams.map(() => new Array<number>(T).fill(0));
  const vl: number[][] = teams.map(() => new Array<number>(T).fill(0));
  const vt: number[][] = teams.map(() => new Array<number>(T).fill(0));
  for (const g of games) {
    const h = idx.get(g.home);
    const a = idx.get(g.away);
    if (h === undefined || a === undefined) continue;
    const sameDiv = div[h] === div[a];
    const sameConf = conf[h] === conf[a];
    let tie: boolean;
    let homeWon = false;
    if (g.done) {
      tie = g.homePts === g.awayPts;
      homeWon = g.homePts > g.awayPts;
    } else {
      const pick = picks[gameKey(g)] ?? ((g.homeWinProb ?? 0.5) >= 0.5 ? g.home : g.away);
      tie = pick === TIE;
      homeWon = pick === g.home;
    }
    if (tie) {
      rec[h].t++; rec[a].t++; vt[h][a]++; vt[a][h]++;
      if (sameDiv) { rec[h].dt++; rec[a].dt++; }
      if (sameConf) { rec[h].ct++; rec[a].ct++; }
      continue;
    }
    const [win, lose] = homeWon ? [h, a] : [a, h];
    rec[win].w++; rec[lose].l++; vw[win][lose]++; vl[lose][win]++;
    if (sameDiv) { rec[win].dw++; rec[lose].dl++; }
    if (sameConf) { rec[win].cw++; rec[lose].cl++; }
  }

  const pct = (wi: number, lo: number, ti = 0) => (wi + lo + ti === 0 ? 0 : (wi + 0.5 * ti) / (wi + lo + ti));
  const winPct = teams.map((_, i) => pct(rec[i].w, rec[i].l, rec[i].t));
  const played = (i: number, j: number) => vw[i][j] + vl[i][j] + vt[i][j];
  const EPS = 1e-9;

  /** Combined record of the clubs `i` beat (sov) or played (sos). */
  const strength = (i: number, onlyWins: boolean) => {
    let w = 0, l = 0, t = 0;
    for (let j = 0; j < T; j++) {
      const n = onlyWins ? vw[i][j] : played(i, j);
      if (!n) continue;
      w += n * rec[j].w; l += n * rec[j].l; t += n * rec[j].t;
    }
    return pct(w, l, t);
  };
  const sov = teams.map((_, i) => strength(i, true));
  const sos = teams.map((_, i) => strength(i, false));

  /** A value per club for one step, or null when the step doesn't apply. */
  const metric = (step: TiebreakStep, g: number[], wild: boolean): number[] | null => {
    switch (step) {
      case 'h2h': {
        if (wild && g.length > 2) {
          // Only a sweep counts: one club beat all the others, or lost to them all.
          const beatAll = g.find((i) => g.every((j) => j === i || (vw[i][j] > 0 && vl[i][j] === 0 && vt[i][j] === 0)));
          if (beatAll !== undefined) return g.map((i) => (i === beatAll ? 1 : 0));
          const lostAll = g.find((i) => g.every((j) => j === i || (vl[i][j] > 0 && vw[i][j] === 0 && vt[i][j] === 0)));
          if (lostAll !== undefined) return g.map((i) => (i === lostAll ? 0 : 1));
          return null;
        }
        if (g.some((i) => g.every((j) => j === i || !played(i, j)))) return null;
        return g.map((i) => {
          let w = 0, l = 0, t = 0;
          for (const j of g) if (j !== i) { w += vw[i][j]; l += vl[i][j]; t += vt[i][j]; }
          return pct(w, l, t);
        });
      }
      case 'division':
        return wild ? null : g.map((i) => pct(rec[i].dw, rec[i].dl, rec[i].dt));
      case 'common': {
        const common: number[] = [];
        for (let k = 0; k < T; k++) if (!g.includes(k) && g.every((i) => played(i, k))) common.push(k);
        const totals = g.map((i) => {
          let w = 0, l = 0, t = 0;
          for (const k of common) { w += vw[i][k]; l += vl[i][k]; t += vt[i][k]; }
          return { n: w + l + t, p: pct(w, l, t) };
        });
        // Wild-card ties need at least four common games.
        if (!common.length || (wild && totals.some((x) => x.n < 4))) return null;
        return totals.map((x) => x.p);
      }
      case 'conference':
        return g.map((i) => pct(rec[i].cw, rec[i].cl, rec[i].ct));
      case 'sov':
        return g.map((i) => sov[i]);
      case 'sos':
        return g.map((i) => sos[i]);
      case 'rating':
        return g.map((i) => teams[i].rating);
      default:
        return null;
    }
  };

  const DIV_STEPS: TiebreakStep[] = ['h2h', 'division', 'common', 'conference', 'sov', 'sos', 'rating'];
  const WILD_STEPS: TiebreakStep[] = ['h2h', 'conference', 'common', 'sov', 'sos', 'rating'];
  const divRank = new Map<number, number>();

  /** The club that wins a tie among `group`, and the step that settled it. */
  const breakTie = (group: number[], wild: boolean): { winner: number; step: TiebreakStep } => {
    let g = group;
    let last: TiebreakStep = 'rating';
    while (g.length > 1) {
      if (wild) {
        // Clubs from the same division: only the higher finisher stays in.
        const top = new Map<string, number>();
        for (const i of g) {
          const cur = top.get(div[i]);
          if (cur === undefined || divRank.get(i)! < divRank.get(cur)!) top.set(div[i], i);
        }
        if (top.size < g.length) { g = g.filter((i) => top.get(div[i]) === i); last = 'divisionRank'; continue; }
      }
      let narrowed = false;
      for (const step of wild ? WILD_STEPS : DIV_STEPS) {
        const vals = metric(step, g, wild);
        if (!vals) continue;
        const max = Math.max(...vals);
        const best = g.filter((_, k) => vals[k] > max - EPS);
        if (best.length < g.length) { g = best; last = step; narrowed = true; break; }
      }
      if (!narrowed) break; // identical down to rating: keep abbrev order
    }
    return { winner: g[0], step: last };
  };

  const out: Projection = { teams: new Map(), seeds: {}, rest: {}, divisions: {}, ties: [] };

  /** Hand out spots one at a time: best record, ties broken by the procedure. */
  const order = (cands: number[], wild: boolean, kind: TieNote['kind']): number[] => {
    const pool = [...cands];
    const res: number[] = [];
    while (pool.length) {
      const top = Math.max(...pool.map((i) => winPct[i]));
      const tied = pool.filter((i) => winPct[i] > top - EPS);
      let pick = tied[0];
      if (tied.length > 1) {
        const r = breakTie(tied, wild);
        pick = r.winner;
        out.ties.push({ kind, winner: teams[pick].abbrev, losers: tied.filter((i) => i !== pick).map((i) => teams[i].abbrev), step: r.step });
      }
      res.push(pick);
      pool.splice(pool.indexOf(pick), 1);
    }
    return res;
  };

  for (const d of [...new Set(div)].sort()) {
    const ranked = order(teams.map((_, i) => i).filter((i) => div[i] === d), false, 'division');
    ranked.forEach((i, k) => divRank.set(i, k + 1));
    out.divisions[d] = ranked.map((i) => teams[i].abbrev);
  }
  const confRank = new Map<number, number>();
  const seedOf = new Map<number, number>();
  for (const c of [...new Set(conf)].sort()) {
    const members = teams.map((_, i) => i).filter((i) => conf[i] === c);
    const winners = order(members.filter((i) => divRank.get(i) === 1), true, 'seed');
    const others = order(members.filter((i) => divRank.get(i) !== 1), true, 'seed');
    const seeds = [...winners, ...others.slice(0, 3)];
    const rest = others.slice(3);
    seeds.forEach((i, k) => seedOf.set(i, k + 1));
    [...seeds, ...rest].forEach((i, k) => confRank.set(i, k + 1));
    out.seeds[c] = seeds.map((i) => teams[i].abbrev);
    out.rest[c] = rest.map((i) => teams[i].abbrev);
  }
  teams.forEach((t, i) => {
    out.teams.set(t.abbrev, {
      abbrev: t.abbrev, w: rec[i].w, l: rec[i].l, t: rec[i].t,
      seed: seedOf.get(i) ?? null, divRank: divRank.get(i)!, confRank: confRank.get(i)!,
    });
  });
  return out;
}
