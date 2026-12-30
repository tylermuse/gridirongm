#!/usr/bin/env node
/**
 * Build the real coaching staffs for BS College Football.
 *
 *   CFBD_API_KEY=... node scripts/college/build-college-coaches.mjs --season 2026
 *
 * Writes apps/bs-college-football/src/lib/data/coaches.json: for every program
 * its real head coach (name, first season at the school, record there before
 * this season, his last few seasons, and his age when known) and whichever of
 * his real assistants could be found, by the game's staff roles.
 *
 * Sources:
 *  - Head coaches: CollegeFootballData /coaches (name, seasons and records).
 *    A school that changed coaches during the season gets the man who coached
 *    most of its games: a new league starts at week 0 of that season, before
 *    any of the firings.
 *  - Coordinators: the infobox of each team's Wikipedia season page
 *    ("<season> <School> <Nickname> football team").
 *  - Position coaches: the coaching staff table on the same page, where there
 *    is one. Many pages have none, and those roles stay generated in the game.
 *  - Head coach ages: the birth date on his Wikipedia article.
 *
 * Ratings are not in this file. The game generates them: there is no basis
 * for rating real people. The same CFBD terms as the roster apply (see
 * build-college-roster.mjs): the output is loaded in the app only and is never
 * offered as a download.
 *
 * Raw responses are kept in scripts/college/out/coaches-cache (gitignored);
 * pass --cached to rebuild from them without the network.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '../../apps/bs-college-football/src/lib/data');
const cacheDir = path.join(here, 'out/coaches-cache');
const CFBD = 'https://api.collegefootballdata.com';
const WIKI = 'https://en.wikipedia.org/w/api.php';
const UA = 'CollegeStaffRefresh/1.0 (staff data refresh script)';

export const ASSISTANT_ROLES = ['OC', 'DC', 'QB', 'RB', 'WR', 'OL', 'DL', 'LB', 'DB'];
/** Wikipedia titles that do not follow "<School> <Nickname>". */
export const WIKI_TEAM = {
  app: 'Appalachian State Mountaineers', del: "Delaware Fightin' Blue Hens", fiu: 'FIU Panthers', haw: 'Hawaii Rainbow Warriors',
  mass: 'UMass Minutemen', moh: 'Miami RedHawks', sjsu: 'San Jose State Spartans', ulm: 'Louisiana–Monroe Warhawks',
};

/** Role to the title patterns that mean it, best first. Matched against one part of a title ("Offensive coordinator / Quarterbacks coach" has two parts). */
const ROLE_PATTERNS = {
  OC: [/^offensive coordinator/, /^co-?\s?offensive coordinator/],
  DC: [/^defensive coordinator/, /^co-?\s?defensive coordinator/],
  QB: [/quarterbacks?\b/],
  RB: [/running ?backs?\b/],
  WR: [/wide receivers?\b/, /receivers?\b/, /tight ends?\b/],
  OL: [/offensive line\b/, /offensive tackles?\b|guards?\b|centers?\b/],
  DL: [/defensive line\b/, /defensive tackles?\b|defensive ends?\b|interior defensive|edges?\b|outside linebackers?\b/],
  LB: [/^(inside |outside )?linebackers?\b/, /linebackers?\b/],
  DB: [/defensive backs?\b|secondary\b/, /cornerbacks?\b|corners\b/, /safet(y|ies)\b|nickels?\b/],
};
/** Parts of a title that are not an on-field coaching job. */
const NOT_A_COACH = /analyst|graduate|quality control|strength|director|recruiting|operations|intern\b|^assistant (?!head)|\bassistant .*(line|backs|receivers|ends|quarterbacks) coach/;

/** Wikitext for one cell, down to plain text. */
export function plain(s) {
  return String(s ?? '')
    .replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{(?:sortname|sort name)\|([^|}]+)\|([^|}]+)[^}]*\}\}/gi, '$1 $2')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/'{2,}/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

/** A person's name from a cell, or '' when the cell is not one. Takes the first of several. */
export function personName(cell) {
  const first = plain(cell).replace(/\([^)\n]*\)/g, '').split(/\n| \/ |;| and | & /)[0].replace(/\s+/g, ' ').replace(/^(interim|co-)\s*/i, '').trim();
  if (!/^[\p{Lu}][\p{L}.'’-]*(?: [\p{L}.'’-]+){1,3}$/u.test(first)) return '';
  if (/coach|coordinator|tba|vacant|season|none/i.test(first)) return '';
  return first;
}

/** The article a cell links to first, for looking the person up. */
const firstLink = cell => (/\[\[([^\]|#]+)/.exec(String(cell ?? '')) ?? [])[1]?.trim() ?? '';

function infoboxField(text, names) {
  for (const name of names) {
    const m = new RegExp(`\\|\\s*${name}\\s*=[ \\t]*([^\\n]*)`).exec(text);
    if (m && m[1].trim()) return m[1].replace(/\}\}\s*$/, '').trim();
  }
  return '';
}

/** Which roles one title fills, with how good a match each is (0 is best). */
export function rolesOfTitle(title) {
  const out = [];
  const parts = plain(title).toLowerCase().replace(/\([^)]*\)/g, '').split(/\s*(?:\/|,|;|&| and |\n)\s*/).map(p => p.trim()).filter(Boolean);
  for (const part of parts) {
    if (NOT_A_COACH.test(part)) continue;
    for (const role of ASSISTANT_ROLES) {
      // A coordinator's title is not a position job: "Offensive coordinator" must not match the offensive line.
      if (!['OC', 'DC'].includes(role) && /coordinator/.test(part) && !/pass game|run game|passing game|running game/.test(part)) continue;
      const rank = ROLE_PATTERNS[role].findIndex(re => re.test(part));
      if (rank >= 0) out.push({ role, rank });
    }
  }
  return out;
}

/**
 * [name, title] pairs from the staff tables of a season page. Tables of
 * coaches who left are skipped; a table of new hires counts, as they are on
 * this season's staff.
 */
export function staffRows(text) {
  const rows = [];
  const sections = String(text).split(/\n(?===+[^=\n]+==+\s*\n)/);
  for (const section of sections) {
    const heading = (/^==+\s*([^=\n]+?)\s*==+/.exec(section) ?? [])[1]?.toLowerCase() ?? '';
    if (!/staff|coach/.test(heading) || /depart|outgoing|poll|award|all-|support|changes/.test(heading)) continue;
    for (const table of section.split(/\n\{\|/).slice(1)) {
      const body = table.split(/\n\|\}/)[0];
      if (/new (team|school|program)|destination|reason/i.test(body.split(/\n\|-/)[0] + (body.split(/\n\|-/)[1] ?? ''))) continue;
      for (const row of body.split(/\n\|-[^\n]*/)) {
        const cells = row.split(/\n[|!]|\|\||!!/).map(c => c.replace(/^[^|\[\]{}]*=[^|\[\]{}]*\|(?!\|)/, '').trim()).filter(c => c !== '');
        if (cells.length < 2) continue;
        const name = personName(cells[0]);
        if (name && rolesOfTitle(cells[1]).length) rows.push([name, plain(cells[1])]);
      }
    }
  }
  return rows;
}

/** The assistants on one season page, by role. Nobody holds two roles: a coordinator who also coaches a position keeps the coordinator job. */
export function assistantsFromPage(text, headCoach) {
  const staff = {};
  const used = new Set([headCoach]);
  const oc = personName(infoboxField(text, ['off_coach', 'OffCoach']));
  const dc = personName(infoboxField(text, ['def_coach', 'DefCoach']));
  if (oc && !used.has(oc)) { staff.OC = oc; used.add(oc); }
  if (dc && !used.has(dc)) { staff.DC = dc; used.add(dc); }
  const rows = staffRows(text);
  for (const role of ASSISTANT_ROLES) {
    if (staff[role]) continue;
    let best = null;
    for (const [name, title] of rows) {
      if (used.has(name)) continue;
      const hit = rolesOfTitle(title).find(r => r.role === role);
      if (hit && (!best || hit.rank < best.rank)) best = { name, rank: hit.rank };
    }
    if (best) { staff[role] = best.name; used.add(best.name); }
  }
  return staff;
}

/** A birth date on a person's article, as [year, month, day], or null. */
export function birthDate(text) {
  const m = /\{\{\s*(?:birth date and age|birth date|bda)\s*\|(?:\s*[a-z]+\s*=\s*[^|]*\|)*\s*(\d{4})\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})/i.exec(String(text ?? ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/**
 * One program's head coach from CFBD's coach list for the season: the man who
 * coached most of its games, with his unbroken run at the school before it.
 */
export function headCoachOf(school, season, coaches) {
  let best = null;
  for (const c of coaches) {
    const now = c.seasons.find(s => s.school === school && s.year === season);
    if (!now) continue;
    if (!best || now.games > best.now.games || (now.games === best.now.games && String(c.hireDate) < String(best.coach.hireDate))) best = { coach: c, now };
  }
  if (!best) return null;
  const years = new Map(best.coach.seasons.filter(s => s.school === school && s.year < season).map(s => [s.year, s]));
  let since = season, wins = 0, losses = 0;
  const recent = [];
  for (let y = season - 1; years.has(y); y--) {
    const s = years.get(y);
    since = y; wins += s.wins; losses += s.losses;
    if (recent.length < 3) recent.unshift([s.wins, s.losses]);
  }
  return { name: `${best.coach.firstName} ${best.coach.lastName}`.trim(), since, wins, losses, ...(recent.length ? { recent } : {}) };
}

// ---------------------------------------------------------------------------

async function cached(name, cachedOnly, fetcher) {
  const file = path.join(cacheDir, name);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  if (cachedOnly) throw new Error(`--cached: ${file} is missing`);
  const data = await fetcher();
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(file, JSON.stringify(data));
  return data;
}

async function getJson(url, headers) {
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers });
      if (res.ok) return await res.json();
      last = new Error(`${res.status} ${res.statusText}`);
    } catch (e) { last = e; }
    await new Promise(r => setTimeout(r, 4000 * (attempt + 1)));
  }
  throw last;
}

/** { title: wikitext } for any number of pages, 40 to a request. */
async function wikitexts(titles) {
  const out = {};
  for (let i = 0; i < titles.length; i += 40) {
    const q = new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: titles.slice(i, i + 40).join('|'), redirects: '1', format: 'json', formatversion: '2' });
    const data = await getJson(`${WIKI}?${q}`, { 'User-Agent': UA });
    const back = new Map();
    for (const r of data.query?.normalized ?? []) back.set(r.to, r.from);
    for (const r of data.query?.redirects ?? []) back.set(r.to, back.get(r.from) ?? r.from);
    for (const page of data.query?.pages ?? []) {
      const content = page.revisions?.[0]?.slots?.main?.content;
      if (content) out[back.get(page.title) ?? page.title] = content;
    }
    await new Promise(r => setTimeout(r, 1000));
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const season = Number(args[args.indexOf('--season') + 1]) || 2026;
  const cachedOnly = args.includes('--cached');
  const key = process.env.CFBD_API_KEY;
  if (!key && !cachedOnly) throw new Error('CFBD_API_KEY is not set');
  const programs = JSON.parse(readFileSync(path.join(dataDir, 'programs.json'), 'utf8'));

  const coaches = await cached(`cfbd-coaches-${season}.json`, cachedOnly, () => getJson(`${CFBD}/coaches?minYear=1980&maxYear=${season}`, { Authorization: `Bearer ${key}` }));
  const titleOf = p => `${season} ${WIKI_TEAM[p.id] ?? `${p.school} ${p.nickname}`} football team`;
  const pages = await cached(`wiki-seasons-${season}.json`, cachedOnly, () => wikitexts(programs.map(titleOf)));

  const out = {};
  const report = { noHeadCoach: [], noPage: [], headCoachDiffers: [], noAge: [], roles: Object.fromEntries(ASSISTANT_ROLES.map(r => [r, 0])), fullStaffs: 0 };
  const articles = new Map();
  for (const p of programs) {
    const hc = headCoachOf(p.school, season, coaches);
    if (!hc) { report.noHeadCoach.push(p.school); continue; }
    const page = pages[titleOf(p)];
    if (!page) report.noPage.push(p.school);
    const cell = page ? infoboxField(page, ['head_coach', 'HeadCoach']) : '';
    const listed = plain(cell).split('\n').map(personName).filter(Boolean);
    if (page && !listed.some(n => n.split(' ').pop() === hc.name.split(' ').pop())) report.headCoachDiffers.push(`${p.school}: CFBD ${hc.name}, Wikipedia ${listed.join(' / ') || '(none)'}`);
    // His article is the link in the infobox when the infobox names him first, and his own name otherwise.
    articles.set(p.id, listed[0] === hc.name && firstLink(cell) ? firstLink(cell) : hc.name);
    const staff = page ? assistantsFromPage(page, hc.name) : {};
    for (const role of Object.keys(staff)) report.roles[role]++;
    if (Object.keys(staff).length === ASSISTANT_ROLES.length) report.fullStaffs++;
    out[p.id] = { HC: hc, ...staff };
  }

  const bios = await cached(`wiki-coaches-${season}.json`, cachedOnly, () => wikitexts([...new Set(articles.values())]));
  for (const p of programs) {
    if (!out[p.id]) continue;
    const text = bios[articles.get(p.id)];
    // Only a football coach's article counts: a common name can land on someone else.
    const born = text && /football/i.test(text) && /coach/i.test(text) ? birthDate(text) : null;
    // Age on September 1 of the season.
    const age = born ? season - born[0] - (born[1] > 9 || (born[1] === 9 && born[2] > 1) ? 1 : 0) : 0;
    if (age >= 25 && age <= 85) out[p.id].HC.age = age; else report.noAge.push(`${p.school}: ${out[p.id].HC.name}`);
  }

  const file = { season, source: 'CollegeFootballData (head coaches) and Wikipedia (assistants, ages)', programs: out };
  writeFileSync(path.join(dataDir, 'coaches.json'), JSON.stringify(file, null, 1).replace(/\n {3,}/g, ' ').replace(/\n {2}(?=[\]}])/g, ' ') + '\n');
  console.log(`build-college-coaches: ${Object.keys(out).length} of ${programs.length} programs`);
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e); process.exit(1); });
}
