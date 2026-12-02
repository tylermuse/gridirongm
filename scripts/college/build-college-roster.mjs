#!/usr/bin/env node
/**
 * Build the real-roster source file for BS College Football from the
 * CollegeFootballData (CFBD) API.
 *
 *   CFBD_API_KEY=... node scripts/college/build-college-roster.mjs --season 2026
 *
 * Output (default scripts/college/out/college-roster-<season>.json, which is
 * gitignored) is names and bio data only: programs, and for each rostered
 * player a name, position, class year, height, weight, home state and
 * recruiting stars. CFBD has no 0-99 ratings; those are generated later from
 * this file, inside the college app.
 *
 * STATUS: first run against the live API on 2026-12-01 (138 programs, about
 * 15,500 players). Mapping is covered by fixtures in
 * tests/unit/collegeRosterBuild.test.ts. Class year is an estimate; see
 * classYearFromYears below. Read the report it prints after each run:
 * unmapped positions, the class-year split, players per program, and the
 * program count.
 *
 * Terms to keep in mind (collegefootballdata.com/terms, effective 2026-08-12):
 * the output must not be offered as a standalone dataset or bulk download, so
 * do not put it behind a public download button the way the NFL files are.
 * The key stays server-side: never commit it or ship it to the client.
 * CFBD returns logo URLs for every team; this script drops them on purpose
 * (no logos, wordmarks or mascot art in the college game).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const API_BASE = 'https://api.collegefootballdata.com';
export const FILE_VERSION = 1;
/** Recruiting classes to pull for stars: a sixth-year senior signed six classes back. */
export const RECRUIT_CLASSES_BACK = 6;
export const DEFAULT_STARS = 2;

/**
 * CFBD position label -> BS Football Position (+ SubPosition where the label
 * is specific enough). The label list is from memory of CFBD data, not from
 * the schema (which types it as a free string), so anything not here is
 * reported instead of guessed.
 */
export const POSITION_MAP = {
  QB: { position: 'QB', subPosition: 'QB' },
  RB: { position: 'RB', subPosition: 'RB' },
  HB: { position: 'RB', subPosition: 'RB' },
  TB: { position: 'RB', subPosition: 'RB' },
  FB: { position: 'RB', subPosition: 'FB' },
  WR: { position: 'WR', subPosition: 'WR' },
  TE: { position: 'TE', subPosition: 'TE' },
  OL: { position: 'OL' },
  OT: { position: 'OL', subPosition: 'OT' },
  T: { position: 'OL', subPosition: 'OT' },
  OG: { position: 'OL', subPosition: 'OG' },
  G: { position: 'OL', subPosition: 'OG' },
  C: { position: 'OL', subPosition: 'C' },
  OC: { position: 'OL', subPosition: 'C' },
  IOL: { position: 'OL', subPosition: 'OG' },
  DL: { position: 'DL' },
  DE: { position: 'DL', subPosition: 'EDGE' },
  EDGE: { position: 'DL', subPosition: 'EDGE' },
  DT: { position: 'DL', subPosition: 'DT' },
  NT: { position: 'DL', subPosition: 'DT' },
  NG: { position: 'DL', subPosition: 'DT' },
  LB: { position: 'LB' },
  ILB: { position: 'LB', subPosition: 'MLB' },
  MLB: { position: 'LB', subPosition: 'MLB' },
  OLB: { position: 'LB', subPosition: 'OLB' },
  CB: { position: 'CB', subPosition: 'CB' },
  DB: { position: 'CB' },
  S: { position: 'S' },
  SAF: { position: 'S' },
  FS: { position: 'S', subPosition: 'FS' },
  SS: { position: 'S', subPosition: 'SS' },
  K: { position: 'K', subPosition: 'K' },
  PK: { position: 'K', subPosition: 'K' },
  P: { position: 'P', subPosition: 'P' },
};

/** Labels with no home in the 11 positions (long snapper, "athlete", unset). */
export function mapPosition(label) {
  if (!label) return null;
  return POSITION_MAP[String(label).trim().toUpperCase()] ?? null;
}

/** Seasons of roster history to read when estimating class year. */
export const PRIOR_SEASONS = 5;

/**
 * Class year from years already spent in college (0 = first year).
 *
 * CFBD's own `year` field is not usable: on the live 2026 roster it is 1 for
 * 15,804 of 15,814 players (checked 2026-12-01), and it drifts in older
 * seasons too. So class year is estimated from two things CFBD does have:
 * the first season the player's id shows up on an FBS roster, and the year
 * of his recruiting class. Redshirts are invisible to both, so a fifth- or
 * sixth-year player comes out as SR and `yearsInCollege` keeps the real count.
 */
export function classYearFromYears(yearsInCollege) {
  if (!Number.isInteger(yearsInCollege) || yearsInCollege < 0) return null;
  return ['FR', 'SO', 'JR', 'SR'][Math.min(yearsInCollege, 3)];
}

/**
 * Years in college before `season`, the larger of: seasons since he first
 * appeared on an FBS roster, and seasons since his recruiting class enrolled
 * (a junior-college recruit is counted as two years in already).
 */
export function estimateYearsInCollege({ season, firstRosterSeason, recruit }) {
  let years = 0;
  if (Number.isInteger(firstRosterSeason)) years = Math.max(years, season - firstRosterSeason);
  if (recruit && Number.isInteger(recruit.year)) {
    const sinceClass = season - recruit.year + (recruit.recruitType === 'JUCO' ? 2 : 0);
    years = Math.max(years, sinceClass);
  }
  return Math.max(0, Math.min(years, 7));
}

const US_STATES = new Set(
  ('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY').split(' '),
);

/** Two-letter state, or '' for players from outside the US or with no hometown. */
export function mapHomeState(homeState) {
  const s = String(homeState ?? '').trim().toUpperCase();
  return US_STATES.has(s) ? s : '';
}

function hex(color) {
  const c = String(color ?? '').trim();
  if (!c) return null;
  return c.startsWith('#') ? c : `#${c}`;
}

/** CFBD Team -> program identity. Logos are dropped on purpose. */
export function mapProgram(team) {
  return {
    sourceId: team.id,
    school: team.school,
    nickname: team.mascot ?? '',
    abbreviation: team.abbreviation ?? '',
    conference: team.conference ?? 'Independent',
    state: mapHomeState(team.location?.state),
    primaryColor: hex(team.color),
    secondaryColor: hex(team.alternateColor),
  };
}

/** recruit id -> { stars, rating, year, recruitType }, keeping the best-rated record on a duplicate id. */
export function indexRecruits(recruits) {
  const byId = new Map();
  for (const r of recruits) {
    if (r?.id == null) continue;
    const stars = Number.isInteger(r.stars) ? Math.min(5, Math.max(2, r.stars)) : null;
    const rating = typeof r.rating === 'number' ? r.rating : null;
    const prev = byId.get(String(r.id));
    if (!prev || (rating ?? 0) > (prev.rating ?? 0)) byId.set(String(r.id), { stars, rating, year: r.year, recruitType: r.recruitType });
  }
  return byId;
}

/**
 * Turn raw CFBD responses into the roster file.
 * `priorRosters` maps an earlier season to that season's raw roster rows; it
 * is only read for player ids, to find each player's first season.
 * Pure: no network, no clock unless `generatedAt` is left out.
 */
export function buildRosterFile({ season, teams, roster, recruits, priorRosters = {}, generatedAt }) {
  const firstSeasonById = new Map();
  for (const [y, rows] of Object.entries(priorRosters)) {
    for (const row of rows) {
      const id = String(row.id);
      const prev = firstSeasonById.get(id);
      if (prev == null || Number(y) < prev) firstSeasonById.set(id, Number(y));
    }
  }

  const programs = teams.map(mapProgram).sort((a, b) => a.school.localeCompare(b.school));
  const programBySchool = new Map(programs.map((p) => [p.school, p]));
  const recruitById = indexRecruits(recruits);

  const report = {
    programs: programs.length,
    playersIn: roster.length,
    playersOut: 0,
    droppedUnknownTeam: 0,
    droppedNoName: 0,
    droppedUnmappedPosition: {},
    classYears: { FR: 0, SO: 0, JR: 0, SR: 0 },
    fifthYearOrLater: 0,
    missingHeightOrWeight: 0,
    missingHomeState: 0,
    withRecruitRecord: 0,
    playersPerProgram: { min: 0, max: 0 },
    programsWithNoPlayers: [],
  };

  const players = [];
  const seen = new Set();
  for (const p of roster) {
    const program = programBySchool.get(p.team);
    if (!program) { report.droppedUnknownTeam++; continue; }
    const firstName = String(p.firstName ?? '').trim();
    const lastName = String(p.lastName ?? '').trim();
    if (!firstName || !lastName) { report.droppedNoName++; continue; }
    const pos = mapPosition(p.position);
    if (!pos) {
      const key = String(p.position ?? '(none)');
      report.droppedUnmappedPosition[key] = (report.droppedUnmappedPosition[key] ?? 0) + 1;
      continue;
    }
    const key = `${program.sourceId}:${p.id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    let recruit = null;
    for (const rid of p.recruitIds ?? []) {
      const hit = recruitById.get(String(rid));
      if (hit && (!recruit || (hit.rating ?? 0) > (recruit.rating ?? 0))) recruit = hit;
    }
    const yearsInCollege = estimateYearsInCollege({ season, firstRosterSeason: firstSeasonById.get(String(p.id)), recruit });
    const classYear = classYearFromYears(yearsInCollege);
    const heightIn = typeof p.height === 'number' && p.height > 0 ? Math.round(p.height) : null;
    const weight = typeof p.weight === 'number' && p.weight > 0 ? p.weight : null;
    const homeState = mapHomeState(p.homeState);

    report.classYears[classYear]++;
    if (yearsInCollege >= 4) report.fifthYearOrLater++;
    if (heightIn == null || weight == null) report.missingHeightOrWeight++;
    if (!homeState) report.missingHomeState++;
    if (recruit) report.withRecruitRecord++;

    const out = {
      sourceId: String(p.id),
      programId: program.sourceId,
      firstName,
      lastName,
      position: pos.position,
      classYear,
      yearsInCollege,
      heightIn,
      weight,
      homeState,
      stars: recruit?.stars ?? DEFAULT_STARS,
    };
    if (pos.subPosition) out.subPosition = pos.subPosition;
    if (Number.isInteger(p.jersey)) out.jerseyNumber = p.jersey;
    if (recruit?.rating != null) out.recruitRating = recruit.rating;
    players.push(out);
  }

  const counts = new Map(programs.map((p) => [p.sourceId, 0]));
  for (const p of players) counts.set(p.programId, counts.get(p.programId) + 1);
  const values = [...counts.values()];
  report.playersOut = players.length;
  report.playersPerProgram = { min: values.length ? Math.min(...values) : 0, max: values.length ? Math.max(...values) : 0 };
  report.programsWithNoPlayers = programs.filter((p) => counts.get(p.sourceId) === 0).map((p) => p.school);

  players.sort((a, b) => a.programId - b.programId || a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));

  return {
    file: {
      version: FILE_VERSION,
      season,
      source: 'CollegeFootballData.com',
      classYearEstimated: true,
      generatedAt: generatedAt ?? new Date().toISOString(),
      programs,
      players,
    },
    report,
  };
}

/** Read KEY=value lines from an env file without printing or exporting them. */
async function readEnvFile(file) {
  try {
    const text = await readFile(file, 'utf8');
    const out = {};
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
    return out;
  } catch {
    return {};
  }
}

async function cfbd(pathAndQuery, key) {
  const res = await fetch(`${API_BASE}${pathAndQuery}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`CFBD ${pathAndQuery} -> HTTP ${res.status}`);
  return res.json();
}

function parseArgs(argv) {
  const args = { season: new Date().getFullYear(), out: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--season') args.season = Number(argv[++i]);
    else if (argv[i] === '--out') args.out = argv[++i];
  }
  if (!Number.isInteger(args.season)) throw new Error('--season must be a year');
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const key = process.env.CFBD_API_KEY ?? (await readEnvFile(path.join(repoRoot, '.env.local'))).CFBD_API_KEY;
  if (!key) throw new Error('Set CFBD_API_KEY in the environment or in .env.local');

  // About 14 calls in all: teams, one all-FBS roster call per season, one per recruiting class.
  const teams = await cfbd(`/teams/fbs?year=${args.season}`, key);
  let roster = await cfbd(`/roster?year=${args.season}&classification=fbs`, key);
  if (!Array.isArray(roster) || roster.length === 0) {
    // Fall back to one call per team if the all-FBS call returns nothing.
    roster = [];
    for (const t of teams) {
      roster.push(...(await cfbd(`/roster?year=${args.season}&team=${encodeURIComponent(t.school)}`, key)));
    }
  }
  const priorRosters = {};
  for (let y = args.season - PRIOR_SEASONS; y < args.season; y++) {
    priorRosters[y] = await cfbd(`/roster?year=${y}&classification=fbs`, key);
  }
  const recruits = [];
  for (let y = args.season - RECRUIT_CLASSES_BACK; y <= args.season; y++) {
    recruits.push(...(await cfbd(`/recruiting/players?year=${y}`, key)));
  }

  const { file, report } = buildRosterFile({ season: args.season, teams, roster, recruits, priorRosters });
  const out = args.out ?? path.join(repoRoot, 'scripts/college/out', `college-roster-${args.season}.json`);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(file));
  console.log(`Wrote ${out}`);
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
