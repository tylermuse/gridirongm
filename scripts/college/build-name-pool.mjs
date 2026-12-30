#!/usr/bin/env node
/**
 * Builds the name pool generated recruits draw from:
 *
 *   node scripts/college/build-name-pool.mjs
 *
 *   apps/bs-college-football/src/lib/data/names.json
 *     first   first names, most common first, comma-separated
 *     last    last names, most common first, comma-separated
 *     states  [state, players] for home states, most players first
 *
 * It reads the first names, last names and home states in the app's roster
 * file separately and keeps only how common each is, so a generated recruit
 * is a new combination. The pool is sized to the spec's floor (1,500 first
 * names, 5,000 last names) with room to spare.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIRST = 2200, LAST = 6000;
const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../apps/bs-college-football/src/lib/data');
const roster = JSON.parse(readFileSync(path.join(dataDir, 'roster.json'), 'utf8'));
const US = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));

const count = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
const first = new Map(), last = new Map(), states = new Map();
// A name is kept only if it reads as one: letters, with an apostrophe, hyphen, full stop or space inside.
const clean = s => (/^[A-Z][A-Za-z'.\- ]{1,17}$/.test(s) && !/,/.test(s) ? s : null);
for (const rows of Object.values(roster.programs)) {
  for (const [f, l, , , , , state] of rows) {
    const fn = clean(String(f).trim()), ln = clean(String(l).trim().replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/i, ''));
    if (fn) count(first, fn);
    if (ln) count(last, ln);
    if (US.has(state)) count(states, state);
  }
}
const ranked = (map, n) => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
const out = {
  first: ranked(first, FIRST).map(x => x[0]).join(','),
  last: ranked(last, LAST).map(x => x[0]).join(','),
  states: ranked(states, 60),
};
writeFileSync(path.join(dataDir, 'names.json'), JSON.stringify(out) + '\n');
console.log(`build-name-pool: ${out.first.split(',').length} of ${first.size} first names, ${out.last.split(',').length} of ${last.size} last names, ${out.states.length} states, ${JSON.stringify(out).length} bytes`);
console.log('top first:', out.first.split(',').slice(0, 12).join(' '), '| top last:', out.last.split(',').slice(0, 10).join(' '), '| states:', out.states.slice(0, 8).map(s => s.join(':')).join(' '));
