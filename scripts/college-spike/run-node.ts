/* Node runner for the Phase 0 spike. Build + run: node scripts/college-spike/build.mjs */
import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GameResult } from '@/types';
import {
  seedRandom, resetIds, generateLeague, simWeek, endSeason, scoring, levelTest, nflBaseline, topVsBottom, recruitTables,
  slimPlayer, currentStatRows, gameLine, starterOvr, TWO_DEEP, TEAM_COUNT, type GameRec, type League, type TurnoverStats,
} from './core';

const SEED = 20261201;
const SEASONS = 20;
const WEEKS = 12;
const now = () => performance.now();
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const quant = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

/** JSON bytes and gzip bytes of a list of rows, chunked so big tables never build one giant string. */
function size(rows: unknown[]): { rows: number; raw: number; gz: number; stringifyMs: number } {
  let raw = 0, gz = 0, ms = 0; let buf: string[] = []; let len = 0;
  const flush = () => { if (!buf.length) return; const s = buf.join(','); raw += Buffer.byteLength(s) + 1; gz += zlib.gzipSync(s).length; buf = []; len = 0; };
  for (const r of rows) { const t = now(); const s = JSON.stringify(r); ms += now() - t; buf.push(s); len += s.length; if (len > 8_000_000) flush(); }
  flush();
  return { rows: rows.length, raw, gz, stringifyMs: round(ms) };
}
const mb = (b: number) => round(b / 1048576, 2);
function table(parts: Record<string, unknown[]>) {
  const out: Record<string, { rows: number; rawMB: number; gzMB: number }> = {}; let raw = 0, gz = 0, ms = 0;
  for (const k in parts) { const s = size(parts[k]); out[k] = { rows: s.rows, rawMB: mb(s.raw), gzMB: mb(s.gz) }; raw += s.raw; gz += s.gz; ms += s.stringifyMs; }
  return { parts: out, rawMB: mb(raw), gzMB: mb(gz), cloudPayloadMB: mb(Math.ceil(gz / 3) * 4), stringifyMs: round(ms) };
}
/** Same rows with every 36-char uuid swapped for a short per-league id, to see what uuids cost. */
function sizeShortIds(parts: Record<string, unknown[]>) {
  const ids = new Map<string, string>(); let raw = 0, gz = 0;
  const re = /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}/g;
  for (const k in parts) {
    let buf: string[] = []; let len = 0;
    const flush = () => { if (!buf.length) return; const s = buf.join(','); raw += Buffer.byteLength(s); gz += zlib.gzipSync(s).length; buf = []; len = 0; };
    for (const r of parts[k]) { const s = JSON.stringify(r).replace(re, m => { let v = ids.get(m); if (!v) { v = ids.size.toString(36); ids.set(m, v); } return v; }); buf.push(s); len += s.length; if (len > 8_000_000) flush(); }
    flush();
  }
  return { rawMB: mb(raw), gzMB: mb(gz), cloudPayloadMB: mb(Math.ceil(gz / 3) * 4) };
}
function snapshot(lg: League, withFull: boolean) {
  const cur = currentStatRows(lg);
  const slimParts = {
    programs: lg.programs,
    players: lg.players.map(p => slimPlayer(p, lg.meta.get(p.id)!)),
    departedKept: lg.keptDeparted,
    departedSummaries: lg.summaries,
    playerSeasonStats: [...lg.statRows.filter(r => !lg.prunedIds.has(r.playerId)), ...cur],
    gameLines: lg.gameLines,
    fullBoxScores: lg.fullBoxes,
    history: lg.history,
  };
  const slim = table(slimParts);
  const prunedStatRows = size(lg.statRows.filter(r => lg.prunedIds.has(r.playerId)));
  const res: Record<string, unknown> = {
    season: lg.season, slim,
    slimShortIds: sizeShortIds(slimParts),
    slimShortIdsCurrentSeasonBoxesOnly: sizeShortIds({ ...slimParts, fullBoxScores: lg.fullBoxes.filter(g => g.season === lg.season) }),
    slimShortIdsBoxes1SeasonLines3Seasons: sizeShortIds({ ...slimParts, fullBoxScores: lg.fullBoxes.filter(g => g.season === lg.season), gameLines: (lg.gameLines as { season: number }[]).filter(g => g.season > lg.season - 3) }),
    slimKeepingAllStatRows: { rawMB: round(slim.rawMB + mb(prunedStatRows.raw), 2), gzMB: round(slim.gzMB + mb(prunedStatRows.gz), 2), extraRows: prunedStatRows.rows },
  };
  if (withFull) {
    res.full = table({ programs: lg.programs, activePlayers: lg.players, retiredPlayers: lg.retired, currentSeasonGames: lg.currentGames });
    res.fullActiveOnly = table({ programs: lg.programs, activePlayers: lg.players, currentSeasonGames: lg.currentGames });
  }
  return res;
}

// What-if build only (build.mjs --possessions=N rewrites the constant in the bundle, never in src/).
if (process.env.SPIKE_POSSESSIONS) {
  seedRandom(SEED); resetIds();
  const l = generateLeague(2027);
  seedRandom(SEED + 3);
  const r: GameRec[] = [];
  for (let rep = 0; rep < 10; rep++) for (let w = 1; w <= WEEKS; w++) simWeek(l, w, r);
  seedRandom(SEED + 2);
  const res = { possessions: Number(process.env.SPIKE_POSSESSIONS), scoring: scoring(r), topVsBottom: topVsBottom(l, 10) };
  const d = path.resolve(process.argv[2] ?? 'scripts/college-spike/out');
  fs.writeFileSync(path.join(d, `results.possessions-${process.env.SPIKE_POSSESSIONS}.json`), JSON.stringify(res, null, 1));
  console.log('possessions', res.possessions, 'ppg', res.scoring.ppgPerTeam, JSON.stringify(res.topVsBottom));
  process.exit(0);
}

const out: Record<string, unknown> = {
  machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, node: process.version, platform: `${os.platform()} ${os.arch()}` },
  seed: SEED,
};

// ── 1. generation ───────────────────────────────────────────────────────────
const genMs: number[] = [];
let lg!: League;
for (let i = 0; i < 5; i++) { seedRandom(SEED); resetIds(); const t = now(); lg = generateLeague(2027); genMs.push(round(now() - t)); }
const ovrs = lg.programs.map(t => ({ id: t.id, ovr: starterOvr(lg.roster.get(t.id)!) })).sort((a, b) => b.ovr - a.ovr);
const starterSpread = (ids: string[]) => {
  const xs: number[] = [];
  for (const id of ids) { const seen: Record<string, number> = {}; for (const p of lg.roster.get(id)!) { const want = ({ QB: 1, RB: 1, WR: 3, TE: 1, OL: 5, DL: 4, LB: 3, CB: 2, S: 2 } as Record<string, number>)[p.position] ?? 0; if ((seen[p.position] ?? 0) < want) { xs.push(p.ratings.overall); seen[p.position] = (seen[p.position] ?? 0) + 1; } } }
  return { p10: quant(xs, 0.1), median: quant(xs, 0.5), p90: quant(xs, 0.9), min: Math.min(...xs), max: Math.max(...xs) };
};
out.generation = {
  teams: TEAM_COUNT, players: lg.players.length, runsMs: genMs, coldMs: genMs[0], warmMedianMs: quant(genMs.slice(1), 0.5),
  starterOvrByProgram: { best: round(ovrs[0].ovr), top10Mean: round(ovrs.slice(0, 10).reduce((s, x) => s + x.ovr, 0) / 10), median: round(ovrs[69].ovr), bottom10Mean: round(ovrs.slice(-10).reduce((s, x) => s + x.ovr, 0) / 10), worst: round(ovrs[137].ovr) },
  starterOvrTop10Programs: starterSpread(ovrs.slice(0, 10).map(x => x.id)),
  starterOvrBottom10Programs: starterSpread(ovrs.slice(-10).map(x => x.id)),
  allPlayersOvr: (() => { const xs = lg.players.map(p => p.ratings.overall); return { p10: quant(xs, 0.1), median: quant(xs, 0.5), p90: quant(xs, 0.9), max: Math.max(...xs) }; })(),
};
console.log('generation', JSON.stringify(out.generation));

// ── 2 + 3. seasons, week timing, snapshots ──────────────────────────────────
const recs: GameRec[] = [];
const weekRows: { season: number; week: number; simMs: number; mergeMs: number; saveBuildMs: number; totalMs: number; dirtyStatRows: number; dirtyBytes: number }[] = [];
const snapshots: unknown[] = []; const perSeason: unknown[] = []; const turnover: TurnoverStats[] = [];
const blobAutosave: unknown[] = [];
for (let s = 1; s <= SEASONS; s++) {
  lg.currentGames = [];
  const seasonStart = recs.length;
  for (let w = 1; w <= WEEKS; w++) {
    const { games, timing } = simWeek(lg, w, recs);
    // what a per-row autosave would write this week: every stat row that changed, the week's games, the programs (records)
    const t = now();
    const statRows = currentStatRows(lg);
    const lines = games.map(g => gameLine(lg, g));
    const userBoxes: GameResult[] = games.filter(g => g.homeTeamId === lg.userTeamId || g.awayTeamId === lg.userTeamId);
    const payload = [JSON.stringify(statRows), JSON.stringify(lines), JSON.stringify(userBoxes), JSON.stringify(lg.programs)];
    const saveBuildMs = now() - t;
    lg.gameLines.push(...lines); lg.fullBoxes.push(...userBoxes); if (w === WEEKS) lg.fullBoxes.push(...games.filter(g => !userBoxes.includes(g)).slice(0, 23));
    lg.currentGames.push(...games);
    weekRows.push({ season: s, week: w, simMs: round(timing.simMs), mergeMs: round(timing.mergeMs), saveBuildMs: round(saveBuildMs), totalMs: round(timing.simMs + timing.mergeMs + saveBuildMs), dirtyStatRows: statRows.length, dirtyBytes: payload.reduce((a, x) => a + x.length, 0) });
    if (s === 1 && w === 1) out.weekOneWriteBreakdown = { statRows: statRows.length, statRowsKB: round(payload[0].length / 1024), gameLines: lines.length, gameLinesKB: round(payload[1].length / 1024), userFullBoxKB: round(payload[2].length / 1024), programRows: lg.programs.length, programsKB: round(payload[3].length / 1024), oneFullGameResultKB: round(JSON.stringify(games[0]).length / 1024, 1) };
  }
  const sc = scoring(recs.slice(seasonStart));
  const so = lg.programs.map(t => starterOvr(lg.roster.get(t.id)!)).sort((a, b) => b - a);
  perSeason.push({ season: s, ppgPerTeam: round(sc.ppgPerTeam, 2), leagueStarterOvr: round(so.reduce((a, b) => a + b, 0) / so.length), top10: round(so.slice(0, 10).reduce((a, b) => a + b, 0) / 10), bottom10: round(so.slice(-10).reduce((a, b) => a + b, 0) / 10), activePlayers: lg.players.length, retiredKeptByFullModel: lg.retired.length });
  if ([1, 5, 10, 20].includes(s)) {
    const withFull = s <= 10;
    if (withFull) {
      // BS Football's autosave model: stringify the whole league every time
      const t = now(); let chars = 0;
      for (const arr of [lg.players, lg.retired, lg.currentGames, lg.programs] as unknown[][]) for (const r of arr) chars += JSON.stringify(r).length;
      blobAutosave.push({ season: s, stringifyWholeLeagueMs: round(now() - t), chars });
    }
    const snap = snapshot(lg, withFull); snapshots.push({ ...snap, season: s }); console.log('snapshot', s, JSON.stringify(snap).slice(0, 400));
  }
  if (s === 1) { const r = recruitTables(lg); out.inSeasonRecruiting = table({ recruits: r.recruits, boards: r.boards }); }
  turnover.push(endSeason(lg));
  if (s > 10) lg.retired = []; // only needed for the full-model snapshots up to season 10
}
const col = (k: 'simMs' | 'mergeMs' | 'saveBuildMs' | 'totalMs') => weekRows.map(w => w[k]);
out.weekTiming = {
  weeks: weekRows.length, gamesPerWeek: 69,
  simMs: { median: quant(col('simMs'), 0.5), p95: quant(col('simMs'), 0.95), max: Math.max(...col('simMs')) },
  mergeMs: { median: quant(col('mergeMs'), 0.5), p95: quant(col('mergeMs'), 0.95), max: Math.max(...col('mergeMs')) },
  buildDirtyRowsJsonMs: { median: quant(col('saveBuildMs'), 0.5), p95: quant(col('saveBuildMs'), 0.95), max: Math.max(...col('saveBuildMs')) },
  totalMs: { median: quant(col('totalMs'), 0.5), p95: quant(col('totalMs'), 0.95), max: Math.max(...col('totalMs')) },
  firstWeekColdMs: weekRows[0].totalMs, msPerGameMedian: round(quant(col('simMs'), 0.5) / 69, 2),
  season1ByWeek: weekRows.slice(0, 12).map(w => ({ week: w.week, simMs: w.simMs, mergeMs: w.mergeMs, saveBuildMs: w.saveBuildMs, dirtyStatRows: w.dirtyStatRows, dirtyKB: round(w.dirtyBytes / 1024) })),
  dirtyKBWeek12Median: round(quant(weekRows.filter(w => w.week === 12).map(w => w.dirtyBytes), 0.5) / 1024),
};
out.blobAutosave = blobAutosave;
out.snapshots = snapshots; out.perSeason = perSeason;
out.turnoverPerSeasonMean = Object.fromEntries(Object.keys(turnover[0]).map(k => [k, Math.round(turnover.reduce((a, t) => a + (t as unknown as Record<string, number>)[k], 0) / turnover.length)]));
console.log('weekTiming', JSON.stringify(out.weekTiming));

// ── 4. scoring ──────────────────────────────────────────────────────────────
out.scoringSeasons1to10 = scoring(recs.filter(r => r.season <= 2036));
out.scoringSeason1 = scoring(recs.filter(r => r.season === 2027));
out.scoringAll20 = (() => { const s = scoring(recs); return { games: s.games, ppgPerTeam: s.ppgPerTeam, tiePct: s.tiePct, homeWinPct: s.homeWinPct, homeMargin: s.homeMargin, shutoutTeamGamePct: s.shutoutTeamGamePct, sixtyTeamGamePct: s.sixtyTeamGamePct }; })();

// controlled runs, each on its own seed
seedRandom(SEED + 1); resetIds(1);
out.nflBaseline = nflBaseline(3000);
out.levelTest = [45, 55, 65, 75, 85, 92].map((m, i) => { seedRandom(SEED + 10 + i); resetIds(10 + i); return levelTest(m, 1500); });
seedRandom(SEED); resetIds();
const fresh = generateLeague(2027);
seedRandom(SEED + 2);
out.topVsBottomFullRoster = topVsBottom(fresh, 10);
seedRandom(SEED + 2);
out.topVsBottomTwoDeep = topVsBottom(fresh, 10, TWO_DEEP);
// same league, two-deep (49 players) passed to the sim instead of all 85
seedRandom(SEED + 3);
const tdRecs: GameRec[] = []; let tdSim = 0;
for (let rep = 0; rep < 10; rep++) for (let w = 1; w <= WEEKS; w++) { const r = simWeek(fresh, w, tdRecs, TWO_DEEP); tdSim += r.timing.simMs; }
out.twoDeepScoring = { msPerGame: round(tdSim / tdRecs.length, 2), ...scoring(tdRecs) };
seedRandom(SEED + 3);
const fullRecs: GameRec[] = []; let fullSim = 0;
for (let rep = 0; rep < 10; rep++) for (let w = 1; w <= WEEKS; w++) { const r = simWeek(fresh, w, fullRecs); fullSim += r.timing.simMs; }
out.fullRosterScoringSameLeague = { msPerGame: round(fullSim / fullRecs.length, 2), ...scoring(fullRecs) };

// what-if: a flat rating offset fed to the sim, same league and schedule seed
out.offsetWhatIf = [4, 8, 12].map(off => {
  seedRandom(SEED + 3); const r: GameRec[] = [];
  for (let rep = 0; rep < 10; rep++) for (let w = 1; w <= WEEKS; w++) simWeek(fresh, w, r, undefined, off);
  const s = scoring(r);
  return { offset: off, ppgPerTeam: s.ppgPerTeam, marginPerOvrPoint: s.marginPerOvrPoint, avgAbsMargin: s.avgAbsMargin, shutoutTeamGamePct: s.shutoutTeamGamePct, sixtyTeamGamePct: s.sixtyTeamGamePct, bins: s.bins.map(b => ({ gap: b.gap, favWinPct: b.favWinPct, avgMargin: b.avgMargin })) };
});

const dir = path.resolve(process.argv[2] ?? 'scripts/college-spike/out');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(out, null, 1));
console.log('wrote', path.join(dir, 'results.json'));
