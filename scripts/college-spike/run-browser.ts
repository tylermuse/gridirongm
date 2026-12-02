/* Browser runner: the same league, written to IndexedDB (Dexie) per table and per dirty row, for 20 seasons.
 * Measures what Node cannot: real IndexedDB write time per week and on-disk size (navigator.storage.estimate). */
import Dexie from 'dexie';
import { seedRandom, resetIds, generateLeague, simWeek, endSeason, slimPlayer, currentStatRows, gameLine, type GameRec } from './core';

const now = () => performance.now();
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const quant = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const el = document.getElementById('out')!;
const log = (s: string) => { el.textContent = s; };
const usageMB = async () => round(((await navigator.storage.estimate()).usage ?? 0) / 1048576, 2);

async function main() {
  const SEASONS = Number(new URLSearchParams(location.search).get('seasons') ?? 20);
  await Dexie.delete('bs-college-spike'); await Dexie.delete('bs-college-spike-blob');
  const db = new Dexie('bs-college-spike');
  db.version(1).stores({ programs: 'id', players: 'id, teamId', departed: 'id', playerSeasonStats: '[playerId+season], season', games: 'id, season', boxes: 'id, season', history: 'season' });
  await db.open();
  const res: Record<string, unknown> = { userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency, visibility: document.visibilityState, usageAtStartMB: await usageMB() };

  seedRandom(20261201); resetIds();
  let t = now();
  const lg = generateLeague(2027);
  res.generateMs = round(now() - t);
  t = now();
  await db.table('programs').bulkPut(lg.programs);
  await db.table('players').bulkPut(lg.players.map(p => slimPlayer(p, lg.meta.get(p.id)!)));
  res.firstWriteMs = round(now() - t);

  const recs: GameRec[] = [];
  const weeks: { sim: number; write: number; total: number }[] = [];
  const rollovers: number[] = []; const sizes: unknown[] = [];
  for (let s = 1; s <= SEASONS; s++) {
    for (let w = 1; w <= 12; w++) {
      const t0 = now();
      const { games } = simWeek(lg, w, recs);
      const t1 = now();
      // a week's autosave: changed stat rows, the week's games, program records. Nothing else.
      const stats = currentStatRows(lg); const lines = games.map(g => gameLine(lg, g));
      const boxes = games.filter(g => g.homeTeamId === lg.userTeamId || g.awayTeamId === lg.userTeamId);
      await db.transaction('rw', ['playerSeasonStats', 'games', 'boxes', 'programs'], async () => {
        await db.table('playerSeasonStats').bulkPut(stats);
        await db.table('games').bulkPut(lines);
        await db.table('boxes').bulkPut(w === 12 ? [...boxes, ...games.filter(g => !boxes.includes(g)).slice(0, 23)] : boxes);
        await db.table('programs').bulkPut(lg.programs);
      });
      const t2 = now();
      weeks.push({ sim: t1 - t0, write: t2 - t1, total: t2 - t0 });
      log(`season ${s}/${SEASONS} week ${w}  sim ${round(t1 - t0)} ms  write ${round(t2 - t1)} ms`);
    }
    if ([1, 5, 10, 20].includes(s)) sizes.push({ season: s, usageMB: await usageMB(), rows: { players: await db.table('players').count(), departed: await db.table('departed').count(), playerSeasonStats: await db.table('playerSeasonStats').count(), games: await db.table('games').count(), boxes: await db.table('boxes').count() } });
    // rollover: rewrite the players table, move departed out, drop stat rows of players reduced to a summary
    const prunedBefore = new Set(lg.prunedIds); const keptBefore = lg.keptDeparted.length; const sumBefore = lg.summaries.length;
    const activeBefore = new Set(lg.players.map(p => p.id));
    endSeason(lg);
    const t3 = now();
    const gone = [...activeBefore].filter(id => !lg.byId.has(id));
    const newlyPruned = [...lg.prunedIds].filter(id => !prunedBefore.has(id));
    await db.transaction('rw', ['players', 'departed', 'playerSeasonStats', 'programs', 'history'], async () => {
      await db.table('players').bulkDelete(gone);
      await db.table('players').bulkPut(lg.players.map(p => slimPlayer(p, lg.meta.get(p.id)!)));
      await db.table('departed').bulkPut([...lg.keptDeparted.slice(keptBefore), ...lg.summaries.slice(sumBefore)]);
      await db.table('playerSeasonStats').where('playerId').anyOf(newlyPruned).delete().catch(async () => {
        // no standalone playerId index: delete by compound key over the seasons a player can have played
        const keys: [string, number][] = []; for (const id of newlyPruned) for (let y = lg.season - 6; y < lg.season; y++) keys.push([id, y]);
        await db.table('playerSeasonStats').bulkDelete(keys);
      });
      await db.table('programs').bulkPut(lg.programs);
      await db.table('history').put(lg.history[lg.history.length - 1]);
    });
    rollovers.push(now() - t3);
  }
  const col = (k: 'sim' | 'write' | 'total') => weeks.map(w => w[k]);
  res.week = Object.fromEntries((['sim', 'write', 'total'] as const).map(k => [k + 'Ms', { median: round(quant(col(k), 0.5)), p95: round(quant(col(k), 0.95)), max: round(Math.max(...col(k))) }]));
  res.firstWeekMs = round(weeks[0].total);
  res.rolloverWriteMs = { median: round(quant(rollovers, 0.5)), max: round(Math.max(...rollovers)) };
  res.sizes = sizes;
  res.usageAtEndMB = await usageMB();

  // BS Football's model for contrast: the whole league as one JSON value, written on every autosave
  const blobDb = new Dexie('bs-college-spike-blob'); blobDb.version(1).stores({ saves: 'key' }); await blobDb.open();
  for (let w = 1; w <= 12; w++) simWeek(lg, w, recs);
  const before = await usageMB();
  const times: number[] = []; let chars = 0;
  for (let i = 0; i < 3; i++) { const t4 = now(); const json = JSON.stringify({ programs: lg.programs, players: lg.players }); chars = json.length; await blobDb.table('saves').put({ key: 'autosave', value: json }); times.push(round(now() - t4)); }
  res.blobAutosave = { note: 'active full Players + programs only, no games, no retired', chars, putMs: times, usageDeltaMB: round((await usageMB()) - before, 2) };
  (window as unknown as { __result: unknown }).__result = res;
  log(JSON.stringify(res, null, 1));
  document.title = 'done';
  if (location.protocol.startsWith('http')) await fetch('/result', { method: 'POST', body: JSON.stringify(res) });
}
main().catch(e => { log('ERROR ' + (e?.stack ?? e)); document.title = 'error'; if (location.protocol.startsWith('http')) void fetch('/result', { method: 'POST', body: JSON.stringify({ error: String(e?.stack ?? e) }) }); });
