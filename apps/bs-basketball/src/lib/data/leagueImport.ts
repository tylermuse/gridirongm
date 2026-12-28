/**
 * Import a BBGM/ZenGM-format basketball league JSON and convert it into BS
 * Hoops domain objects, mirroring the football app's `convertFbgmLeague`
 * (src/lib/data/leagueImport.ts).
 *
 * The source file is BBGM-native: combo positions (G/GF/F/FC), 15 BBGM rating
 * keys (no stored overall — BBGM computes it), `contract.amount` in thousands
 * of dollars, `ratings` as a season-history array. All of that is normalized
 * here. `convertBbgmLeague` is pure (no I/O) so it's unit-testable; the URL
 * loader is a thin fetch wrapper around it.
 *
 * v1 scope: skip `disabled` teams (tid ≥ 30) and the retired (-3) / draft-pool
 * (-2) player buckets. tid 0–29 → on a team; tid -1 → free agent pool.
 */

import {
  computeOverall,
  emptyBasketballStats,
  shotCreationWeight,
  SHOT_CREATION_SKILLS,
  type BasketballPlayer,
  type BasketballTeam,
  type BasketballRatings,
  type BasketballPosition,
} from '@bs/sport-basketball';
import type { PlayerId, TeamId } from '@bs/core/adapter';
import { HOOPS_LEAGUE_TEAMS, type BasketballTeamTemplate } from './teams';
import { consensus2026Rank, consensus2026Value } from './draft2026';
import { makeBasketballTeam } from '../league/createLeague';
import { realHeadCoachesFromFile, type RealHeadCoachEntry } from '../coaching/realHeadCoaches';

// ===========================================================================
// Source schema (loose — input is untrusted JSON)
// ===========================================================================

export interface BbgmRatingSeason {
  season?: number;
  hgt: number; stre: number; spd: number; jmp: number; endu: number;
  ins: number; dnk: number; ft: number; fg: number; tp: number;
  diq: number; oiq: number; drb: number; pss: number; reb: number;
}

interface BbgmPlayer {
  tid: number;
  name?: string;
  firstName?: string;
  lastName?: string;
  pos?: string;
  hgt?: number; // inches
  weight?: number;
  born?: { year?: number; loc?: string };
  contract?: { amount?: number; exp?: number };
  draft?: { year?: number; round?: number; pick?: number; tid?: number };
  injury?: { type?: string; gamesRemaining?: number };
  college?: string;
  imgURL?: string;
  ratings?: BbgmRatingSeason[] | BbgmRatingSeason;
}

interface BbgmTeam {
  tid: number;
  abbrev?: string;
  region?: string;
  name?: string;
  colors?: string[];
  imgURL?: string;
  disabled?: boolean;
  seasons?: { season?: number; won?: number; lost?: number }[];
}

interface BbgmDraftPick {
  tid: number;        // current owner
  originalTid: number; // team whose pick this originally was
  round: number;
  pick: number;
  season: number;
}

/** Remaining regular-season game (BBGM `schedule`). `date` is our extension. */
interface BbgmScheduledGame {
  day?: number;
  date?: string;
  homeTid: number;
  awayTid: number;
}

/** Completed real game (BS-only `bsRealResults`, BBGM game shape). Only the
 *  score is read; teams[0] is home. */
interface BbgmGame {
  day?: number;
  date?: string;
  playoffs?: boolean;
  teams: { tid: number; pts: number }[];
}

export interface BbgmLeagueFile {
  startingSeason?: number;
  version?: number;
  players: BbgmPlayer[];
  teams: BbgmTeam[];
  draftPicks?: BbgmDraftPick[];
  schedule?: BbgmScheduledGame[];
  bsRealResults?: BbgmGame[];
  /** BS-only: the real current head coach per team, keyed by the file's team
   *  abbreviation (written weekly by scripts/weekly_roster_update.py). */
  bsCoaches?: Record<string, RealHeadCoachEntry>;
  gameAttributes?: Array<{ key: string; value: unknown }> | Record<string, unknown>;
}

/** A traded pick's ownership (our team ids), for the current draft AND future
 *  years. The slot order isn't in the file (resolved by lottery), so the draft
 *  system seeds the order; this conveys who owns each original team's pick. */
export interface ImportedPickOwnership {
  /** The draft season this pick is for (current or future). */
  season: number;
  round: number;
  originalTeamId: TeamId;
  ownerTeamId: TeamId;
}

export interface ImportedHoopsLeague {
  season: number;
  teams: BasketballTeam[];
  players: Record<PlayerId, BasketballPlayer>;
  /** Players with tid -1 — real veterans who populate the FA pool. */
  freeAgentIds: PlayerId[];
  /** The upcoming draft's prospect class (in `players`, unrostered). */
  draftProspectIds: PlayerId[];
  /** Pick ownership for the upcoming draft (real traded picks from the file). */
  draftPickOwnership: ImportedPickOwnership[];
  /** Draft order (our team ids, worst-first) from the most recent completed
   *  season's reverse standings — the real basis for the upcoming draft. */
  draftOrderTeamIds: TeamId[];
  /** True when the file is a POST-draft snapshot (BBGM phase ≥ RESIGN_PLAYERS):
   *  rookies are already on their teams, so the importer skips the inaugural
   *  draft and starts the league at the re-sign step. Any leftover undrafted
   *  prospects fall to free agency. */
  draftComplete: boolean;
  /** Set when the file is a mid-season snapshot (BBGM regular-season phase with
   *  a schedule): the real results so far and the remaining real schedule, so
   *  the league opens on the next game day instead of the offseason. */
  seasonInProgress: ImportedSeasonInProgress | null;
  /** Real head coaches keyed by our team id, when the file carries `bsCoaches`. */
  realHeadCoaches: Record<TeamId, RealHeadCoachEntry> | null;
}

export interface ImportedSeasonGame {
  day: number;
  /** ISO date (YYYY-MM-DD) when the file has it. */
  date: string | null;
  homeTeamId: TeamId;
  awayTeamId: TeamId;
  /** Final score for games already played; null for upcoming games. */
  finalScore: { home: number; away: number } | null;
}

export interface ImportedSeasonInProgress {
  games: ImportedSeasonGame[];
}

// ===========================================================================
// Constants
// ===========================================================================

/** BS Hoops rookie-minimum floor for imported salaries (matches
 *  capRules.LEAGUE_MINIMUM_SALARY, in $). */
const LEAGUE_MINIMUM_SALARY = 1_350_000;

const STARTER_POSITIONS: BasketballPosition[] = ['PG', 'SG', 'SF', 'PF', 'C'];
const POS_INDEX: Record<BasketballPosition, number> = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };

/**
 * BBGM team abbreviation → BS Hoops template abbreviation. BBGM uses standard
 * NBA abbrevs (with a couple of historical variants like BRK/CHO/PHO); the BS
 * Hoops parody set uses its own (CHW/CLR/NYE/…). Mapping is by real-NBA
 * identity, which lets us inherit the correct conference/division slot from the
 * template while carrying BBGM's real region/name/colors for display.
 */
const BBGM_TO_HOOPS_ABBREV: Record<string, string> = {
  ATL: 'ATL', BOS: 'BOS', BKN: 'BKN', BRK: 'BKN', CHA: 'CHA', CHO: 'CHA',
  CHI: 'CHW', CLE: 'CLR', DAL: 'DAL', DEN: 'DEN', DET: 'DET', GSW: 'GSW',
  HOU: 'HOO', IND: 'IND', LAC: 'LAS', LAL: 'LSH', MEM: 'MEM', MIA: 'MIH',
  MIL: 'MIL', MIN: 'MIN', NOP: 'NOB', NYK: 'NYE', OKC: 'OKC', ORL: 'ORS',
  PHI: 'PHL', PHX: 'PHX', PHO: 'PHX', POR: 'POR', SAC: 'SAC', SAS: 'SA',
  TOR: 'TOR', UTA: 'UTA', WAS: 'WAS',
};

const TEMPLATE_BY_ABBREV: Record<string, BasketballTeamTemplate> =
  Object.fromEntries(HOOPS_LEAGUE_TEAMS.map(t => [t.abbreviation, t]));

// ===========================================================================
// Small helpers
// ===========================================================================

function clamp(n: number, lo = 0, hi = 100): number {
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

/** WCAG-ish relative luminance for a #rrggbb hex (0 dark – 1 light). */
function colorLuminance(hex: string): number {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return 0.5;
  const r = parseInt(m[1].slice(0, 2), 16) / 255;
  const g = parseInt(m[1].slice(2, 4), 16) / 255;
  const b = parseInt(m[1].slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Pick visible primary/secondary colors, mirroring football's guard: if the
 *  primary is near-white and the secondary isn't, swap them; if both are
 *  near-white, fall back to the parody template's palette. */
function guardColors(
  colors: string[] | undefined,
  template: BasketballTeamTemplate,
): { primary: string; secondary: string } {
  const primary = colors?.[0] ?? template.primaryColor;
  const secondary = colors?.[1] ?? template.secondaryColor;
  const pLight = colorLuminance(primary) > 0.85;
  const sLight = colorLuminance(secondary) > 0.85;
  if (pLight && sLight) return { primary: template.primaryColor, secondary: template.secondaryColor };
  if (pLight && !sLight) return { primary: secondary, secondary: primary };
  return { primary, secondary };
}

function latestRatings(p: BbgmPlayer): BbgmRatingSeason | null {
  const r = p.ratings;
  if (!r) return null;
  if (Array.isArray(r)) return r.length ? r[r.length - 1] : null;
  return r;
}

function normalizeGameAttributes(
  ga: BbgmLeagueFile['gameAttributes'],
): Record<string, unknown> {
  if (Array.isArray(ga)) return Object.fromEntries(ga.map(x => [x.key, x.value]));
  return ga ?? {};
}

function splitName(p: BbgmPlayer): { firstName: string; lastName: string } {
  if (p.firstName || p.lastName) {
    return { firstName: p.firstName ?? '', lastName: p.lastName ?? '' };
  }
  const parts = (p.name ?? 'Unknown Player').trim().split(/\s+/);
  return { firstName: parts[0] ?? 'Unknown', lastName: parts.slice(1).join(' ') || (parts[0] ?? 'Player') };
}

// ===========================================================================
// Position mapping (BBGM combo → BS Hoops PG/SG/SF/PF/C)
// ===========================================================================

/** 6'11" — the height at which an unrostered "FC" reads as a center. */
const FC_CENTER_MIN_HEIGHT = 83;

/** BBGM three-point rating at which a listed "C" is a floor-spacing big who can
 *  also play power forward (Holmgren, Porzingis, Towns, Turner, Lopez…). */
const STRETCH_BIG_MIN_TP = 45;

/**
 * Where a BBGM "FC" (a power forward who can also play center) lines up.
 *
 * On a team, the deciding signal is the real team's other bigs (`asCenter`,
 * resolved per roster in convertBbgmLeague): if the file already lists a true
 * "C" on that roster, the FC is the team's power forward (C as his secondary);
 * only on a roster with no listed C does its most center-like FC play C.
 * Mapping every FC with `ins >= tp` to C used to turn 26 of the file's 37 FCs
 * (Mobley, Siakam, Jaren Jackson Jr., Portis…) into centers stuck behind their
 * team's real starting C: one starting C slot per team, so 80+ "centers" rode
 * the bench, read as Angry at import and filed the first wave of trade requests.
 *
 * Without a team (free agents, draft prospects; `asCenter` undefined) the
 * profile decides: a 6'11"+ big whose interior game outweighs his perimeter
 * game is a center, everyone else a power forward.
 */
function mapFcPosition(
  r: BbgmRatingSeason,
  heightInches: number,
  asCenter: boolean | undefined,
): { primary: BasketballPosition; secondary: BasketballPosition } {
  const center = asCenter ?? (heightInches >= FC_CENTER_MIN_HEIGHT && r.ins + r.reb >= r.tp + r.drb);
  return center ? { primary: 'C', secondary: 'PF' } : { primary: 'PF', secondary: 'C' };
}

/** Deterministic combo → position with a ratings tiebreak, plus the runner-up
 *  as a secondary position when the combo implies two. `fcAsCenter` says
 *  whether an "FC" plays center on his team (undefined when he has no team). */
function mapPosition(
  pos: string | undefined,
  r: BbgmRatingSeason,
  heightInches = 78,
  fcAsCenter?: boolean,
): { primary: BasketballPosition; secondary?: BasketballPosition } {
  const p = (pos ?? '').toUpperCase();
  switch (p) {
    case 'PG': return { primary: 'PG' };
    case 'SG': return { primary: 'SG' };
    case 'SF': return { primary: 'SF' };
    case 'PF': return { primary: 'PF' };
    case 'C':
      // A stretch big also plays PF, which lets the lineup start him beside his
      // team's center instead of benching him behind it (lineupModel).
      return r.tp >= STRETCH_BIG_MIN_TP ? { primary: 'C', secondary: 'PF' } : { primary: 'C' };
    case 'G':
      // Playmaking lean → PG, scoring lean → SG.
      return r.pss >= r.drb && r.pss >= r.tp
        ? { primary: 'PG', secondary: 'SG' }
        : { primary: 'SG', secondary: 'PG' };
    case 'GF':
      return { primary: 'SF', secondary: 'SG' };
    case 'F':
      // Interior/rebounding lean → PF, else wing SF.
      return r.ins + r.reb >= r.tp + r.drb
        ? { primary: 'PF', secondary: 'SF' }
        : { primary: 'SF', secondary: 'PF' };
    case 'FC':
      return mapFcPosition(r, heightInches, fcAsCenter);
    default:
      return { primary: 'SF' };
  }
}

/** Guarantee each team carries ≥1 of every position — the sim crashes on a
 *  position with no eligible player. Reassigns the closest combo-position
 *  player (preferring a secondary match, then an adjacent surplus position). */
function ensurePositionCoverage(teamPlayers: BasketballPlayer[]): void {
  const counts = (): Record<BasketballPosition, number> => {
    const c: Record<BasketballPosition, number> = { PG: 0, SG: 0, SF: 0, PF: 0, C: 0 };
    for (const p of teamPlayers) c[p.sportData.position]++;
    return c;
  };

  for (const pos of STARTER_POSITIONS) {
    let c = counts();
    if (c[pos] >= 1) continue;

    // 1. A player whose secondary already is this position (and whose primary
    //    has cover to spare).
    let cand = teamPlayers.find(p => p.sportData.secondaryPosition === pos && c[p.sportData.position] >= 2);
    // 2. Otherwise pull from the nearest position that has a surplus, lowest OVR first.
    if (!cand) {
      const surplus = teamPlayers
        .filter(p => c[p.sportData.position] >= 2)
        .sort((a, b) =>
          (Math.abs(POS_INDEX[a.sportData.position] - POS_INDEX[pos]) -
            Math.abs(POS_INDEX[b.sportData.position] - POS_INDEX[pos])) ||
          (a.ratings.overall - b.ratings.overall));
      cand = surplus[0];
    }
    // 3. Last resort: the lowest-OVR player on the roster.
    if (!cand) cand = [...teamPlayers].sort((a, b) => a.ratings.overall - b.ratings.overall)[0];
    if (cand) {
      cand.sportData = { ...cand.sportData, secondaryPosition: cand.sportData.position, position: pos };
      // Overall is position-weighted — re-solve the attributes for the new slot
      // so the player keeps the overall he was imported at and it stays
      // consistent with the attributes (the aging pass recomputes it too).
      cand.ratings = calibrateToTarget(cand.ratings, pos, cand.ratings.overall);
      c = counts();
    }
  }
}

// ===========================================================================
// Ratings mapping (BBGM 15 → BasketballRatings 20)
// ===========================================================================

function mapRatings(
  r: BbgmRatingSeason,
  heightInches: number,
  primary: BasketballPosition,
  calibrate = true,
): BasketballRatings {
  const guard = primary === 'PG' || primary === 'SG';
  const big = primary === 'C' || primary === 'PF';
  // 0–100 scale of how tall the player is (6'6" → 6'11" maps across the range).
  const heightScaled = clamp(((heightInches - 66) / (91 - 66)) * 100);

  const ratings: BasketballRatings = {
    overall: 0, // computed below
    height: heightInches,
    wingspan: heightInches + (big ? 4 : 2),
    speed: clamp(r.spd),
    strength: clamp(r.stre),
    vertical: clamp(r.jmp),
    threePoint: clamp(r.tp),
    midRange: clamp(r.fg),
    finishing: clamp(0.6 * r.dnk + 0.4 * r.ins),
    freeThrow: clamp(r.ft),
    postScoring: clamp(r.ins),
    handles: clamp(r.drb),
    passing: clamp(r.pss),
    // BBGM folds all defense into diq — split it back out.
    perimeterDefense: clamp(r.diq * (guard ? 1.05 : 0.92)),
    interiorDefense: clamp(0.6 * r.diq + 0.4 * r.ins),
    rebounding: clamp(r.reb),
    steal: clamp(0.7 * r.diq + 0.3 * r.spd),
    block: clamp(0.5 * r.diq + 0.3 * heightScaled + 0.2 * r.jmp),
    basketballIQ: clamp(r.oiq),
    intangibles: clamp(0.5 * r.oiq + 0.5 * r.diq),
  };
  ratings.overall = computeOverall(ratings, primary);
  // Veterans are calibrated to the overall the source file itself implies;
  // draft prospects stay raw here (the caller lifts them partway).
  return calibrate ? calibrateToTarget(ratings, primary, nbaTargetOverall(bbgmOverall(r))) : ratings;
}

// ---------------------------------------------------------------------------
// NBA-realistic overall calibration
// ---------------------------------------------------------------------------
//
// A player's overall comes from the source file's own overall (BBGM's formula,
// which is position-neutral), mapped onto the BS Hoops 40–99 scale. It used to
// come from computeOverall on the mapped attributes, but that position-weighted
// average rewards whatever a position's archetype already has: every rim-running
// center scores high on rebounding / interior D / finishing, so Mitchell
// Robinson landed level with Jayson Tatum and above most All-NBA guards.
//
// The target is reached by shifting each player's *skill* attributes (not
// height/wingspan) by a single additive delta, solved so computeOverall lands
// on it. Moving the attributes — rather than just the overall number — means
// the calibration survives the offseason aging pass, which recomputes overall
// from attributes (developmentSystem.approximateOverall, same weighted formula).

/** BBGM's basketball overall (ovr.basketball.ts): a regression on the 15
 *  ratings plus its top/bottom-end fudge. Position-neutral. Typical real-NBA
 *  file: MVP ~75, All-Star ~66, starter ~56, median ~49, end of bench ~35. */
export function bbgmOverall(r: BbgmRatingSeason): number {
  const predicted = 48.5
    + 0.159 * (r.hgt - 47.5) + 0.0777 * (r.stre - 50.2) + 0.123 * (r.spd - 50.8)
    + 0.051 * (r.jmp - 48.7) + 0.0632 * (r.endu - 39.9) + 0.0126 * (r.ins - 42.4)
    + 0.0286 * (r.dnk - 49.5) + 0.0202 * (r.ft - 47.0) + 0.0726 * (r.tp - 47.1)
    + 0.133 * (r.oiq - 46.8) + 0.159 * (r.diq - 46.7) + 0.059 * (r.drb - 54.8)
    + 0.062 * (r.pss - 51.3) + 0.01 * (r.fg - 47.0) + 0.01 * (r.reb - 51.4);
  const fudge = predicted >= 68 ? 8
    : predicted >= 50 ? 4 + (predicted - 50) * (4 / 18)
    : predicted >= 42 ? -5 + (predicted - 42) * (9 / 8)
    : -5;
  return predicted + fudge;
}

/** Skill ratings that feed computeOverall (everything except height/wingspan/overall). */
const OVR_SKILL_KEYS: (keyof BasketballRatings)[] = [
  'speed', 'strength', 'vertical',
  'threePoint', 'midRange', 'finishing', 'freeThrow', 'postScoring',
  'handles', 'passing',
  'perimeterDefense', 'interiorDefense', 'rebounding', 'steal', 'block',
  'basketballIQ', 'intangibles',
];

/** BBGM overall → BS Hoops overall. Piecewise-linear and monotonic, so the
 *  file's ordering is preserved. Tuned to keep the league's shape where it was
 *  (bench low-60s, median ~71, ~35 players at 85+) while spreading the top:
 *  the best player in a real file lands ~97 and each BBGM point above
 *  All-Star level is worth more than one below it. */
function nbaTargetOverall(bbgmOvr: number): number {
  const v = bbgmOvr <= 49 ? 71 - 0.55 * (49 - bbgmOvr)
    : bbgmOvr <= 62 ? 71 + 0.75 * (bbgmOvr - 49)
    : 80.75 + 1.25 * (bbgmOvr - 62);
  return clamp(Math.round(v), 40, 99);
}

/** The un-calibrated level that an NBA-scale overall corresponds to — where a
 *  raw teenager sits before development (inverse of the old 0.92·raw + 25). */
function rawLevelFor(nbaOverall: number): number {
  return (nbaOverall - 25) / 0.92;
}

/** The most an imported player's shot-creation weight (shotCreationWeight, the
 *  number the sim shares a lineup's shots by) may sit above his overall.
 *
 *  The uniform shift in calibrateToTarget is large (+21 for the median rostered
 *  player of the 2026 file, +36 to +44 for its four best), and the file's skills
 *  sit on different scales, so it pins mid-range, finishing, post play and IQ at
 *  100 for the stars and leaves three-point shooting and handles as the only
 *  shot-creation skills that still tell players apart. The best players lose
 *  their edge at that ceiling: none of the file's 90+ players gets more than 5
 *  or so above his overall. A shooter or ball-handler in the mid-80s had room
 *  to run 10 or 11 above his, which gave him one of the league's highest
 *  weights and a top-five scoring average. This holds everyone to the lead the
 *  ceiling already allows the best. */
const MAX_SHOT_CREATION_LEAD = 5;

const SHOT_CREATION_KEYS = new Set<keyof BasketballRatings>(SHOT_CREATION_SKILLS);

/** Shift every skill key by a uniform delta so the recomputed overall hits
 *  `target`. computeOverall is monotonic in the shift, so bisect for the delta.
 *  A player whose shot-creation weight then leads his overall by more than
 *  MAX_SHOT_CREATION_LEAD is re-solved by holdShotCreationToOverall. */
function calibrateToTarget(
  base: BasketballRatings,
  position: BasketballPosition,
  target: number,
): BasketballRatings {
  const overallAtDelta = (d: number): number => {
    const probe = { ...base };
    for (const k of OVR_SKILL_KEYS) probe[k] = clamp(base[k] + d);
    return computeOverall(probe, position);
  };

  let lo = -60, hi = 60;
  for (let i = 0; i < 17; i++) {
    const mid = (lo + hi) / 2;
    if (overallAtDelta(mid) < target) lo = mid; else hi = mid;
  }
  const delta = (lo + hi) / 2;

  const out = { ...base };
  for (const k of OVR_SKILL_KEYS) out[k] = clamp(base[k] + delta);
  out.overall = computeOverall(out, position);
  if (shotCreationWeight(out) <= out.overall + MAX_SHOT_CREATION_LEAD) return out;
  return holdShotCreationToOverall(base, position, out.overall, delta);
}

/** Re-solve a player whose uniform shift (`delta`, which gave him `overall`)
 *  left his shot-creation weight more than MAX_SHOT_CREATION_LEAD above that
 *  overall. His six shot-creation skills take a smaller shift, the largest
 *  that stays on the line, and his other skills take a larger one, the
 *  smallest that brings him back to the same overall. So the overall he
 *  imports at does not change, only the mix behind it.
 *
 *  His free-throw rating does neither: it stays where the uniform shift put
 *  it. It is no part of creating shots, so there is nothing to trim, and it is
 *  the one rating that reads straight off a stat line as a percentage, so
 *  raising it to make up his overall would show (a 98 for an 85% shooter).
 *
 *  Ratings are whole numbers, so both shifts move a whole point at a time from
 *  the uniform one. They start from the same ratings it did, so a skill the
 *  file has far ahead of the rest (one the uniform shift pinned at 100) is the
 *  last to give ground. */
function holdShotCreationToOverall(
  base: BasketballRatings,
  position: BasketballPosition,
  overall: number,
  delta: number,
): BasketballRatings {
  const withShifts = (shot: number, rest: number): BasketballRatings => {
    const r = { ...base };
    for (const k of OVR_SKILL_KEYS) {
      const shift = SHOT_CREATION_KEYS.has(k) ? shot : k === 'freeThrow' ? delta : rest;
      r[k] = clamp(base[k] + shift);
    }
    return r;
  };
  const ceiling = overall + MAX_SHOT_CREATION_LEAD;

  // Down a point at a time until the weight is on the line. Every skill is 0
  // by a shift of -100, so this ends.
  let shot = delta - 1;
  while (shot > -100 && shotCreationWeight(withShifts(shot, delta)) > ceiling) shot -= 1;

  // Up a point at a time until the overall is back. Every skill that moves is
  // 100 by a shift of +100: an overall still short there is one nothing can lift.
  let rest = delta;
  while (rest < 100 && computeOverall(withShifts(shot, rest), position) < overall) rest += 1;

  const out = withShifts(shot, rest);
  out.overall = computeOverall(out, position);
  return out;
}

/** How far an imported prospect's CURRENT overall is lifted from its raw value
 *  toward its NBA ceiling. 0 = raw teenager (buried on the bench → ~5 PPG),
 *  1 = a finished pro. ~0.6 makes top picks rotation-capable in year one while
 *  keeping real upside in their potential (BUG-10 follow-up for imported leagues). */
const PROSPECT_CURRENT_LIFT = 0.6;

// ===========================================================================
// Player conversion
// ===========================================================================

function starTierFor(overall: number): BasketballPlayer['sportData']['starTier'] {
  if (overall >= 85) return 'superstar';
  if (overall >= 78) return 'star';
  if (overall >= 70) return 'starter';
  if (overall >= 62) return 'role';
  return 'bench';
}

function buildContract(
  bbgm: BbgmPlayer['contract'],
  season: number,
): BasketballPlayer['contract'] {
  const amountK = bbgm?.amount ?? 0;
  const baseSalary = Math.max(LEAGUE_MINIMUM_SALARY, Math.round((amountK * 1000) / 100_000) * 100_000);
  const yearsLeft = Math.max(1, (bbgm?.exp ?? season + 1) - season);
  return {
    years: Array.from({ length: yearsLeft }, (_, i) => ({
      season: season + i,
      baseSalary,
      proratedBonus: 0,
      guaranteed: true,
    })),
    signedSeason: season,
    guaranteedAtSigning: baseSalary * yearsLeft,
    modifications: [],
    sportData: {},
  };
}

function convertPlayer(
  bbgm: BbgmPlayer,
  index: number,
  season: number,
  teamId: TeamId | null,
  rosterIndex: number,
  isProspect = false,
  fcAsCenter?: boolean,
): BasketballPlayer | null {
  const r = latestRatings(bbgm);
  if (!r) return null;

  const heightInches = bbgm.hgt && bbgm.hgt > 30 ? bbgm.hgt : 78; // sane default 6'6"
  const { primary, secondary } = mapPosition(bbgm.pos, r, heightInches, fcAsCenter);
  // Prospects stay raw (no NBA calibration) so they read like real draftees —
  // a low current overall with the upside carried in potential, not inflated
  // into 80-OVR veterans.
  let ratings = mapRatings(r, heightInches, primary, !isProspect);
  // A prospect's raw overall is its un-calibrated teenage level; its NBA ceiling
  // (where calibration would put it) becomes the potential. Lift the CURRENT
  // overall partway to that ceiling so top picks crack rotations instead of
  // sitting at ~50 OVR and getting buried (BUG-10 follow-up, imported leagues).
  const prospectCeiling = nbaTargetOverall(bbgmOverall(r));
  if (isProspect) {
    const rawOverall = rawLevelFor(prospectCeiling);
    const currentTarget = Math.round(rawOverall + PROSPECT_CURRENT_LIFT * (prospectCeiling - rawOverall));
    ratings = calibrateToTarget(ratings, primary, currentTarget);
  }
  const overall = ratings.overall;

  const { firstName, lastName } = splitName(bbgm);
  const bornYear = bbgm.born?.year ?? season - 25;
  const age = Math.max(18, season - bornYear);
  const draftYear = bbgm.draft?.year ?? season;
  const yearsInLeague = Math.max(0, season - draftYear);

  const isFreeAgent = teamId === null;
  const contract = isFreeAgent ? null : buildContract(bbgm.contract, season);
  const yearsLeft = contract ? contract.years.length : 0;

  const injury = (() => {
    const t = bbgm.injury?.type;
    const games = bbgm.injury?.gamesRemaining ?? 0;
    if (!t || t === 'Healthy' || games <= 0) return null;
    return {
      type: t,
      weeksOut: Math.max(1, Math.round(games / 3)),
      severity: 'minor' as const,
      occurredDate: `${season}-10-01`,
      playingThrough: false,
    };
  })();

  // Younger players get headroom; veterans cap near their current overall. The
  // youngest (≤20) get extra ceiling so a 19-20-yo blue-chipper projects as a
  // budding star, not a finished mid-rotation piece (TUNE-1: Cooper Flagg). The
  // development potential-pull then trends them up toward it.
  const youthBump = age <= 20 ? 12 : age <= 21 ? 8 : age <= 23 ? 5 : age <= 25 ? 2 : 0;
  // Prospects carry their NBA projection as a *ceiling* (the calibrated target
  // they'd reach if they hit), so a raw current OVR still has real draft upside.
  const potential = isProspect
    ? clamp(Math.max(prospectCeiling + 6, overall + youthBump + 6), overall + 6, 99)
    : clamp(overall + youthBump, overall, 99);
  const trajectory: BasketballPlayer['development']['currentTrajectory'] =
    age <= 24 ? 'rising' : age <= 29 ? 'plateau' : 'declining';

  return {
    id: `player-${index}` as PlayerId,
    firstName,
    lastName,
    birthDate: `${bornYear}-06-01`,
    age,
    nationality: 'USA',
    kind: 'standard',
    ratings,
    seasonStats: emptyBasketballStats(),
    careerStats: emptyBasketballStats(),
    contract,
    rosterSlot: teamId ? { teamId, bucket: 'active', index: rosterIndex } : null,
    injury,
    development: {
      potential,
      currentTrajectory: trajectory,
      seasonsAtCurrentTrajectory: 1,
    },
    sportData: {
      position: primary,
      ...(secondary ? { secondaryPosition: secondary } : {}),
      starTier: starTierFor(overall),
      yearsInLeague,
      birdRights: yearsLeft >= 2 ? 'full' : 'none',
      isTwoWay: false,
      shootingHand: 'right',
      // Carry BBGM/ZenGM's `imgURL` through to the player avatar. Generated
      // players (drafted in-sim) never set this; PlayerAvatar falls back to
      // initials when absent. BUG-31.
      ...(bbgm.imgURL ? { photoUrl: bbgm.imgURL } : {}),
      // Prospects are stamped when drafted; rostered imports record how they
      // arrived — by their real BBGM draft slot if known, else "initial".
      ...(isProspect
        ? {}
        : bbgm.draft && (bbgm.draft.round ?? 0) > 0
          ? { acquiredVia: 'draft' as const, acquiredSeason: draftYear, draftRound: bbgm.draft.round, draftPick: ((bbgm.draft.round ?? 1) - 1) * 30 + (bbgm.draft.pick ?? 0), draftYear }
          : { acquiredVia: 'initial' as const, acquiredSeason: season }),
    },
  };
}

// ===========================================================================
// Main conversion (pure)
// ===========================================================================

export function convertBbgmLeague(file: BbgmLeagueFile): ImportedHoopsLeague {
  if (!file || !Array.isArray(file.teams) || !Array.isArray(file.players)) {
    throw new Error('Not a BBGM league file — missing teams/players arrays.');
  }
  const ga = normalizeGameAttributes(file.gameAttributes);
  const fileSeason =
    (typeof ga.season === 'number' ? ga.season : undefined) ??
    file.startingSeason ??
    2026;
  // BBGM names a season by the year it ENDS (2026-27 = 2027); BS Hoops by the
  // year it starts. Offseason/draft files already line up (the 2026 draft and
  // re-sign phases lead into Hoops season 2026), but a regular-season file
  // (phase 1 = REGULAR_SEASON, 2 = AFTER_TRADE_DEADLINE) is one year ahead.
  const inSeason =
    (ga.phase === 1 || ga.phase === 2) && Array.isArray(file.schedule) && file.schedule.length > 0;
  const season = inSeason ? fileSeason - 1 : fileSeason;

  // BBGM phase tells us where in the calendar the file sits. Phases ≥ 7
  // (RESIGN_PLAYERS) mean the draft for `season` has already happened, so the
  // rookies are on their teams and we must NOT run an inaugural draft on import.
  const PHASE_RESIGN_PLAYERS = 7;
  const draftComplete =
    typeof ga.phase === 'number' && ga.phase >= PHASE_RESIGN_PLAYERS;

  // --- Map BBGM teams (tid 0–29, non-disabled) onto BS Hoops template slots ---
  const teamMeta = new Map<number, { team: BasketballTeam; players: BasketballPlayer[] }>();
  for (const t of file.teams) {
    if (t.disabled) continue;
    if (typeof t.tid !== 'number' || t.tid < 0) continue;
    const hoopsAbbrev = t.abbrev ? BBGM_TO_HOOPS_ABBREV[t.abbrev.toUpperCase()] : undefined;
    const template = hoopsAbbrev ? TEMPLATE_BY_ABBREV[hoopsAbbrev] : undefined;
    if (!template) {
      throw new Error(`Could not map BBGM team "${t.abbrev ?? t.tid}" to a BS Hoops team.`);
    }
    const colors = guardColors(t.colors, template);
    const slugAbbrev = t.abbrev ?? hoopsAbbrev ?? `t${t.tid}`;
    const teamId = `team-${slugAbbrev.toLowerCase()}` as TeamId;
    const team = makeBasketballTeam({
      id: teamId,
      template: {
        city: t.region ?? template.city,
        name: t.name ?? template.name,
        abbreviation: t.abbrev ?? template.abbreviation,
        primaryColor: colors.primary,
        secondaryColor: colors.secondary,
        conference: template.conference,
        division: template.division,
      },
      playerIds: [],
      logoUrl: t.imgURL,
    });
    teamMeta.set(t.tid, { team, players: [] });
  }

  if (teamMeta.size !== 30) {
    throw new Error(`Expected 30 active teams in the BBGM file; mapped ${teamMeta.size}.`);
  }

  // Team context for "FC" players (see mapFcPosition): an FC plays PF on any
  // roster that already lists a true "C". On a roster that lists none, its most
  // center-like FC (tallest, then best interior + rebounding) is the center.
  const tidsListingCenter = new Set<number>();
  const centerFcByTid = new Map<number, number>(); // tid → file index of that FC
  const fcScore = (bp: BbgmPlayer): number => {
    const r = latestRatings(bp);
    return (bp.hgt ?? 0) * 1000 + (r ? r.ins + r.reb : 0);
  };
  file.players.forEach((bp, index) => {
    if (typeof bp.tid !== 'number') return;
    const pos = (bp.pos ?? '').toUpperCase();
    if (pos === 'C') tidsListingCenter.add(bp.tid);
    if (pos !== 'FC') return;
    const best = centerFcByTid.get(bp.tid);
    if (best === undefined || fcScore(bp) > fcScore(file.players[best])) centerFcByTid.set(bp.tid, index);
  });

  // --- Convert players, routing by tid ---
  const players: Record<PlayerId, BasketballPlayer> = {};
  const freeAgentIds: PlayerId[] = [];
  const draftProspectIds: PlayerId[] = [];

  file.players.forEach((bp, index) => {
    const tid = bp.tid;
    if (typeof tid !== 'number') return;
    if (tid === -3) return; // retired — dropped.

    if (tid === -2) {
      // Draft pool. Only this season's class becomes the upcoming draft;
      // future classes (2027+) are left out for v1.
      if (bp.draft?.year === season) {
        const pr = convertPlayer(bp, index, season, null, 0, true);
        if (pr) {
          // Lift consensus-class prospects to their real draft value, so the
          // big board matches reality (a raw teen's attributes otherwise rank
          // the #1 pick below role players).
          const rank = consensus2026Rank(`${pr.firstName} ${pr.lastName}`);
          if (rank) {
            const v = consensus2026Value(rank);
            pr.ratings.overall = Math.max(pr.ratings.overall, v.overall);
            pr.development.potential = Math.max(pr.development.potential, v.potential, pr.ratings.overall);
            pr.sportData.starTier = starTierFor(pr.ratings.overall);
            // Anchor the AI auto-pick to the consensus board (BUG-19) so the
            // draft follows the big board top-to-bottom instead of scrambling.
            pr.sportData.draftProjection = rank;
          }
          players[pr.id] = pr;
          draftProspectIds.push(pr.id);
        }
      }
      return;
    }

    if (tid === -1) {
      const fa = convertPlayer(bp, index, season, null, 0);
      if (!fa) return;
      players[fa.id] = fa;
      freeAgentIds.push(fa.id);
      return;
    }

    const meta = teamMeta.get(tid);
    if (!meta) return; // player on a disabled/unmapped team — drop.
    const rosterIndex = meta.players.length;
    const p = convertPlayer(
      bp, index, season, meta.team.id, rosterIndex, false,
      !tidsListingCenter.has(tid) && centerFcByTid.get(tid) === index,
    );
    if (!p) return;
    meta.players.push(p);
    players[p.id] = p;
  });

  // --- Finalize each team: position coverage + playerIds/buckets ---
  const teams: BasketballTeam[] = [];
  for (const { team, players: roster } of teamMeta.values()) {
    ensurePositionCoverage(roster);
    const ids = roster.map(p => p.id);
    teams.push({
      ...team,
      playerIds: ids,
      rosterBuckets: { ...team.rosterBuckets, active: ids },
    });
  }

  // --- Draft order from the most recent completed season's reverse standings ---
  // (worst record picks first — the real basis; the 2026 slot order isn't in the
  // file because the season that determines it hasn't been played).
  const recordByTid = new Map<number, number>(); // tid → win differential
  for (const t of file.teams) {
    if (typeof t.tid !== 'number' || t.tid < 0 || t.disabled) continue;
    const played = (t.seasons ?? []).filter(s => (s.won ?? 0) + (s.lost ?? 0) > 0);
    const last = played[played.length - 1];
    if (last) recordByTid.set(t.tid, (last.won ?? 0) - (last.lost ?? 0));
  }
  const draftOrderTeamIds: TeamId[] = [...teamMeta.entries()]
    .sort((a, b) => (recordByTid.get(a[0]) ?? 0) - (recordByTid.get(b[0]) ?? 0)) // worst diff first
    .map(([, meta]) => meta.team.id);

  // --- Pick ownership for the upcoming draft (real traded picks from file) ---
  const tidToTeamId = new Map<number, TeamId>();
  for (const [tid, meta] of teamMeta) tidToTeamId.set(tid, meta.team.id);
  const draftPickOwnership: ImportedPickOwnership[] = [];
  for (const dp of file.draftPicks ?? []) {
    // Capture the current draft AND all future-year traded picks — not just this
    // season's. Future obligations (e.g. a 2027 R1 already owned by another team)
    // were being dropped, so they reverted to the original team when that draft
    // arrived (BUG-9 in imported leagues).
    if ((dp.season ?? 0) < season) continue;
    const owner = tidToTeamId.get(dp.tid);
    const original = tidToTeamId.get(dp.originalTid);
    if (!owner || !original || owner === original) continue; // only record actual trades
    draftPickOwnership.push({ season: dp.season, round: dp.round, originalTeamId: original, ownerTeamId: owner });
  }

  // --- Mid-season snapshot: real results so far + the remaining schedule ---
  let seasonInProgress: ImportedSeasonInProgress | null = null;
  if (inSeason) {
    const games: ImportedSeasonGame[] = [];
    for (const g of file.bsRealResults ?? []) {
      if (g.playoffs || !Array.isArray(g.teams) || g.teams.length !== 2) continue;
      const home = tidToTeamId.get(g.teams[0].tid);
      const away = tidToTeamId.get(g.teams[1].tid);
      if (!home || !away || typeof g.day !== 'number') continue;
      games.push({ day: g.day, date: g.date ?? null, homeTeamId: home, awayTeamId: away, finalScore: { home: g.teams[0].pts, away: g.teams[1].pts } });
    }
    for (const g of file.schedule ?? []) {
      const home = tidToTeamId.get(g.homeTid);
      const away = tidToTeamId.get(g.awayTid);
      if (!home || !away || typeof g.day !== 'number') continue;
      games.push({ day: g.day, date: g.date ?? null, homeTeamId: home, awayTeamId: away, finalScore: null });
    }
    games.sort((a, b) => a.day - b.day);
    seasonInProgress = { games };
  }

  // --- Real head coaches (BS-only block), re-keyed from file abbrev to our team id ---
  let realHeadCoaches: Record<TeamId, RealHeadCoachEntry> | null = null;
  const fileCoaches = realHeadCoachesFromFile(file.bsCoaches);
  for (const t of file.teams) {
    const entry = t.abbrev ? fileCoaches[t.abbrev.toUpperCase()] : undefined;
    const teamId = tidToTeamId.get(t.tid);
    if (!entry || !teamId) continue;
    (realHeadCoaches ??= {})[teamId] = entry;
  }

  return { season, teams, players, freeAgentIds, draftProspectIds, draftPickOwnership, draftOrderTeamIds, draftComplete, seasonInProgress, realHeadCoaches };
}

// ===========================================================================
// URL loader (thin fetch wrapper)
// ===========================================================================

export async function loadHoopsLeagueFromUrl(url: string): Promise<ImportedHoopsLeague> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to load roster file: ${res.status}`);
  }
  const raw = (await res.json()) as BbgmLeagueFile;
  return convertBbgmLeague(raw);
}
