#!/usr/bin/env node
/**
 * Packs the roster built by build-college-roster.mjs into the two data files
 * the college app ships:
 *
 *   node scripts/college/pack-roster.mjs [scripts/college/out/college-roster-2026.json]
 *
 *   apps/bs-college-football/src/lib/data/roster.json    real players, one compact row each, keyed by program id
 *   apps/bs-college-football/src/lib/data/programs.json  the 138 programs, with a starting prestige
 *
 * Prestige (25 to 95) is derived from the average recruiting stars on each
 * program's real roster. It is a starting point for talent, not a ranking
 * anyone published: service academies recruit few rated players and land low.
 *
 * Run add-production.mjs next: it adds the production column this script leaves out.
 *
 * The roster loads inside the app only. Do not put it behind a download link:
 * CollegeFootballData's terms bar offering its data as a standalone dataset.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const input = path.resolve(root, process.argv[2] ?? 'scripts/college/out/college-roster-2026.json');
const dataDir = path.join(root, 'apps/bs-college-football/src/lib/data');
const built = JSON.parse(readFileSync(input, 'utf8'));

const seen = new Set();
const idBySource = new Map();
const programs = built.programs.map(p => {
  let id = p.abbreviation.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!id || seen.has(id)) id = p.school.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  if (seen.has(id)) throw new Error(`duplicate program id ${id}`);
  seen.add(id); idBySource.set(p.sourceId, id);
  return { id, school: p.school, nickname: p.nickname, abbreviation: p.abbreviation, conference: p.conference, state: p.state, primaryColor: p.primaryColor, secondaryColor: p.secondaryColor };
});

const rows = Object.fromEntries(programs.map(p => [p.id, []]));
const stars = Object.fromEntries(programs.map(p => [p.id, []]));
for (const pl of built.players) {
  const id = idBySource.get(pl.programId);
  if (!id) throw new Error(`player ${pl.firstName} ${pl.lastName} has unknown program ${pl.programId}`);
  // [firstName, lastName, position, classYear, heightIn, weight, homeState, stars, jerseyNumber]
  rows[id].push([pl.firstName, pl.lastName, pl.position, pl.classYear, pl.heightIn ?? 0, pl.weight ?? 0, pl.homeState ?? '', pl.stars, pl.jerseyNumber ?? 0]);
  stars[id].push(pl.stars);
}
const avg = id => stars[id].reduce((a, b) => a + b, 0) / stars[id].length;
const lo = Math.min(...programs.map(p => avg(p.id))), hi = Math.max(...programs.map(p => avg(p.id)));
for (const p of programs) p.prestige = Math.round(25 + 70 * (avg(p.id) - lo) / (hi - lo));
programs.sort((a, b) => a.school.localeCompare(b.school));

const oneLinePerItem = arr => '[\n' + arr.map(x => ' ' + JSON.stringify(x)).join(',\n') + '\n]\n';
writeFileSync(path.join(dataDir, 'programs.json'), oneLinePerItem(programs));
const roster = { season: built.season, source: 'CollegeFootballData', classYearEstimated: true, fields: ['firstName', 'lastName', 'position', 'classYear', 'heightIn', 'weight', 'homeState', 'stars', 'jerseyNumber'], programs: rows };
writeFileSync(path.join(dataDir, 'roster.json'), JSON.stringify(roster) + '\n');
const count = Object.values(rows).reduce((n, r) => n + r.length, 0);
console.log(`pack-roster: ${programs.length} programs, ${count} players, prestige ${Math.min(...programs.map(p => p.prestige))}-${Math.max(...programs.map(p => p.prestige))}`);
