// Football-of-play types (positions, sub-position classifiers, ratings, stat
// lines, jersey ranges) live in @bs/sport-football, shared with BS College
// Football. They are re-exported here so every `@/types` import keeps working.
export * from '@bs/sport-football/types';
import { JERSEY_RANGES } from '@bs/sport-football/types';
import type {
  DefensiveScheme, GameResult, OffensiveScheme, PersonalityTrait, PlayerRatings, PlayerStats, Position, QBTier, SubPosition,
} from '@bs/sport-football/types';

/** NFL Passer Rating (scale 0-158.3). Pass attempts must be > 0. */
export function calcPasserRating(comp: number, att: number, yds: number, td: number, int: number): number {
  if (att === 0) return 0;
  const a = Math.min(2.375, Math.max(0, ((comp / att) - 0.3) * 5));
  const b = Math.min(2.375, Math.max(0, ((yds / att) - 3) * 0.25));
  const c = Math.min(2.375, Math.max(0, (td / att) * 20));
  const d = Math.min(2.375, Math.max(0, 2.375 - ((int / att) * 25)));
  return Math.round(((a + b + c + d) / 6) * 1000) / 10;
}

// Roster position caps aligned to real NFL 53-man construction:
//   OL typically 9-10, DL 8-10, LB 6-8, WR 5-6. Undersized DL/OL/LB caps
//   were starving the draft AI — imported rosters entered the draft
//   already at/above the old max (7 DL, 8 OL, 6 LB), so the draft AI's
//   "if count >= max, crush score" gate fired on every team and top DL
//   prospects lingered to late rounds.
export const ROSTER_LIMITS: Record<Position, { min: number; max: number }> = {
  QB: { min: 1, max: 3 },
  RB: { min: 2, max: 4 },
  WR: { min: 3, max: 6 },
  TE: { min: 1, max: 3 },
  OL: { min: 5, max: 10 },
  DL: { min: 4, max: 10 },
  LB: { min: 3, max: 8 },
  CB: { min: 3, max: 6 },
  S: { min: 2, max: 5 },
  K: { min: 1, max: 1 },
  P: { min: 1, max: 1 },
};

/** Auto-generated college career stats for draft prospect scouting */
export interface CollegeStats {
  /** Number of college seasons played */
  seasons: number;
  /** Total games played */
  gamesPlayed: number;
  // Offense
  passYards?: number;
  passTDs?: number;
  passINTs?: number;
  rushYards?: number;
  rushTDs?: number;
  recYards?: number;
  recTDs?: number;
  receptions?: number;
  // Defense
  tackles?: number;
  sacks?: number;
  interceptions?: number;
  forcedFumbles?: number;
  // Special
  fieldGoalPct?: number;
}

/** Per-year contract breakdown used for restructured contracts */
export interface ContractYear {
  baseSalary: number;      // Base salary for this year ($M)
  proratedBonus: number;   // Accumulated prorated signing bonus ($M), 0 by default
  isVoidYear: boolean;     // true = dummy year added for spreading proration
}

/** Log entry for a single contract restructure */
export interface ContractRestructure {
  season: number;          // When the restructure happened
  amountConverted: number; // How much base salary was converted to bonus
  voidYearsAdded: number;  // How many void years were added (0-3)
  proratedPerYear: number; // The per-year prorated charge created
}

export interface Contract {
  salary: number;
  yearsLeft: number;
  /** Total guaranteed money remaining on the contract (dead cap if released) */
  guaranteed: number;
  /** Original total years of the contract (for dead-cap proration) */
  totalYears?: number;
  /** Per-year breakdown — populated on first restructure, undefined for simple contracts */
  contractYears?: ContractYear[];
  /** Total void years added to this contract (max 3 lifetime) */
  voidYears?: number;
  /** History of all restructures on this contract */
  restructureHistory?: ContractRestructure[];
  /** Set true when signed during offseason — prevents first startNewSeason decrement */
  offseasonSigned?: boolean;
}

/** Shape for user-imported draft prospects (Import Draft Class feature). */
export interface ImportedProspect {
  firstName: string;
  lastName: string;
  position: Position;
  college?: string;
  age?: number;
  overall?: number;      // 40-99, defaults to random 55-80
  potential?: number;     // 40-99, defaults to overall + random 5-15
  /** Optional detailed ratings — if not provided, generated from overall. */
  ratings?: Partial<PlayerRatings>;
  // ── Only in a `bs-draft-class` file from BS College Football (src/lib/engine/draftClassFile.ts). All optional. ──
  /** The college game's export id for this player. */
  id?: string;
  /** 1 is the best prospect in the file. Kept as his projected rank. */
  rank?: number;
  subPosition?: string;
  classYear?: string;
  height?: string;
  weight?: number;
  collegeStats?: CollegeStats;
  awards?: { award: string; season: number }[];
  heismanWinner?: boolean;
  heismanFinalist?: boolean;
  personality?: string;
  discipline?: number;
  stars?: number;
  coachedByUser?: boolean;
}

/** What a prospect imported from BS College Football brings with him. Optional and absent on every other player, so
 *  it needs no SAVE_VERSION bump. */
export interface CollegeCareer {
  exportId?: string;
  /** He played for the program the user ran in the college game. */
  coachedByUser?: boolean;
  /** Stars as a high-school recruit. */
  stars?: number;
  classYear?: string;
  awards?: { award: string; season: number }[];
}

/** An open trade request ("trade me") a disgruntled player has filed — the
 *  football trade-request / refuse-to-play loop (Phase 1). Absent = content.
 *  Advanced once per simmed week by `refreshTradeRequests`, stored on the player
 *  so it persists on the normal save cadence and travels through trades. Kept
 *  deliberately SEPARATE from the contract `holdout` (a money dispute). Optional
 *  and defaulted-absent on read, so adding it needs no `SAVE_VERSION` bump. */
export interface TradeRequest {
  /** Escalation stage. Phase 1 ships `unhappy` (clock ticking) and `requested`
   *  (formally filed); `refusing` (refuse-to-play) is reserved for Phase 2. */
  stage: 'unhappy' | 'requested' | 'refusing';
  /** Week-of-season the current stage began — the escalation clock. */
  since: number;
  /** Week-of-season the formal request was filed (set on reaching `requested`). */
  requestedWeek?: number;
  /** Human-readable trigger, derived from the mood model. */
  reason: string;
  /** Season the request belongs to; cleared across a season rollover. */
  season: number;
}

export interface Player {
  id: string;
  firstName: string;
  lastName: string;
  position: Position;
  /** Detailed sub-position derived from ratings (Phase 1 — Apr 11 2026).
   *  Optional during the rollout to allow lazy backfill on existing saves. */
  subPosition?: SubPosition;
  /** User-pinned sub-position. When set (within the player's broad-position
   *  cluster), it overrides the ratings-derived classification and survives
   *  the load-time / roster-mutation backfill — see classifyTeamSubPositions.
   *  Undefined = no override (default; ratings decide). Launch scope: OT/OG. */
  subPositionOverride?: SubPosition;
  /** OL-specific slot assignment (LT/LG/C/RG/RT). Phase 2 of the depth-chart
   *  work — lets users assign a specific tackle to the LT slot vs the RT slot
   *  rather than treating all OTs as interchangeable. */
  olSlot?: 'LT' | 'LG' | 'C' | 'RG' | 'RT';
  age: number;
  experience: number;
  ratings: PlayerRatings;
  potential: number;
  /** Season-end OVR snapshots recorded each offseason before development runs. */
  ratingHistory: { season: number; overall: number }[];
  /** The season being played: regular-season games only. Playoff games,
   *  simmed or watched live, are not added (their box scores are in
   *  `schedule`). Seasons logged before that rule can include the playoff
   *  games the user watched. */
  stats: PlayerStats;
  /** Running career total of the same games; never below the seasons. */
  careerStats: PlayerStats;
  /** The part of this season's `stats` he put up for another club before joining his current one. Set when a league
   *  picks up the real season for a player whose real games were with a different team; cleared with `stats` at the
   *  new season. Team totals leave these yards out (teamOffense.ts). */
  priorTeamYards?: { passYards: number; rushYards: number };
  contract: Contract;
  teamId: string | null;
  draftYear: number | null;
  draftPick: number | null;
  retired: boolean;
  injury: { type: string; weeksLeft: number; part?: import('@/lib/engine/injuryHistory').BodyPart } | null;
  /** User opted to start this player despite an active injury. Accepts an OVR
   *  penalty and an elevated re-injury chance; only settable when weeksLeft ≤ 3. */
  playingThroughInjury?: boolean;
  /** Currently on Injured Reserve */
  onIR: boolean;
  /** Past injuries, newest last (capped). Optional: saves from before the
   *  log existed simply start with no history. */
  injuryLog?: import('@/lib/engine/injuryHistory').InjuryRecord[];
  /** Refusing to play over a grievance (engine/sitOuts.ts). Carries its own
   *  season and weeks, so a stale one is simply ignored. */
  sitOut?: import('@/lib/engine/sitOuts').SitOut;
  /** Projected draft rank (noisy media perception, set at draft class creation) */
  projectedRank?: number;
  /** Whether the player is holding out for a new contract */
  holdout?: boolean;
  /** BS Mode: personality trait affecting performance variance */
  personality?: PersonalityTrait;
  /** How this player was acquired by their current team (set once on first joining) */
  acquiredVia?: 'draft' | 'free-agency' | 'trade' | 'initial';
  /** Season when the player was acquired by their current team */
  acquiredSeason?: number;
  /** Scouting label assigned at draft (cosmetic flavor) */
  scoutingLabel?: string;
  /** Deterministic seed for scouting report generation (set at draft class creation) */
  scoutingSeed?: number;
  /** Draft prospect archetype — affects post-draft development.
   *  boom: late bloomer who can dramatically exceed expectations (potential jumps)
   *  bust: high-profile prospect who fails to develop (potential drops sharply)
   *  normal: standard development curve */
  draftProfile?: 'boom' | 'bust' | 'normal';
  /**
   * Player sentiment / mood (0-100).
   * Affected by: team winning, playing time (depth chart), contract satisfaction, team location.
   * Low sentiment → holdouts, locker room problems, unlikely to re-sign.
   */
  mood: number;
  /** Open trade request ("trade me") / refuse-to-play state. Absent = content.
   *  Advanced weekly by `refreshTradeRequests`; optional so old saves default it
   *  absent with no migration. Distinct from the contract `holdout` above. */
  tradeRequest?: TradeRequest;
  /** Season when the player last had their contract restructured (prevents repeat restructures) */
  lastRestructuredSeason?: number;
  /** Optional photo URL (populated from imported league files) */
  photoUrl?: string;
  /** A real person (imported from a real roster) we have no headshot for.
   *  PlayerAvatar shows initials instead of giving him a generated face. */
  realNoPhoto?: boolean;
  /** God Mode override: forces a custom seed for the auto-generated avatar.
   *  When set, PlayerAvatar uses this in place of `id` so users can re-roll
   *  a portrait they don't like. */
  portraitSeedOverride?: string;
  /** User-flagged "starred" draft prospect — keep tabs across the scouting
   *  window. Cleared when the player gets drafted (no longer a prospect).
   *  milkytoad 4/27 ask. */
  isStarred?: boolean;
  /** Combine measurables (40-yard dash, bench press, vertical jump) */
  combineStats?: { fortyYard: number; benchPress: number; verticalJump: number };
  /** College / university the player attended (flavor text for draft) */
  college?: string;
  /** Auto-generated college stats for draft scouting flavor */
  collegeStats?: CollegeStats;
  /** Set only on a prospect imported from a BS College Football draft class. */
  collegeCareer?: CollegeCareer;
  /** Heisman winner flag (top prospect in the class) */
  heismanWinner?: boolean;
  /** Heisman finalist flag (top ~3 offensive prospects in the class). The
   *  winner is also a finalist — check heismanWinner first when rendering. */
  heismanFinalist?: boolean;
  /** Height string e.g. "6'3\"" */
  height?: string;
  /** Weight in lbs */
  weight?: number;
  /** Round the player was drafted in */
  draftRound?: number;
  /** Team ID that originally drafted this player */
  draftTeamId?: string;
  /** Free agency priority — what matters most to this player in FA */
  faPriority?: 'money' | 'winning' | 'role' | 'loyalty';
  /** Stats from the previous completed season (for free agency display) */
  previousSeasonStats?: PlayerStats;
  /** Season-by-season stat history */
  seasonLog?: { season: number; teamId: string; stats: PlayerStats }[];
  /** Team the player finished the current season on. Stamped when the
   *  offseason begins and cleared at rollover, so the season log (and the
   *  records built from it) credits the team he played for rather than one
   *  he joined in free agency. Absent during the season and on older saves. */
  seasonTeamId?: string;
  /** Career awards earned */
  awards?: { award: string; season: number }[];
  /** Discipline rating (0-100). Low = more likely to get suspended. */
  discipline?: number;
  /** Active suspension: games remaining, reason, and fine amount */
  suspension?: { gamesLeft: number; reason: string; fine: number };
  /** Jersey number on the player's current team. Auto-assigned from the
   *  position's valid range on team join; kept across seasons unless the
   *  player changes teams or the new team has already retired that number. */
  jerseyNumber?: number;
  /** Season-week number (e.g., 7) when the player was placed on IR. Used to
   *  enforce the 3-week designated-to-return rule. */
  irPlacedWeek?: number;
}

/** Assign a jersey number to a player joining `takenNumbers` on a team with
 *  the given retired-number set. Returns the lowest valid unused number for
 *  the player's position, or 0 as a last-resort fallback if everything in
 *  the allowed ranges is taken (practically shouldn't happen — 30+ numbers
 *  per position vs 53-man roster). */
export function assignJerseyNumber(
  position: Position,
  takenNumbers: Set<number>,
  retiredNumbers: Set<number>,
): number {
  const ranges = JERSEY_RANGES[position] ?? [[0, 99]];
  for (const [lo, hi] of ranges) {
    for (let n = lo; n <= hi; n++) {
      if (takenNumbers.has(n) || retiredNumbers.has(n)) continue;
      return n;
    }
  }
  // Fallback: any unused 0-99 not retired
  for (let n = 0; n <= 99; n++) {
    if (!takenNumbers.has(n) && !retiredNumbers.has(n)) return n;
  }
  return 0;
}

/** Walk every team and ensure each player has a unique valid jersey number.
 *  Preserves existing valid numbers; reassigns duplicates or retired-number
 *  conflicts; fills in any that are missing. Pure — returns a new players
 *  array; call whenever state is loaded or rosters are generated to cover
 *  edge cases that slipped past the per-acquisition assigners. */
export function reconcileJerseys(players: Player[], teams: Team[]): Player[] {
  const patches = new Map<string, number>();
  const byTeam = new Map<string, Player[]>();
  for (const p of players) {
    if (!p.teamId) continue;
    if (!byTeam.has(p.teamId)) byTeam.set(p.teamId, []);
    byTeam.get(p.teamId)!.push(p);
  }
  for (const [tid, teamPlayers] of byTeam) {
    const team = teams.find(t => t.id === tid);
    const retired = new Set<number>((team?.retiredNumbers ?? []).map(r => r.number));
    const taken = new Set<number>();
    // Stable order so a rerun produces the same assignment.
    const sorted = [...teamPlayers].sort((a, b) => {
      const ap = a.draftPick ?? 9999;
      const bp = b.draftPick ?? 9999;
      if (ap !== bp) return ap - bp;
      return a.lastName.localeCompare(b.lastName);
    });
    // Two passes: everyone whose number is valid keeps it first (on a duplicate, the
    // better player keeps it — a starter keeps his real number from an imported
    // roster), and only then do the missing / conflicting ones get a new number.
    // One pass let a backup without a number take a starter's real one before
    // the starter came up in the order (Dak Prescott #4 → #8).
    const keepOrder = [...sorted].sort((a, b) => (b.ratings?.overall ?? 0) - (a.ratings?.overall ?? 0));
    const needs: Player[] = [];
    for (const p of keepOrder) {
      const num = p.jerseyNumber;
      if (typeof num === 'number' && !taken.has(num) && !retired.has(num)) taken.add(num);
      else needs.push(p);
    }
    const needIds = new Set(needs.map(p => p.id));
    for (const p of sorted) {
      if (!needIds.has(p.id)) continue;
      const n = assignJerseyNumber(p.position, taken, retired);
      patches.set(p.id, n);
      taken.add(n);
    }
  }
  if (patches.size === 0) return players;
  return players.map(p => patches.has(p.id) ? { ...p, jerseyNumber: patches.get(p.id) } : p);
}

/** Format a team record as "W-L" or "W-L-T" if ties > 0 */
export function formatRecord(r: { wins: number; losses: number; ties?: number }): string {
  return r.ties ? `${r.wins}-${r.losses}-${r.ties}` : `${r.wins}-${r.losses}`;
}

export interface TeamRecord {
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  pointsAgainst: number;
  streak: number;
  divisionWins: number;
  divisionLosses: number;
  homeWins: number;
  homeLosses: number;
  awayWins: number;
  awayLosses: number;
  conferenceWins: number;
  conferenceLosses: number;
  /** Against the spread wins (betting) */
  atsWins?: number;
  /** Against the spread losses (betting) */
  atsLosses?: number;
  /** Against the spread pushes (betting) */
  atsPushes?: number;
}

export interface DeadCapEntry {
  playerName: string;
  amount: number;
  yearsLeft: number;
  /** Source of the dead cap charge */
  source?: 'release' | 'trade' | 'void' | 'extension' | 'coach-fire';
  /** Season the dead cap was created */
  season?: number;
  /** True when the entry sits on the coaching budget instead of the salary cap. */
  isCoaching?: boolean;
}

// ---------------------------------------------------------------------------
// Coaching types
// ---------------------------------------------------------------------------

export type CoachRole = 'HC' | 'OC' | 'DC' | 'QB' | 'RB' | 'WR' | 'OL' | 'DL' | 'DB';
/** The 6 position-coach roles added in Phase 1 coaching tree */
export const POSITION_COACH_ROLES: CoachRole[] = ['QB', 'RB', 'WR', 'OL', 'DL', 'DB'];
/** Which player positions each coach role develops */
export const COACH_ROLE_POSITIONS: Record<string, string[]> = {
  QB: ['QB'],
  RB: ['RB'],
  WR: ['WR', 'TE'],
  OL: ['OL'],
  DL: ['DL'],
  DB: ['CB', 'S', 'LB'],
};

export interface CoachHistory {
  teamId: string;
  teamName: string;
  role: CoachRole;
  seasonStart: number;
  seasonEnd: number;
  wins: number;
  losses: number;
  playoffAppearances: number;
  championships: number;
}

export interface Coach {
  id: string;
  firstName: string;
  lastName: string;
  role: CoachRole;
  ovr: number;
  age: number;
  offensiveScheme?: OffensiveScheme;
  defensiveScheme?: DefensiveScheme;
  trait: string;
  yearsWithTeam: number;
  careerWins: number;
  careerLosses: number;
  bio?: string;
  history?: CoachHistory[];
  ratingHistory?: { season: number; ovr: number }[];
  personality?: string;
  specialties?: string[];
  contractYears?: number;
  salary?: number;
  /** Guaranteed money owed if the coach is fired before contract expires.
   *  Drives dead-cap math on the coaching budget. Defaults to ~60% of
   *  total remaining contract value when generated. */
  guaranteed?: number;
}

export interface OwnerObjective {
  id: string;
  description: string;
  type: 'wins' | 'playoffs' | 'cap' | 'development' | 'championship';
  target: number | string;
  season: number;
  status: 'active' | 'completed' | 'failed';
}

export interface ApprovalState {
  fanApproval: number;
  ownerApproval: number;
  objectives: OwnerObjective[];
  tenureSeasons: number;
  warningIssued: boolean;
}

export interface Team {
  id: string;
  city: string;
  name: string;
  abbreviation: string;
  conference: 'AC' | 'NC';
  division: 'North' | 'South' | 'East' | 'West';
  primaryColor: string;
  secondaryColor: string;
  /** Team logo URL (from imported league files, e.g. FBGM imgURL) */
  logoUrl?: string;
  record: TeamRecord;
  salaryCap: number;
  totalPayroll: number;
  roster: string[];
  draftPicks: DraftPick[];
  /** Ordered player IDs per position; index 0 = starter */
  depthChart: Record<Position, string[]>;
  /** Dead cap charges from released players */
  deadCap: DeadCapEntry[];
  /** Whether the franchise tag has been used this season */
  franchiseTagUsed: boolean;
  /** Coaching staff (HC, OC, DC) */
  coaches?: Coach[];
  /** Defensive base formation. Used by the depth chart to render position
   *  group slots (4-3 has 4 DL/3 LB; 3-4 has 3 DL/4 LB; Nickel adds a 5th DB).
   *  Default '4-3' for existing teams via migration. */
  baseFormation?: '3-4' | '4-3' | 'Nickel';
  /** Owner personality affecting expectations + financial appetite.
   *    'frugal'   — low payroll tolerance, modest win targets, slow to fire
   *    'balanced' — median expectations, default behavior
   *    'win-now'  — aggressive win targets, quicker fire trigger, higher cap tolerance */
  ownerPersonality?: 'frugal' | 'balanced' | 'win-now';
  /** BS Mode: Ewing Theory active */
  ewingTheory?: { injuredPlayerId: string; teamPowerBoost: number };
  /** Revenue breakdown (computed at start of each season) */
  revenue: {
    tickets: number;
    merchandise: number;
    tvDeal: number;
    total: number;
  };
  /** Fan and owner approval + seasonal objectives */
  approval?: ApprovalState;
  /** Jersey numbers the franchise has retired. Blocks future auto-assigns
   *  and rendered on the team honors page. Only retirable via an explicit
   *  owner action on a retired or HoF-track player. */
  retiredNumbers?: { number: number; playerId: string; playerName: string; season: number }[];
  /** Practice squad roster — player ids held on a developmental tier beneath
   *  the active 53. Cap of PRACTICE_SQUAD_LIMIT; contracts are flat league
   *  minimum and don't count against the team's main salary cap. */
  practiceSquad?: string[];
  /** Injured reserve — player ids parked off the active 53 so their roster
   *  slot can be filled by another signing. Placing a player on IR requires
   *  an injury with weeks-left >= 4; activation requires at least 3 weeks
   *  elapsed since placement (NFL designated-to-return rule). */
  injuredReserve?: string[];
}

/** Practice squad cap — standard 16 slots. */
export const PRACTICE_SQUAD_LIMIT = 16;

/** Minimum weeks remaining on the injury clock to qualify for IR. */
export const IR_MIN_WEEKS_OUT = 4;

/** Minimum weeks a player must spend on IR before activation. */
export const IR_RETURN_CLOCK_WEEKS = 3;

/** Maximum OVR allowed on the PS. Keeps it a developmental tier rather than
 *  a cap-dodging stash for active starters. Anyone above this must be on the
 *  active 53 or be a free agent. */
export const PRACTICE_SQUAD_MAX_OVR = 80;

/** Max accrued seasons (experience) before a player becomes veteran-eligible
 *  only. Players with experience > this can still be PS-eligible but only in
 *  a limited number of "vet" slots. */
export const PRACTICE_SQUAD_VET_THRESHOLD = 2;

/** A player is eligible for the practice squad if they're not starter-grade
 *  and either a young player or slotted into a vet-eligible slot. The caller
 *  passes the current PS so we can check the vet-slot cap dynamically. */
export function isPracticeSquadEligible(
  player: Player,
  currentPsPlayers: Player[],
  vetSlotCap = 4,
): { eligible: boolean; reason: string } {
  if (player.retired) return { eligible: false, reason: 'Retired player.' };
  if (player.onIR) return { eligible: false, reason: 'On IR.' };
  if (player.ratings.overall > PRACTICE_SQUAD_MAX_OVR) {
    return { eligible: false, reason: `Too good for PS (${player.ratings.overall} OVR > ${PRACTICE_SQUAD_MAX_OVR}).` };
  }
  if (player.experience > PRACTICE_SQUAD_VET_THRESHOLD) {
    const vetCount = currentPsPlayers.filter(p => p.experience > PRACTICE_SQUAD_VET_THRESHOLD).length;
    if (vetCount >= vetSlotCap) {
      return { eligible: false, reason: `Veteran PS slots full (${vetCount}/${vetSlotCap}).` };
    }
  }
  return { eligible: true, reason: '' };
}

/**
 * Calculates the dead cap hit when releasing a player.
 * Uses the formula directly to avoid stale stored guaranteed values.
 * Dead cap is always < salary, so cutting always saves cap space.
 */
export function calculateDeadCap(contract: Contract): number {
  // Compute guaranteed from formula — never trust stored value (may be from old buggy formula)
  const formulaGuaranteed = generateGuaranteed(contract.salary, contract.yearsLeft);
  // Use whichever is lower: stored value or formula (handles both old inflated values AND correctly reduced values)
  const stored = contract.guaranteed ?? Infinity;
  const guaranteed = Math.min(stored, formulaGuaranteed);
  return Math.round(guaranteed * 10) / 10;
}

/**
 * Calculates the actual cap savings from releasing a player.
 * Savings = annual salary - dead cap hit (can be negative in year 1 of big deals!)
 */
export function calculateCapSavings(contract: Contract): number {
  const deadCap = calculateDeadCap(contract);
  const savings = contract.salary - deadCap;
  return Math.round(savings * 10) / 10;
}

/**
 * Generates a guaranteed amount for a new contract.
 * Pro-style: guaranteed money is roughly 1-2 years of salary, NOT a % of total value.
 * This ensures releasing a player always saves cap space (dead cap < annual salary).
 * Guaranteed $ is prorated across years, so dead cap = guaranteed * (yearsLeft/totalYears).
 * For savings to be positive: salary > guaranteed * (yearsLeft/totalYears)
 * → guaranteed must be < salary * totalYears (always true with these values).
 */
export function generateGuaranteed(salary: number, years: number): number {
  // Realistic guaranteed money:
  // - Star players (high salary) get more guaranteed
  // - Short deals get higher % guaranteed but lower total
  // - Cutting a player should almost always save SOME cap space
  //
  // Examples:
  //   1-year $1M deal: ~$0.2-0.5M guaranteed (signing bonus only)
  //   1-year $10M deal: ~$5-7M guaranteed
  //   3-year $15M/yr deal: ~$25-30M total guaranteed (~55-65%)
  //   5-year $50M/yr deal: ~$100-125M total guaranteed (~40-50%)
  //
  // Dead cap = guaranteed * (yearsLeft / totalYears)
  // Cap savings = salary - deadCap
  // We want savings > 0 almost always, especially for depth players.

  if (salary <= 1) {
    // Minimum/low salary: small signing bonus only
    return Math.round(salary * 0.25 * 10) / 10;
  }

  // Base guaranteed fraction decreases with contract length
  // But total guaranteed $ increases with salary (stars get more guaranteed)
  const baseFraction = years <= 1 ? 0.40 : years <= 2 ? 0.55 : years <= 3 ? 0.50 : years <= 4 ? 0.45 : 0.40;

  // Higher-paid players get slightly more guaranteed (as % of salary)
  // A $20M/yr player might get 60% guaranteed, a $2M/yr player gets 35%
  const salaryBonus = Math.min(0.15, (salary / 100) * 0.5);

  const fraction = Math.min(0.70, baseFraction + salaryBonus);
  return Math.round(salary * fraction * 10) / 10;
}

// ── Contract Restructuring Helpers ──────────────────────────────────

/**
 * Get the current-year cap hit for a contract.
 * If contractYears exists, use index 0 (baseSalary + proratedBonus).
 * Otherwise fall back to the flat salary field.
 */
export function getCapHit(contract: Contract): number {
  if (contract.contractYears && contract.contractYears.length > 0) {
    const yr = contract.contractYears[0];
    return Math.round((yr.baseSalary + yr.proratedBonus) * 100) / 100;
  }
  return contract.salary;
}

/**
 * Get the total unamortized prorated bonus remaining across ALL years.
 * This is the dead money that accelerates on cut/trade.
 */
export function getUnamortizedBonus(contract: Contract): number {
  if (!contract.contractYears) return 0;
  return Math.round(
    contract.contractYears.reduce((sum, yr) => sum + yr.proratedBonus, 0) * 100
  ) / 100;
}

/**
 * Calculate dead cap for a contract, handling both restructured and legacy contracts.
 * Restructured: all unamortized prorated bonus accelerates.
 * Legacy: falls back to the original calculateDeadCap formula.
 */
export function calculateDeadCapV2(contract: Contract): number {
  if (contract.contractYears) {
    return getUnamortizedBonus(contract);
  }
  return calculateDeadCap(contract);
}

/**
 * Calculate cap savings from releasing a player.
 * Savings = current year cap hit - dead money charge.
 */
export function calculateCapSavingsV2(contract: Contract): number {
  const capHit = getCapHit(contract);
  const deadCap = calculateDeadCapV2(contract);
  return Math.round((capHit - deadCap) * 100) / 100;
}

/**
 * Create a ContractYear[] from a flat contract model.
 * Called on first restructure to materialize the per-year breakdown.
 * All years get the same baseSalary = contract.salary, proratedBonus = 0.
 */
export function materializeContractYears(contract: Contract): ContractYear[] {
  const years: ContractYear[] = [];
  for (let i = 0; i < contract.yearsLeft; i++) {
    years.push({ baseSalary: contract.salary, proratedBonus: 0, isVoidYear: false });
  }
  return years;
}

export interface DraftPick {
  id: string;
  year: number;
  round: number;
  originalTeamId: string;
  ownerTeamId: string;
  pick?: number;
  playerId?: string;
}


export interface SocialPost {
  id: string;
  author: {
    type: 'player' | 'fan' | 'media' | 'team';
    playerId?: string;
    personId?: 'tony_blaze' | 'marcus_cole';
    teamId?: string;
    name: string;
    handle: string;
    avatar: string;
    verified: boolean;
  };
  text: string;
  timestamp: { season: number; week: number };
  likes: number;
  reposts: number;
  replies: number;
  action?: {
    label: string;
    type: 'extend' | 'trade' | 'viewPlayer' | 'viewRoster' | 'negotiate';
    playerId?: string;
  };
  category: 'player' | 'fan' | 'media' | 'team';
}

export interface NewsItem {
  id: string;
  season: number;
  week: number;
  type: 'injury' | 'trade' | 'signing' | 'release' | 'performance' | 'milestone' | 'system' | 'quote' | 'rumor' | 'recap';
  teamId?: string;
  playerIds?: string[];
  headline: string;
  body?: string;
  isUserTeam: boolean;
}

export interface Achievement {
  id: string;
  name: string;
  description: string;
  icon: string;
  unlockedSeason?: number;
  unlockedWeek?: number;
}

export interface AllLeagueEntry {
  position: Position;
  playerId: string;
  teamId: string;
}

export interface RetiredPlayerEntry {
  playerId: string;
  name: string;
  position: Position;
  teamId: string;
  age: number;
}

export interface SeasonSummary {
  season: number;
  championTeamId: string;
  finalsMvpId: string;
  /** Championship game stats for the MVP */
  finalsMvpGameStats?: Partial<PlayerStats>;
  awards: { award: string; playerId: string; teamId: string }[];
  bestRecord: {
    ac: { teamId: string; wins: number; losses: number };
    nc: { teamId: string; wins: number; losses: number };
  };
  allLeagueFirst: AllLeagueEntry[];
  allLeagueSecond: AllLeagueEntry[];
  allRookieTeam: AllLeagueEntry[];
  retiredPlayers: RetiredPlayerEntry[];
  statLeaders: Record<string, { playerId: string; value: number }>;
  /** The team the user ran that season (absent on older saves). */
  userTeamId?: string;
  userRecord: { wins: number; losses: number };
  userPlayoffResult: 'missed' | 'wildcard' | 'divisional' | 'conference' | 'runnerup' | 'champion';
}

export interface TradeProposal {
  id: string;
  season: number;
  week: number;
  /** The AI team proposing the trade */
  proposingTeamId: string;
  /** What the AI offers to the user */
  offeredPlayerIds: string[];
  offeredPickIds: string[];
  /** What the AI wants from the user */
  requestedPlayerIds: string[];
  requestedPickIds: string[];
  /** 'pending' | 'accepted' | 'rejected' */
  status: 'pending' | 'accepted' | 'rejected';
  valueAssessment: 'fair' | 'lopsided-you-win' | 'lopsided-they-win';
}

export interface ResigningEntry {
  playerId: string;
  askingSalary: number;
  askingYears: number;
  /** Player refuses to negotiate — mood too low */
  refusesToResign?: boolean;
}

export interface LeagueSettings {
  salaryCap: number;         // Starting cap (default 300)
  capGrowthRate: number;     // % annual growth (default 5)
  luxuryTaxRate: number;     // Penalty multiplier (default 1.5)
  leagueMinSalary: number;   // Minimum salary (default 0.75)
  tradeDeadlineWeek: number; // Week trades close (default 12)
  injuryRate: number;        // 0-200, 100 = normal (default 100)
  progressionRate: number;   // 0-200, 100 = normal (default 100)
  regressionRate: number;    // 0-200, 100 = normal (default 100)
  retirementAge: number;     // Min age for retirement consideration (default 32)
  bsMode: boolean;           // BS Mode: adds drama and variance
  mcafeeMode: boolean;       // McAfee Mode: special teams matter
  /** Chaos Draft mode: top picks bust, late picks boom (JaMarcus Russell / Brock Purdy League) */
  chaosDraft: boolean;
  /** AI-written Spotlight + weekly recap (Premium only; see spotlightAccess.aiCommentaryEnabled). Missing = ON. */
  aiCommentary: boolean;
  /** God Mode: full commissioner control — edit players, force trades, etc. */
  godMode: boolean;
  /** Permanently set once God Mode is enabled — disables achievements */
  godModeUsed: boolean;
  /** Roster management depth (Apr 11 2026) */
  rosterLimitEnabled: boolean;       // default true — enforces 53-man active
  practiceSquadEnabled: boolean;     // default false — adds PS slots and logic (Phase 2)
  irEnabled: boolean;                // default false — IR designated-for-return rules (Phase 2)
  practiceSquadSize: number;         // default 16 (only meaningful if practiceSquadEnabled)
  /** Suspension frequency multiplier (0.0–2.0, default 1.0). 0 = off, 2 = double rate */
  suspensionFrequency: number;
  /** Number of preseason games (0-4, default 3). 0 = skip preseason. */
  preseasonGames: number;
  /** Enables dev-only diagnostic panels + sim-balance telemetry recording.
   *  Off by default; no user-facing panels today, but turning this on starts
   *  capturing per-game OVR-delta vs score-delta records into store.simTelemetry. */
  devPanels: boolean;
  /** Show predicted-favorite indicator (win % badge) on schedule + matchup
   *  cards for upcoming games. Default true; off for testers who prefer a
   *  blind viewing experience. */
  showPredictedFavorite?: boolean;
  /** Reveal the raw coach OVR number on the hiring market. Default false —
   *  hiring shows a tier label + scheme-fit chip instead. tofftanaut 4/27
   *  ask: hiring should require evaluation, not just a number to chase. */
  showCoachOVR?: boolean;
  /** Big Moments cards after a sim: every moment, only the big ones (walk-off,
   *  comeback, clinch, playoff win, title), or none. Missing = 'on'. */
  celebrations?: 'on' | 'big' | 'off';
  /** Play a short sound with each moment card. Missing = on. */
  celebrationSound?: boolean;
}

export const DEFAULT_LEAGUE_SETTINGS: LeagueSettings = {
  salaryCap: 300,
  capGrowthRate: 7,
  luxuryTaxRate: 1.5,
  leagueMinSalary: 0.75,
  tradeDeadlineWeek: 12,
  injuryRate: 100,
  progressionRate: 100,
  regressionRate: 100,
  retirementAge: 32,
  bsMode: false,
  mcafeeMode: false,
  chaosDraft: false,
  aiCommentary: true,
  godMode: false,
  godModeUsed: false,
  rosterLimitEnabled: true,
  practiceSquadEnabled: false,
  irEnabled: false,
  practiceSquadSize: 16,
  suspensionFrequency: 1.0,
  preseasonGames: 0,
  devPanels: false,
  showPredictedFavorite: true,
  showCoachOVR: false,
  celebrations: 'on',
  celebrationSound: true,
};

export interface LeagueState {
  /** Last PHOTO_BACKFILL_VERSION applied to this save (lib/data/photoBackfill). */
  photoBackfillVersion?: number;
  season: number;
  week: number;
  phase: 'preseason' | 'regular' | 'playoffs' | 'resigning' | 'draft' | 'freeAgency' | 'offseason';
  userTeamId: string;
  /** Spectator-only league: user has no team, all 32 teams are AI-controlled,
   *  league sims forward autonomously while user observes. */
  isSpectator?: boolean;
  teams: Team[];
  players: Player[];
  schedule: GameResult[];
  /** Transient runtime-only overlay (excluded from persistence): pre-simulated
   *  results for the non-user games of the week the user is currently playing
   *  live, plus per-quarter cumulative score splits used by the Around-the-League
   *  scoreboard + halftime updates. Set on live regular-season game mount;
   *  consumed and cleared by simulateOneWeek so the live scoreboard's finals
   *  equal the committed weekly results. */
  liveScoreboard?: {
    week: number;
    results: Record<string, GameResult>;
    splits: Record<string, { home: number[]; away: number[] }>;
  } | null;
  /** Preseason schedule (separate from regular season) */
  preseasonSchedule?: GameResult[];
  /** Current preseason game number (1-based, 0 = not in preseason) */
  preseasonWeek?: number;
  draftOrder: string[];
  /** Canonical pick-id sequence for the current draft. Stays constant across trades —
   *  draftOrder is derived from this by looking up each pick's current ownerTeamId.
   *  Length matches the original draftOrder length. Cleared when draft ends. */
  draftPickOrder?: string[];
  /** Year the current draft is for. Set in advanceToDraft, cleared when draft
   *  ends. Used by draftPlayer/simRound/simToEndDraft to mark the correct
   *  team.draftPicks slot — without this, leftover unused picks from prior
   *  drafts can be wrongly consumed by current-draft picks. */
  currentDraftYear?: number;
  /** Prospects the user lined up for a future draft (a finished /mock-draft, "Play the season with this
   *  class"), in pick order. When that draft makes an automatic pick for the user's team, it takes the
   *  first one still on the board; manual picks ignore it. Player ids match the roster file's pids. */
  queuedDraftClass?: { draftYear: number; playerIds: string[]; source: 'mock' };
  draftResults: DraftSelection[];
  freeAgents: string[];
  /** Current day within the 30-day free agency window (0 = not in FA) */
  faDay: number;
  /** Player IDs that refuse to negotiate with the user's team */
  faRefusals: string[];
  playoffBracket: PlayoffMatchup[] | null;
  /** Per-conference seed order: index 0 = seed 1, index 6 = seed 7 (array of team IDs) */
  playoffSeeds: { AC: string[]; NC: string[] } | null;
  /** Last playoff round for which injury timers were decremented. Prevents
   *  double-decrements when a round has a mix of live-commit + auto-sim games. */
  playoffInjuryRound?: number;
  /** Championship history across all seasons */
  champions: { season: number; teamId: string }[];
  /** News feed items */
  newsItems: NewsItem[];
  /** Last-read news marker (week) */
  newsLastReadWeek: number;
  /** Last-read news marker (season) */
  newsLastReadSeason: number;
  /** Season-end summaries for history */
  seasonHistory: SeasonSummary[];
  /** Save version for migration detection */
  saveVersion: number;
  /** Players up for re-signing (user team, yearsLeft === 1) */
  resigningPlayers: ResigningEntry[];
  /** Incoming AI trade proposals */
  tradeProposals: TradeProposal[];
  /** DEPRECATED: scouting is now binary via hasScouting in
   *  SubscriptionProvider. Field kept for save compatibility, no longer
   *  read by UI. */
  scoutingLevel?: 0 | 1 | 2;
  /** Scouting data keyed by prospect player ID */
  draftScoutingData: Record<string, { scoutedOvr: number; error: number; deepScouted: boolean }>;
  /** DEPRECATED: scouting is now binary via hasScouting in
   *  SubscriptionProvider. Field kept for save compatibility, no longer
   *  read by UI. */
  scoutingState?: {
    scoutPoints: number;
    maxScoutPoints: number;
    filmReviews: Record<string, {
      ovrRange: { low: number; high: number };
      strength: string;
      weakness: string;
      projectionTier: 'Starter' | 'Rotational' | 'Backup' | 'Project';
      potentialHint: 'high' | 'medium' | 'low';
      blurb: string;
    }>;
    inPersonEvals: Record<string, {
      ovrRange: { low: number; high: number };
      personality: string;
      characterNotes: string;
      revealedBustBoom: boolean;
      bustBoomResult?: 'bust' | 'boom' | 'normal';
      revealedRatingKeys: string[];
      /** In-person observations */
      bodyType: string;
      footballIQ: string;
      competitiveness: string;
      medicalFlag: string | null;
      motivation: string;
    }>;
    inPersonEvalCount: number;
    fullEvals: Record<string, {
      exactOvr: number;
      bustBoomResult: 'bust' | 'boom' | 'normal';
    }>;
    fullEvalCount: number;
  };
  /** NFL 2026 hardcoded first-round mock draft (empty if not NFL roster or past first draft) */
  nflMockDraft?: { pickNum: number; teamAbbr: string; playerId: string; firstName: string; lastName: string; position: string; college: string; blurb: string }[];
  /** Game plan for the user team's NEXT regular-season game. Cleared after that game is simulated. */
  nextGamePlan?: {
    passRate: number;
    aggressiveness: 'conservative' | 'balanced' | 'aggressive';
    redZoneStrategy: 'run' | 'balanced' | 'pass';
    blitzRate?: number;
    coverage?: 'man' | 'zone' | 'balanced';
    tempo?: 'fast' | 'normal' | 'slow';
  };
  /** Per-position scouting preview of the upcoming draft class. Generated at trade deadline. */
  draftClassPreview?: {
    season: number;
    groups: { position: string; grade: string; depthNote: string; ovrLow: number; ovrHigh: number; topOvr: number }[];
  };
  /** BS Mode: QB tier assignments */
  qbTiers?: Record<string, { playerId: string; tier: QBTier }>;
  /** BS Mode: opponent selection for top seeds */
  // Reserved for future use
  /** BS Mode: draft lottery results */
  draftLotteryResults?: { teamId: string; abbr: string; originalRank: number; lotteryPick: number }[];
  /** Player ID of the Championship MVP (set when championship is played, consumed when season summary is created) */
  finalsMvpPlayerId: string | null;
  /** All-Pro Game result — played between conference championships and the big game */
  allStarGame: { played: boolean; acScore: number; ncScore: number; mvpPlayerId: string | null } | null;
  /** Configurable league settings */
  leagueSettings: LeagueSettings;
  /** Suppress trade proposal popup notifications */
  suppressTradePopups: boolean;
  /** Weekly recap show data generated after each sim week */
  weeklyRecaps: WeeklyRecapData[];
  /** Unlocked achievements */
  achievements: Achievement[];
  /** Dynamic rivalries between teams */
  rivalries: Rivalry[];
  /** Trade rumors generated during the season */
  tradeRumors: TradeRumor[];
  /** Social media feed posts */
  socialPosts: SocialPost[];
  /** Underpaid stars demanding new deals during re-signing */
  holdoutDemands: HoldoutEntry[];
  /** Game over state when owner fires the GM */
  firedState: { fired: boolean; season: number; reason: string } | null;
  /** Expansion draft state (null when not active) */
  expansionDraft: ExpansionDraftState | null;
  /** Number of contract extensions used this season (max 3) */
  extensionsUsedThisSeason?: number;
  /** Number of retired players un-retired this season (max 1) */
  retiredSigningsThisSeason?: number;
  /** Franchise greats who retired off the user's team and whose farewell screen
   *  has not been answered yet (Player Arcs). Absent on older saves. */
  pendingFarewells?: string[];
  /** League Hall of Fame inductions, oldest class first (Player Arcs). Absent on older saves. */
  hallOfFame?: import('@/lib/engine/hallOfFame').HofEntry[];
  /** The Hall of Fame class the user has not looked at yet, by its season. */
  pendingHofClass?: number | null;
  /** Teams that tried to trade up into one of the user's picks in this draft, and who for.
   *  A team that didn't get the deal still takes its man if he reaches its own pick. */
  draftCallLog?: { id: string; teamId: string; playerId: string; draftYear: number; declined?: boolean }[];
  /** Free agency intel report pursuit state */
  pursuitState?: {
    pursuitPoints: number;
    maxPursuitPoints: number;
    intelReports: Record<string, {
      priority: 'money' | 'winning' | 'role' | 'loyalty';
      priorityLabel: string;
      priorityDetail: string;
      trueAskingSalary: number;
      trueAskingYears: number;
      closingOffer: { salary: number; years: number };
      closingOfferDetail: string;
      willingness: 'eager' | 'open' | 'reluctant' | 'not_interested';
      willingnessReason: string;
      competingTeams: string[];
      marketHeat: 'cold' | 'moderate' | 'hot' | 'bidding_war';
      marketHeatDetail: string;
      agentStyle: 'hardball' | 'collaborative' | 'impatient' | 'relationship';
      agentStyleDetail: string;
      agentTip: string;
      priorityAligned: boolean;
      fitAssessment: string;
      dealPath: 'strong' | 'possible' | 'uphill' | 'unlikely';
      dealPathDetail: string;
      concerns: string[];
      intelBlurb: string;
      salaryDiscount: number;
      patienceBonus: number;
      overridesRefusal: boolean;
      /** Rating outlook + medical read. Optional: reports run before these
       *  existed (mid-free-agency saves) don't have them. */
      outlook?: import('@/lib/engine/devOutlook').DevOutlook;
      medical?: import('@/lib/engine/durability').MedicalRead;
      /** One-line pass/pursue call. */
      verdict?: { call: 'pursue' | 'fair_price' | 'short_deal' | 'pass'; text: string };
    }>;
  };
}

export interface ExpansionTeamConfig {
  city: string;
  name: string;
  abbreviation: string;
  conference: 'AC' | 'NC';
  division: 'North' | 'South' | 'East' | 'West';
  primaryColor: string;
  secondaryColor: string;
}

export interface ExpansionDraftState {
  phase: 'setup' | 'protection' | 'drafting' | 'complete';
  configs: ExpansionTeamConfig[];
  expansionTeamIds: string[];
  protectedPlayers: Record<string, string[]>;
  picks: { expansionTeamId: string; fromTeamId: string; playerId: string }[];
  currentPickIndex: number;
}

export interface Rivalry {
  id: string;
  team1Id: string;
  team2Id: string;
  intensity: number;
  formed: number;
  events: RivalryEvent[];
  type: 'divisional' | 'playoff' | 'trade' | 'emerging';
}

export interface RivalryEvent {
  season: number;
  week: number;
  description: string;
  type: 'blowout' | 'comeback' | 'upset' | 'playoff_elimination' | 'trade_steal' | 'sweep';
}

/** Intensity at/above which a matchup is surfaced as a rivalry in the UI. */
export const RIVALRY_UI_THRESHOLD = 40;

/** Returns the rivalry between two teams if it meets the UI intensity threshold, else undefined. */
export function findRivalry(
  rivalries: Rivalry[] | undefined,
  teamAId: string,
  teamBId: string,
  minIntensity: number = RIVALRY_UI_THRESHOLD
): Rivalry | undefined {
  return (rivalries ?? []).find(
    r =>
      r.intensity >= minIntensity &&
      ((r.team1Id === teamAId && r.team2Id === teamBId) ||
        (r.team1Id === teamBId && r.team2Id === teamAId))
  );
}

export interface TradeRumor {
  id: string;
  season: number;
  week: number;
  type: 'star_available' | 'shopping_pick' | 'position_need' | 'blockbuster' | 'deadline_buzz' | 'trade_request';
  teamId: string;
  targetTeamId?: string;
  playerIds: string[];
  pickIds?: string[];
  headline: string;
  detail: string;
  resolved: boolean;
  outcome?: 'accurate' | 'false_alarm';
  resolvedWeek?: number;
  /** Hidden flag set at generation — determines if this rumor is "destined" to come true */
  _accurate?: boolean;
}

export interface HoldoutEntry {
  playerId: string;
  demandedSalary: number;
  demandedYears: number;
  resolved: boolean;
}

export interface WeeklyRecapData {
  season: number;
  week: number;
  segments: RecapSegmentData[];
}

export interface RecapSegmentData {
  type: 'headline' | 'upset' | 'comeback' | 'blowout' | 'shootout' | 'defensive' | 'performance' | 'streak' | 'rivalry' | 'milestone' | 'trade' | 'summary';
  title: string;
  body: string;
  teamIds: string[];
  playerIds: string[];
  priority: number;
  icon: string;
}

export interface DraftSelection {
  overallPick: number;
  round: number;
  pickInRound: number;
  teamId: string;
  playerId: string;
}

export interface PlayoffMatchup {
  id: string;
  /** 1 = Wild Card, 2 = Divisional, 3 = Conference Championship, 4 = Championship */
  round: number;
  conference: 'AC' | 'NC' | 'Championship';
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeSeed: number | null;
  awaySeed: number | null;
  homeScore: number | null;
  awayScore: number | null;
  winnerId: string | null;
  /** ID of a prior matchup whose winner fills the home slot */
  homeFeedsFrom?: string;
  /** ID of a prior matchup whose winner fills the away slot */
  awayFeedsFrom?: string;
  /** When true, the lower seed (better team) is assigned home field once both teams are known */
  seedDeterminesHome?: boolean;
}

export function emptyRecord(): TeamRecord {
  return {
    wins: 0, losses: 0, ties: 0,
    pointsFor: 0, pointsAgainst: 0,
    streak: 0, divisionWins: 0, divisionLosses: 0,
    homeWins: 0, homeLosses: 0,
    awayWins: 0, awayLosses: 0,
    conferenceWins: 0, conferenceLosses: 0,
  };
}
