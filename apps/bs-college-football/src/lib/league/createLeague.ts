/**
 * Creates a new league: 138 programs, 85 players each.
 *
 * With a roster file (the real 2026 rosters, lib/data/roster.json) every
 * program starts from its real players. The file has names, positions, class
 * years, sizes, home states, recruiting stars and how each player ranks at his
 * position on real production, and no ratings, so ratings and potential are
 * generated here from the program's prestige, the player's stars, his class
 * year and that production (form.ts). Each program is then cut to the position quota,
 * keeping the best-rated players; a position the real roster is short at is
 * filled with generated walk-ons. Players cut are dropped.
 *
 * With a coaches file (lib/data/coaches.json) every program starts with its
 * real head coach, and his real assistants where they are known. Their ratings
 * are generated; see generateStaff.
 *
 * With no roster file every player is generated, and with no coaches file
 * every coach. That path is what tests and
 * a fictional league use, and it must keep working without any data file.
 *
 * Pure and synchronous: the same seed, program and roster give the same league.
 */
import { backfillTeamSubPositions, POSITIONS, type PlayerRatings, type Position } from '@bs/sport-football/types';
import { generateDisciplineRating, generateHeight, generateRatings, generateWeight } from '@bs/sport-football/players/ratings';
import { rollPersonality, rollPotential } from '@bs/sport-football/players/playerCore';
import { FIRST_NAMES, LAST_NAMES } from '@bs/sport-football/players/names';
import { generateStaff, type CoachesFile } from './coaches';
import { PROGRAMS, type ProgramIdentity } from '../data/programs';
import { CLASS_ADJ, programTalent, shiftRatings, squeezeRatings } from './talent';
import { squeezeTop } from './tuning';
import { expectedOverall, formRoll, formSd, unprovenShares, type UnprovenShares } from './form';
import { applyPatch } from './patch';
import { openRecruiting } from './recruiting';
import { generateRecruitClass } from './recruits';
import { createIdMinter, type IdMinter } from './ids';
import { createRng, gaussian, pick, rngFor, withRandom, type Rng } from './random';
import { buildSchedule } from './schedule';
import {
  CLASS_YEARS, DEFAULT_ROSTER_LIMIT, ROSTER_QUOTA, SCHEMA_VERSION,
  type ClassYear, type CollegePlayer, type LeagueState, type Program, type Recruit, type Standing,
} from './types';

/**
 * One real player: [firstName, lastName, position, classYear, heightIn, weight, homeState, stars, jerseyNumber, form].
 * `form` (form.ts) is missing for a player with no recorded stats.
 */
export type RosterRow = [string, string, string, string, number, number, string, number, number, number?];
export interface RosterFile {
  season: number;
  source: string;
  classYearEstimated: boolean;
  /** Program id to its players. */
  programs: Record<string, RosterRow[]>;
}

export interface CreateLeagueOptions {
  seed: number;
  userProgramId: string;
  name?: string;
  /** Real rosters. Omit or pass null to generate every player. */
  roster?: RosterFile | null;
  /** Real coaching staffs. Omit or pass null to generate every coach. */
  coaches?: CoachesFile | null;
  /** Season year for a generated league. A roster file brings its own. */
  season?: number;
  /** Creation time in ms. Injected so creation stays pure. */
  now?: number;
}

export { programTalent, CLASS_ADJ };
/** Rating points per recruiting star above or below the program's own average. */
const STAR_WEIGHT = 2.5;
/** The same for a real player with production on record: what he has done says more than what scouts expected. */
const PROVEN_STAR_WEIGHT = 1.25;
const CLASS_SHARE: [ClassYear, number][] = [['FR', 0.30], ['SO', 0.26], ['JR', 0.23], ['SR', 0.21]];

const isPosition = (p: string): p is Position => (POSITIONS as string[]).includes(p);
const isClassYear = (c: string): c is ClassYear => (CLASS_YEARS as readonly string[]).includes(c);
const clampStars = (n: number): 2 | 3 | 4 | 5 => (n >= 5 ? 5 : n >= 4 ? 4 : n >= 3 ? 3 : 2);
const heightText = (inches: number) => `${Math.floor(inches / 12)}'${inches % 12}"`;

interface Draft {
  firstName: string; lastName: string; position: Position; classYear: ClassYear;
  heightIn: number; weight: number; homeState: string; stars: 2 | 3 | 4 | 5; jerseyNumber: number; real: boolean;
  /** Real production, when he has any on record. */
  form?: number;
}

function rollClassYear(rng: Rng): ClassYear {
  let r = rng();
  for (const [cls, share] of CLASS_SHARE) { if (r < share) return cls; r -= share; }
  return 'SR';
}

/** Stars for a generated player: better programs sign better classes. */
function rollStars(rng: Rng, prestige: number): 2 | 3 | 4 | 5 {
  return clampStars(Math.round(gaussian(rng, 2.0 + 1.6 * ((prestige - 25) / 70), 0.7)));
}

function generatedDraft(rng: Rng, program: ProgramIdentity, position: Position, taken: Set<string>, walkOn: boolean): Draft {
  let firstName = '', lastName = '';
  // No two players on one program share a full name. Across the league repeats are fine, as in real life.
  for (let tries = 0; tries < 20; tries++) {
    firstName = pick(rng, FIRST_NAMES); lastName = pick(rng, LAST_NAMES);
    if (!taken.has(`${firstName} ${lastName}`)) break;
  }
  taken.add(`${firstName} ${lastName}`);
  return {
    firstName, lastName, position, classYear: rollClassYear(rng), heightIn: 0, weight: 0,
    homeState: program.state, stars: walkOn ? 2 : rollStars(rng, program.prestige), jerseyNumber: 0, real: false,
  };
}

function toPlayer(rng: Rng, ids: IdMinter, program: ProgramIdentity, d: Draft, averageStars: number, walkOn: boolean, unproven?: UnprovenShares): CollegePlayer {
  // Luck for a generated player; for a real one, mostly what he has done on the field. Two draws either way.
  const share = d.real ? unproven?.[d.position] ?? 1 : 1;
  const byForm = share < 1;
  const luck = byForm ? formSd(d.position) * formRoll(gaussian(rng, 0, 1), d.form, share) : gaussian(rng, 0, 4);
  const proven = d.real && d.form !== undefined;
  const talent = programTalent(program.prestige) + CLASS_ADJ[d.classYear] + (d.stars - averageStars) * (proven ? PROVEN_STAR_WEIGHT : STAR_WEIGHT)
    + (walkOn ? -6 : 0) + luck;
  const classIndex = CLASS_YEARS.indexOf(d.classYear);
  const age = 18 + classIndex;
  // The shared generators draw from Math.random; lend them this league's rng.
  return withRandom(rng, () => {
    // Drawn at full height, then the top of the scale is squeezed, so the random draws are the same either way.
    const rolled = generateRatings(d.position, talent);
    // Each skill is rolled on its own, which moves OVR by several points. A real player's form already covers
    // that much spread, so his skills keep their shape and move together to the OVR his talent implies.
    const raw = byForm ? shiftRatings(rolled, d.position, Math.round(expectedOverall(d.position, talent) - rolled.overall)) : rolled;
    const ratings = squeezeRatings(raw, d.position);
    const personality = rollPersonality();
    return {
      id: ids.next(),
      firstName: d.firstName, lastName: d.lastName, position: d.position,
      age, ratings, potential: Math.max(ratings.overall, squeezeTop(rollPotential(raw.overall, age))),
      teamId: program.id, classYear: d.classYear, seasonsPlayed: classIndex,
      homeState: d.homeState || program.state, stars: d.stars, injury: null,
      mood: 60 + Math.floor(Math.random() * 30), personality, discipline: generateDisciplineRating(personality),
      jerseyNumber: d.jerseyNumber || undefined,
      height: d.heightIn > 0 ? heightText(d.heightIn) : generateHeight(d.position),
      weight: d.weight > 0 ? d.weight : generateWeight(d.position),
      real: d.real,
    };
  });
}

function buildRoster(rng: Rng, ids: IdMinter, program: ProgramIdentity, rows: RosterRow[] | undefined, unproven?: UnprovenShares): CollegePlayer[] {
  const taken = new Set<string>();
  const drafts: Draft[] = [];
  for (const [firstName, lastName, position, classYear, heightIn, weight, homeState, stars, jerseyNumber, form] of rows ?? []) {
    if (!isPosition(position)) continue;
    taken.add(`${firstName} ${lastName}`);
    drafts.push({
      firstName, lastName, position, classYear: isClassYear(classYear) ? classYear : 'FR',
      heightIn, weight, homeState, stars: clampStars(stars), jerseyNumber, real: true, form,
    });
  }
  if (!rows) {
    for (const position of POSITIONS) for (let i = 0; i < ROSTER_QUOTA[position]; i++) drafts.push(generatedDraft(rng, program, position, taken, false));
  }
  const averageStars = drafts.length ? drafts.reduce((s, d) => s + d.stars, 0) / drafts.length : 2;
  const candidates = drafts.map(d => toPlayer(rng, ids, program, d, averageStars, false, unproven));

  const roster: CollegePlayer[] = [];
  for (const position of POSITIONS) {
    const kept = candidates.filter(p => p.position === position).sort((a, b) => b.ratings.overall - a.ratings.overall).slice(0, ROSTER_QUOTA[position]);
    while (kept.length < ROSTER_QUOTA[position]) {
      kept.push(toPlayer(rng, ids, program, generatedDraft(rng, program, position, taken, true), averageStars, true));
    }
    roster.push(...kept);
  }
  // Tackle / guard / center, edge / tackle and the rest, split within this roster.
  backfillTeamSubPositions(roster);
  return roster;
}

export function depthChartOf(roster: CollegePlayer[]): Record<Position, string[]> {
  const chart = {} as Record<Position, string[]>;
  for (const position of POSITIONS) {
    chart[position] = roster.filter(p => p.position === position).sort((a, b) => b.ratings.overall - a.ratings.overall).map(p => p.id);
  }
  return chart;
}

export function createLeague(options: CreateLeagueOptions): LeagueState {
  const user = PROGRAMS.find(p => p.id === options.userProgramId);
  if (!user) throw new Error(`createLeague: unknown program "${options.userProgramId}"`);
  const rng = createRng(options.seed);
  const ids = createIdMinter();
  const roster = options.roster ?? null;
  const season = roster?.season ?? options.season ?? 2026;
  const now = options.now ?? 0;
  const unproven = roster ? unprovenShares(roster.programs) : undefined;

  // Derived from the seed so two leagues on one device (or one account) do not collide; callers pick a random seed.
  const leagueId = `l${(options.seed >>> 0).toString(36)}`;
  const programs: Program[] = [];
  const players: CollegePlayer[] = [];
  const standings: Standing[] = [];
  for (const identity of PROGRAMS) {
    // A league from real rosters uses them for every program; a program missing from the file is generated.
    const squad = buildRoster(rng, ids, identity, roster ? roster.programs[identity.id] ?? [] : undefined, unproven);
    players.push(...squad);
    programs.push({
      id: identity.id, school: identity.school, nickname: identity.nickname, abbreviation: identity.abbreviation,
      primaryColor: identity.primaryColor, secondaryColor: identity.secondaryColor, conference: identity.conference,
      state: identity.state, prestige: identity.prestige, depthChart: depthChartOf(squad), baseFormation: '4-3',
      staff: generateStaff(options.seed, identity, season, true, options.coaches?.programs[identity.id]),
    });
    standings.push({ programId: identity.id, season, wins: 0, losses: 0, conferenceWins: 0, conferenceLosses: 0, pointsFor: 0, pointsAgainst: 0 });
  }

  const recruiting = generateRecruitClass(options.seed, season, programs, players, ids.counter);

  const league: LeagueState = {
    meta: {
      id: leagueId, name: options.name ?? `${user.school} ${season}`, season, week: 0, phase: 'preseason',
      userProgramId: user.id, seed: options.seed, nextId: recruiting.nextId,
      rosterSource: roster ? 'real' : 'generated', rosterLimit: DEFAULT_ROSTER_LIMIT,
      createdAt: now, updatedAt: now, schemaVersion: SCHEMA_VERSION,
    },
    programs, standings, players, playerSeasonStats: [],
    // Its own stream, so the schedule does not depend on how many numbers the rosters drew.
    games: buildSchedule(programs, season, rngFor(options.seed, season, 0, 'schedule')),
    boxScores: [],
    history: [],
    recruits: recruiting.recruits,
    boards: [],
  };
  // Every program opens its recruiting board.
  return applyPatch(league, openRecruiting(league));
}

/** Mean OVR of a program's starting 22 (QB, RB, 3 WR, TE, 5 OL, 4 DL, 3 LB, 2 CB, 2 S), by its depth chart. */
export function starterOvr(program: Program, playersById: Map<string, CollegePlayer>): number {
  const starters: Partial<Record<Position, number>> = { QB: 1, RB: 1, WR: 3, TE: 1, OL: 5, DL: 4, LB: 3, CB: 2, S: 2 };
  let sum = 0, n = 0;
  for (const position of POSITIONS) for (const id of program.depthChart[position].slice(0, starters[position] ?? 0)) {
    const p = playersById.get(id);
    if (p) { sum += p.ratings.overall; n++; }
  }
  return n ? sum / n : 0;
}

/** One generated freshman for a program at a position: the placeholder for a recruiting class until recruiting exists. */
export function generateFreshman(rng: Rng, ids: IdMinter, program: Program, position: Position, taken: Set<string>, walkOn = false): CollegePlayer {
  const draft = { ...generatedDraft(rng, program as unknown as ProgramIdentity, position, taken, walkOn), classYear: 'FR' as ClassYear };
  // Stars relative to what a program of this standing usually signs.
  const usual = 2.0 + 1.6 * ((program.prestige - 25) / 70);
  return toPlayer(rng, ids, program as unknown as ProgramIdentity, draft, usual, walkOn);
}

/** A signed recruit becomes a freshman, with the same id and the ratings his talent always implied. */
export function freshmanFromRecruit(rng: Rng, programId: string, recruit: Recruit, ratings: PlayerRatings): CollegePlayer {
  return withRandom(rng, () => {
    const personality = rollPersonality();
    return {
      id: recruit.id, firstName: recruit.firstName, lastName: recruit.lastName, position: recruit.position,
      age: 18, ratings, potential: recruit.potential, teamId: programId, classYear: 'FR' as ClassYear, seasonsPlayed: 0,
      homeState: recruit.homeState, stars: recruit.stars, recruitRank: recruit.rank, injury: null,
      mood: 60 + Math.floor(Math.random() * 30), personality, discipline: generateDisciplineRating(personality),
      height: recruit.height, weight: recruit.weight, real: false,
    };
  });
}
