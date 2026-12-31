#!/usr/bin/env node
/**
 * Adds each real player's on-field production to the shipped roster file:
 *
 *   node scripts/college/add-production.mjs            (key: CFBD_API_KEY, environment or .env.local)
 *
 * Reads season stats from CollegeFootballData for the roster's season and the
 * one before, turns them into one number per player, and writes it as a tenth
 * column on his row in apps/bs-college-football/src/lib/data/roster.json. No
 * other column changes and no row is added, removed or moved, so the frozen
 * 2026 roster stays frozen. Run it again after pack-roster.mjs, which writes
 * rows without the column.
 *
 * The number ("form") is where he ranks among every rostered player at his
 * position, as tenths of a standard deviation: 0 is the middle, 20 is about
 * the top 2%. It is a rank, so stat lines are not in the file. A player with
 * no recorded stats gets no number. Offensive linemen record no stats, so
 * none of them do.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** A season-old year counts for a bit less than this one, but saves a player who was hurt. */
export const LAST_YEAR_WEIGHT = 0.85;

/** Production points from one season's stats, keyed "category.statType". Only ever compared within a position. */
export function productionPoints(position, s) {
  const n = key => s[key] ?? 0;
  const rush = n('rushing.YDS') + 20 * n('rushing.TD');
  const catches = n('receiving.YDS') + 20 * n('receiving.TD');
  switch (position) {
    case 'QB': return n('passing.YDS') + 20 * n('passing.TD') - 45 * n('passing.INT') + rush;
    case 'RB': case 'WR': case 'TE': return rush + catches;
    case 'DL': case 'LB': return n('defensive.TOT') + 3 * n('defensive.TFL') + 4 * n('defensive.SACKS') + n('defensive.QB HUR') + 2 * n('defensive.PD') + 6 * n('interceptions.INT');
    case 'CB': case 'S': return n('defensive.TOT') + 2 * n('defensive.TFL') + 3 * n('defensive.SACKS') + 4 * n('defensive.PD') + 8 * n('interceptions.INT');
    case 'K': return 3 * n('kicking.FGM') - 3 * (n('kicking.FGA') - n('kicking.FGM')) + n('kicking.XPM');
    // Average distance, pulled toward 38 yards until he has punted a fair number of times.
    case 'P': return n('punting.NO') > 0 ? (n('punting.YDS') + 38 * 20) / (n('punting.NO') + 20) : 0;
    default: return 0;
  }
}

/** Inverse of the normal distribution (Acklam's approximation). */
export function normalQuantile(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  if (p > 1 - 0.02425) return -normalQuantile(1 - p);
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** CFBD stat rows -> player id -> { "category.statType": number }. */
export function indexStats(rows) {
  const byId = new Map();
  for (const r of rows) {
    const value = Number(r.stat);
    if (!Number.isFinite(value)) continue;
    const id = String(r.playerId);
    if (!byId.has(id)) byId.set(id, {});
    const s = byId.get(id), key = `${r.category}.${r.statType}`;
    // A player who changed schools mid-file has two rows for the same stat.
    s[key] = (s[key] ?? 0) + value;
  }
  return byId;
}

/** Roster file with the form column filled in, and a report. Pure. */
export function addProduction({ roster, programs, apiRoster, statsNow, statsBefore }) {
  const idBySchool = new Map(programs.map(p => [p.school, p.id]));
  const nameKey = (program, first, last) => `${program}|${first}|${last}`;
  const byName = new Map();
  for (const p of apiRoster) {
    const program = idBySchool.get(p.team);
    if (!program) continue;
    const key = nameKey(program, String(p.firstName ?? '').trim(), String(p.lastName ?? '').trim());
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(p);
  }
  const now = indexStats(statsNow), before = indexStats(statsBefore);

  const report = { players: 0, notFound: 0, ambiguous: 0, withForm: {}, total: {} };
  const scored = {};
  const out = {};
  for (const [program, rows] of Object.entries(roster.programs)) {
    out[program] = rows.map(row => {
      const next = row.slice(0, 9);
      const [first, last, position, , , , , , jersey] = row;
      report.players++;
      report.total[position] = (report.total[position] ?? 0) + 1;
      let hits = byName.get(nameKey(program, first, last)) ?? [];
      // Two players of one name on one team: the jersey decides, and if it cannot, neither gets a number.
      if (hits.length > 1) hits = hits.filter(p => (p.jersey ?? 0) === jersey);
      if (hits.length === 0) { report.notFound++; return next; }
      if (hits.length > 1) { report.ambiguous++; return next; }
      const id = String(hits[0].id);
      const points = Math.max(
        now.has(id) ? productionPoints(position, now.get(id)) : 0,
        before.has(id) ? LAST_YEAR_WEIGHT * productionPoints(position, before.get(id)) : 0,
      );
      if (points > 0) (scored[position] ??= []).push({ row: next, points });
      return next;
    });
  }
  for (const [position, list] of Object.entries(scored)) {
    list.sort((a, b) => b.points - a.points);
    list.forEach((s, i) => s.row.push(Math.round(10 * normalQuantile(1 - (i + 0.5) / report.total[position]))));
    report.withForm[position] = list.length;
  }
  return { roster: { ...roster, fields: [...roster.fields.slice(0, 9), 'form'], programs: out }, report };
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const dataDir = path.join(root, 'apps/bs-college-football/src/lib/data');
  let key = process.env.CFBD_API_KEY;
  if (!key) {
    try { key = readFileSync(path.join(root, '.env.local'), 'utf8').match(/^CFBD_API_KEY=(.*)$/m)?.[1].trim(); } catch { /* no env file */ }
  }
  if (!key) throw new Error('Set CFBD_API_KEY in the environment or in .env.local');
  const get = async query => {
    const res = await fetch(`https://api.collegefootballdata.com${query}`, { headers: { Authorization: `Bearer ${key}` } });
    if (!res.ok) throw new Error(`CFBD ${query} -> HTTP ${res.status}`);
    return res.json();
  };
  const roster = JSON.parse(readFileSync(path.join(dataDir, 'roster.json'), 'utf8'));
  const programs = JSON.parse(readFileSync(path.join(dataDir, 'programs.json'), 'utf8'));
  const [apiRoster, statsNow, statsBefore] = await Promise.all([
    get(`/roster?year=${roster.season}&classification=fbs`),
    get(`/stats/player/season?year=${roster.season}`),
    get(`/stats/player/season?year=${roster.season - 1}`),
  ]);
  const { roster: next, report } = addProduction({ roster, programs, apiRoster, statsNow, statsBefore });
  writeFileSync(path.join(dataDir, 'roster.json'), JSON.stringify(next) + '\n');
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exit(1); });
}
