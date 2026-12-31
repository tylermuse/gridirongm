import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useSyncExternalStore } from 'react';
import { rankProspects, teamContextFromRoster, mockFollowChance } from './draftAI';
import { draftCallOffer, withinCallersOffer, type DraftCall } from './draftCalls';
import { hasDraftableProspect } from './draftStatus';
import { atDepthPositions, depthPositions, lineupDepthChart } from './lineup';
import { gameDayRoster } from './gameDay';
import { carryDepthMoves, placeAtDepthPosition, removeFromDepthChart } from './depthChart';
import { changeToPosition, ratingAtPosition } from '@bs/sport-football/players/positionFit';
import { livePracticeSquad, returnInjuredReserveToRoster, salaryOnBooks } from './roster';
import { getItem as idbGetItem, setItem as idbSetItem, removeItem as idbRemoveItem, queueWrite, flushPendingWrites, getWriteFailure, onWriteResult, type WriteFailure } from '@bs/core/storage';
import { isCloudSyncEnabled } from '@bs/core/supabase/cloud-saves';
import { scheduleCloudAutosavePush } from '@/lib/data/cloudAutosave';
import { noteSeasonCompletedForSignup } from '@/lib/seasonSignup';
function uuid(): string {
  return crypto.randomUUID();
}
import type {
  LeagueState, Team, TeamRecord, Player, GameResult, PlayerStats, PlayerRatings,
  NewsItem, TradeProposal, ResigningEntry, DraftPick, LeagueSettings,
  HoldoutEntry, TradeRumor, Rivalry, RivalryEvent,
  ExpansionTeamConfig, SocialPost, ImportedProspect, ApprovalState, PlayoffMatchup,
} from '@/types';
import { emptyRecord, emptyStats, POSITIONS, ROSTER_LIMITS, DEFAULT_LEAGUE_SETTINGS, calculateDeadCap, calculateCapSavings, generateGuaranteed, getCapHit, getUnamortizedBonus, calculateDeadCapV2, calculateCapSavingsV2, materializeContractYears, deriveSubPosition, backfillTeamSubPositions, isValidSubPositionForPosition, assignOlSlots, assignJerseyNumber, reconcileJerseys, isPracticeSquadEligible, PRACTICE_SQUAD_LIMIT, type Position, type SubPosition, type DeadCapEntry, type ContractYear, type ContractRestructure, type DraftClassStrength } from '@/types';
import { LEAGUE_TEAMS } from '@/lib/data/teams';
import { loadLeagueFromUrl } from '@/lib/data/leagueImport';
import { PHOTO_BACKFILL_VERSION, applyPhotoBackfill, loadPhotoIndex, needsPhotoBackfill } from '@/lib/data/photoBackfill';
import { applyEraHeadCoach } from '@/lib/data/eraCoachingStaff';
import { applyRealHeadCoach, applyRealStaff } from '@/lib/data/realHeadCoaches';
import { NFL_2026_FIRST_ROUND, isNfl2026Roster, type MockDraftPick } from '@/lib/data/nfl2026Draft';
import { carryCollegeStory } from './draftClassFile';
import { generateRoster, generateDraftClass, generatePlayer, generateCombineStats, recalculateOvr, generateCollegeStats } from './playerGen';
import { resetUsedNames } from '../data/names';
import { generateSchedule } from './schedule';
import { simulateGame, generateBettingLine } from './simulate';
import { developPlayers, POSITION_AGING } from './development';
import { durabilityInjuryMult, medicalRead } from './durability';
import { applyNewInjury, injuryLabel, rollBodyPart, type NewInjury } from './injuryHistory';
import { expectationMoodDelta, isSittingOut, rollSitOuts } from './sitOuts';
import { projectDevelopment } from './devOutlook';
import { generateWeeklyRecap } from './recap';
import { checkAchievements } from './achievements';
import { estimateSalary, LEAGUE_MINIMUM_SALARY, capInflationFactor, maxReasonableAAV, accoladePremium, accoladeFloor, askCeiling, ratingsAtReferenceRanks, setMarketScale, setLeagueCap, type MarketScale } from './salary';
import { generateCoachingStaff, generateCoach, generatePositionCoaches, backfillCoachHistory, coachingBonus, progressCoaches, processCoachingCarousel, positionCoachDevMultiplier, rollOwnerPersonality, coachDeadCapOnFire, promoteCoach } from './coaching';
import { computeLeagueQBTiers, getQBTierModifier } from './qbTierPyramid';
import { generateSeasonObjectives, evaluateObjectives } from './objectives';
import { defaultApproval, updateApprovalAfterGame, updateApprovalEndOfSeason, updateApprovalForMove } from './approval';
import { teamSpecialTeamsRating } from './specialTeams';
import { createExpansionTeamObject, runExpansionDraft, computeProtectionLimit } from './expansionDraft';
import { buildGmSyncPayload, syncGmStats } from './gmSync';
import { checkDisciplineEvents, disciplineNewsItems, isPlayerSuspended, tickSuspensions } from './discipline';
import { generateFilmReviewBlurb } from './scoutingReport';
import { generateSocialPosts } from './social';
import { refreshTradeRequests, hasActiveTradeRequest } from './tradeRequests';
import { setSimTelemetrySink, SIM_TELEMETRY_CAP, type SimTelemetryRecord } from './simTelemetry';
import { clearRolloverTickInstrumentation, setAutocutSubstep, recordTickTiming, recordTickRosterSize } from '@/lib/instrumentation/rolloverTickTimings';
import { getCurrentSubscriptionAllocations } from '@bs/core/billing';
import { trackEvent } from '@bs/core/analytics/track';
import { trackFeature } from '@bs/core/analytics/feature';
import { parseSave, serializeSave } from './saveStatCompaction';
import { priorTeamYardsFromGames } from './teamOffense';
import { repairSaveCareerStats } from './careerStatsRepair';
import { isDraftPickSpent, resolvePickOnClock } from './draftPicks';
import { makeRookieTest } from './rookies';
import { settleRosterTiers, describeRosterSettle, activateHealedInjuredReserve, type SettleRosterResult } from './rosterTiers';
import { evaluateTradeOffer, suggestCounter, playerTradeValue, pickTradeValue, type TradeOffer } from './tradeEvaluator';
import { buildTradeGradeReveal } from './tradeGrade';
import { breakDetail, breakHeadline, recordBreaks } from './recordWatch';
import { farewellsFor, playedForTeam } from './farewell';
import { inductClass } from './hallOfFame';
import { useTradeReveal } from './momentQueue';
export { playerTradeValue, positionalNeedMultiplier, playerTradeValueForTeam, pickTradeValue } from './tradeEvaluator';

const SAVE_VERSION = 38;
const AUTOSAVE_KEY = 'gridiron-gm-autosave';

// ---------------------------------------------------------------------------
// Save-load status
// ---------------------------------------------------------------------------
// Whether the persisted league has finished loading from IndexedDB. Until it
// has, the store holds the empty initial state (phase 'preseason', no teams) —
// which is what a slow or failed load used to put on screen as "my progress is
// gone". Kept outside the persisted store so flipping it never autosaves.

export type SaveLoadStatus = 'loading' | 'ready' | 'failed';

let saveLoadStatus: SaveLoadStatus = 'loading';
const saveLoadListeners = new Set<() => void>();
/** Size + read time of the last autosave read, for load telemetry. */
let lastSaveRead: { mb: number; readMs: number } | null = null;

function setSaveLoadStatus(next: SaveLoadStatus): void {
  if (saveLoadStatus === next) return;
  saveLoadStatus = next;
  saveLoadListeners.forEach(l => l());
}

function subscribeSaveLoadStatus(cb: () => void): () => void {
  saveLoadListeners.add(cb);
  return () => { saveLoadListeners.delete(cb); };
}

/** Load status of the persisted league. Server renders assume 'ready' so the
 *  SSR markup is unchanged; the client switches to the real status on mount. */
export function useSaveLoadStatus(): SaveLoadStatus {
  return useSyncExternalStore(subscribeSaveLoadStatus, () => saveLoadStatus, () => 'ready');
}

/** Resolves once the persisted league has loaded or failed to. */
export function whenSaveLoadSettles(): Promise<SaveLoadStatus> {
  if (saveLoadStatus !== 'loading') return Promise.resolve(saveLoadStatus);
  return new Promise(resolve => {
    const unsubscribe = subscribeSaveLoadStatus(() => {
      if (saveLoadStatus === 'loading') return;
      unsubscribe();
      resolve(saveLoadStatus);
    });
  });
}

/** Re-read the autosave after a failed load. */
export async function retrySaveLoad(): Promise<SaveLoadStatus> {
  await useGameStore.persist.rehydrate();
  return saveLoadStatus;
}

/** Use the game without the saved league (after a load that keeps failing).
 *  Autosaves resume, so starting a new league will replace the old save. */
export function continueWithoutSave(): void {
  setSaveLoadStatus('ready');
}

// ---------------------------------------------------------------------------
// Save-write status
// ---------------------------------------------------------------------------
// Whether the latest autosave reached IndexedDB. The browser can refuse it
// (storage full, private window, blocked site data); until 2026-11 that was a
// console line and nothing else, so the player kept going and the next reload
// put the league back at the last write that had landed.

const saveWriteListeners = new Set<() => void>();
let saveWriteFailureReported = false;

/** Why the latest autosave did not land, or null if it did. */
export function getSaveWriteFailure(): WriteFailure | null {
  return getWriteFailure(AUTOSAVE_KEY);
}

function subscribeSaveWriteFailure(cb: () => void): () => void {
  saveWriteListeners.add(cb);
  return () => { saveWriteListeners.delete(cb); };
}

/** The current autosave failure for the UI to warn about (null = saving fine). */
export function useSaveWriteFailure(): WriteFailure | null {
  return useSyncExternalStore(subscribeSaveWriteFailure, getSaveWriteFailure, () => null);
}

// Exhibition sandbox (/live): a Football GM upload is loaded into memory to
// play one game, and must never overwrite the player's saved franchise. Once
// set, autosaves and flushes are skipped for the rest of this page load; a
// full reload re-reads the untouched autosave. Kept outside the store so it
// is never persisted.
let savesSuspended = false;

/** Stop writing the league to storage for the rest of this page load. */
export function suspendSavesForExhibition(): void {
  savesSuspended = true;
}

/** True while this page load is an in-memory exhibition. */
export function areSavesSuspended(): boolean {
  return savesSuspended;
}

// Module-local dedup so the Week-1 roster-overflow alert can't infinite-loop
// when simWeek() is invoked repeatedly from a caller (e.g. handleSimSeason
// looping s.simWeek() up to 30 times — each call would re-fire the native
// alert, trapping the user in an OK → alert → OK cycle on the FA → Week 1
// transition). Tracks the last-fired timestamp + the (week, length) it fired
// for; only re-shows after the user changes the roster or 5s passes.
let __week1RosterGateLastShown: { week: number; length: number; at: number } | null = null;

// Re-export for UI consumers
export { estimateSalary, LEAGUE_MINIMUM_SALARY, capInflationFactor } from './salary';
export const LUXURY_TAX_RATE = DEFAULT_LEAGUE_SETTINGS.luxuryTaxRate;

/** Pick the lowest valid jersey number for a player joining a team. Skips
 *  numbers already worn by other players on that team plus any numbers the
 *  franchise has retired. */
export function pickJerseyFor(
  position: Position,
  teamId: string,
  players: Player[],
  teams: Team[],
  /** the number he wears now: a traded / signed player keeps it when it's free on the new team (CeeDee Lamb was traded and came out #12, not #88) */
  current?: number,
): number {
  const taken = new Set<number>();
  for (const p of players) {
    if (p.teamId === teamId && p.jerseyNumber != null) taken.add(p.jerseyNumber);
  }
  const team = teams.find(t => t.id === teamId);
  const retired = new Set<number>((team?.retiredNumbers ?? []).map(r => r.number));
  if (typeof current === 'number' && Number.isInteger(current) && current >= 0 && current <= 99 && !taken.has(current) && !retired.has(current)) return current;
  return assignJerseyNumber(position, taken, retired);
}

/** Market size multipliers by team abbreviation (1.0 = average) */
const MARKET_SIZES: Record<string, number> = {
  NYS: 1.4, NYG: 1.4, LAA: 1.35, CHI: 1.3, DAL: 1.3, HOU: 1.2, PHI: 1.2, WAS: 1.15,
  MIA: 1.1, DEN: 1.1, NE: 1.1, SF: 1.15, SEA: 1.1, ATL: 1.1, MIN: 1.05,
  BAL: 1.0, CIN: 1.0, PIT: 1.0, DET: 1.0, IND: 1.0, KC: 1.0, LV: 1.05, TB: 1.0, ARI: 1.0, CAR: 0.95, NO: 0.95,
  CLE: 0.9, TEN: 0.9, JAX: 0.85, BUF: 0.85, GB: 0.85,
};

export function computeLuxuryTax(payroll: number, cap: number): number {
  const overCap = payroll - cap;
  if (overCap <= 0) return 0;
  return Math.round(overCap * LUXURY_TAX_RATE * 10) / 10;
}

/**
 * A finished /mock-draft, as the game needs it to open a league at that draft.
 * `slots` is every pick of the draft in overall order (FBGM tids); `pid` is set
 * for the picks the mock made (a prefix: the mocked rounds).
 */
export interface MockDraftStartPlan {
  draftYear: number;
  slots: { round: number; originalTid: number; tid: number; pid?: number }[];
}

export type MockDraftStartStage = 'loading' | 'season' | 'playoffs' | 'offseason' | 'draft' | 'done';

/** Where a new league was started from, for the league_created analytics event. */
export type LeagueEntry = 'home_real' | 'home_fictional' | 'trade_machine' | 'mock_draft' | 'college_draft';

interface GameStore extends LeagueState {
  initialized: boolean;
  /** Dev-only sim-balance telemetry — capped at SIM_TELEMETRY_CAP rows.
   *  Populated only when leagueSettings.devPanels is on. Not persisted to
   *  save storage (runtime only). */
  simTelemetry?: SimTelemetryRecord[];
  /** `source: 'exhibition'` tags the analytics event for a /live exhibition, which loads a league only to play one game. */
  newLeague: (teamId: string, leagueFileUrl?: string, startMode?: 'offseason' | 'regular', isSpectator?: boolean, opts?: { source?: 'exhibition'; entry?: LeagueEntry }) => Promise<void>;
  /**
   * New league that opens at the draft a /mock-draft just ran: starts at the
   * current real week, has the AI run every team (user's included) through the
   * rest of the season, playoffs, re-signing and free agency, then puts the
   * draft in the mock's order with the mock's picks already made. Resolves
   * with the user on the clock (or the draft over, for a 7-round mock).
   */
  startAtMockDraft: (
    teamId: string,
    leagueFileUrl: string,
    plan: MockDraftStartPlan,
    onProgress?: (stage: MockDraftStartStage, detail?: string) => void,
  ) => Promise<{ applied: number; skipped: number }>;
  /**
   * New league that opens at the draft with an imported class on the board
   * (BS College Football's "Play this draft"): the same AI-run season and
   * offseason as startAtMockDraft, with the class waiting for that draft
   * replaced by `prospects` just before the draft opens. Resolves with the
   * draft open and no pick made.
   */
  startAtImportedDraft: (
    teamId: string,
    leagueFileUrl: string,
    prospects: import('@/types').ImportedProspect[],
    onProgress?: (stage: MockDraftStartStage, detail?: string) => void,
  ) => Promise<{ count: number; skipped: number; removed?: number }>;
  resetLeague: () => void;
  /** Set the game plan for the user team's NEXT regular-season game. Cleared when that week is simmed. */
  setNextGamePlan: (plan: {
    passRate: number;
    aggressiveness: 'conservative' | 'balanced' | 'aggressive';
    redZoneStrategy: 'run' | 'balanced' | 'pass';
    blitzRate?: number;
    coverage?: 'man' | 'zone' | 'balanced';
    tempo?: 'fast' | 'normal' | 'slow';
  } | null) => void;
  /** Rename / relocate an existing team's identity — city, name, abbreviation,
   *  and colors — updating the team in place. Offseason-gated. Returns '' on
   *  success or a human-readable error reason. No SAVE_VERSION bump: every
   *  field already exists on the Team shape. */
  renameTeam: (teamId: string, config: { city: string; name: string; abbreviation: string; primaryColor: string; secondaryColor: string }) => string;
  /** Generate the draft class preview if it doesn't already exist for the current season. */
  ensureDraftClassPreview: () => void;
  simWeek: () => void;
  simToWeek: (targetWeek: number) => void;
  simPreseasonWeek: () => void;
  skipPreseason: () => void;
  advanceToPlayoffs: () => void;
  simPlayoffGame: (matchupId: string) => void;
  simNextPlayoffGame: () => void;
  simPlayoffRound: () => void;
  simAllPlayoffGames: () => void;
  // PRD-03: Re-signing phase
  advanceToResigning: () => void;
  acceptGmJob: (teamId: string) => void;
  resignPlayer:(playerId: string, salary: number, years: number) => boolean;
  passOnResigning: (playerId: string) => void;
  passOnResigningBatch: (playerIds: string[]) => void;
  franchiseTagPlayer: (playerId: string) => boolean;
  resolveHoldout: (playerId: string, resolution: 'extend' | 'deny') => void;
  advanceToDraft: () => void;
  draftPlayer: (playerId: string) => void;
  simDraftPick: () => void;
  /** Line up prospects for the user's picks in a future draft (see LeagueState.queuedDraftClass). Null clears it. */
  setQueuedDraftClass: (queue: LeagueState['queuedDraftClass'] | null) => void;
  simToUserDraftPick: () => void;
  simToEndDraft: (options?: { skipAdvance?: boolean }) => void;
  /** Detect draftResults entries whose player no longer resolves and restore
   *  the corresponding pick slots to the front of draftOrder. Idempotent. */
  recoverOrphanDraftPicks: () => void;
  advanceToFreeAgency: () => void;
  advanceFADay: () => void;
  advanceFAWeek: () => void;
  /** Returns empty string on success, or a specific error reason. Use `!!result`
   *  to check for failure; the string contents are suitable for display. */
  signFreeAgent: (playerId: string, salary: number, years: number) => string;
  /** Bring a retired player back onto the user's roster on a minimum deal.
   *  Returns empty string on success, or a display-suitable error reason.
   *  Capped at 1 un-retire per season. */
  unretirePlayer: (playerId: string) => string;
  aiSignFreeAgents: () => void;
  releasePlayer: (playerId: string) => void;
  /** Cut all teams (or one team if id supplied) down to the 53-man roster
   *  limit by releasing the lowest-OVR players. No-op if rosterLimitEnabled
   *  is false. */
  autoCutToRosterLimit: (teamId?: string) => void;
  /** Trim every AI team to <=53 and enforce salary-cap compliance on a
   *  freshly-imported / freshly-generated league. Called once at the end of
   *  the league-init paths so AI teams don't land in Week 1 with 90-player
   *  rosters or $50M over cap (.akrav 5/10 reported "AI teams still had 90
   *  players ... 8 RBs in one game" because the season-rollover
   *  autoCutToRosterLimit only runs inside startNewSeason and fresh imports
   *  bypass it). In spectator mode trims every team since there's no human
   *  managing the "user team" slot. Idempotent — re-running no-ops on
   *  already-trimmed teams. */
  initializeFreshLeagueRosters: () => void;
  /** Get the user's team to the 53-man limit without throwing players away:
   *  long-term injured go to IR, the bottom of the roster fills open
   *  practice-squad slots, and only what is still over gets released.
   *  Returns what moved (null when there was nothing to do). */
  autoSettleUserRoster: () => Pick<SettleRosterResult, 'toIR' | 'toPracticeSquad' | 'released'> | null;
  restructureContract: (playerId: string, conversionAmount: number, voidYearsToAdd: number) => boolean;
  extendPlayer: (playerId: string, salary: number, years: number) => { success: boolean; reason?: string };
  placeOnIR: (playerId: string) => void;
  activateFromIR: (playerId: string) => void;
  togglePlayingThroughInjury: (playerId: string) => void;
  setBaseFormation: (formation: '3-4' | '4-3' | 'Nickel') => void;
  retireJerseyNumber: (playerId: string) => string;
  /** The user answered a retiring great's farewell screen (either button). */
  dismissFarewell: (playerId: string) => void;
  /** The user has seen the Hall of Fame class screen. */
  dismissHofClass: () => void;
  /** Remember who called about the pick on the clock, so they go after the same player at their own pick. */
  logDraftCalls: (calls: DraftCall[]) => void;
  declineDraftCall: (callId: string) => void;
  /** Make the deal a draft-day caller offered, or `terms` agreed instead. When it
   *  includes the pick on the clock, the caller uses it on the player they called about. */
  acceptDraftCall: (call: DraftCall, terms?: TradeOffer) => { success: boolean; reason?: string };
  /** Edit a player's jersey number. Validates 0-99. Returns '' on success
   *  or a non-empty reason string on rejection. A same-team collision is
   *  reported as a non-empty warning prefix "warn:..." but the write still
   *  completes — jersey collisions are real-world rare events handled by
   *  the league office, not a hard block. Net-new feature for its_camare07
   *  (msg 1508330204924215357, 2026-05-25). */
  setPlayerJerseyNumber: (playerId: string, jerseyNumber: number) => string;
  /** Replace the user team's head coach with a user-supplied profile. Name,
   *  age, schemes, and ovr are overwritten; career record + history reset.
   *  Callable from the Staff page at any time. */
  customizeHeadCoach: (input: {
    firstName: string;
    lastName: string;
    age: number;
    offensiveScheme: import('@/types').OffensiveScheme;
    defensiveScheme: import('@/types').DefensiveScheme;
    ovr: number;
  }) => string;
  /** Move an active-53 player down to the practice squad. Returns error msg. */
  demoteToPracticeSquad: (playerId: string) => string;
  /** Promote a PS player to the active 53. Returns error msg. */
  promoteFromPracticeSquad: (playerId: string) => string;
  /** Cut a practice-squad player directly to free agency (no call-up needed).
   *  Returns error msg. */
  cutFromPracticeSquad: (playerId: string) => string;
  /** Sign a free-agent to the PS directly (minimum contract). Returns error msg. */
  signToPracticeSquad: (playerId: string) => string;
  /** Pin a player's detailed sub-position within their broad-position cluster
   *  (e.g. OL → OT/OG/C). Pass null to clear the pin and fall back to the
   *  ratings-derived classification. Returns false if the player is missing or
   *  the sub-position is not legal for their position. */
  setSubPositionOverride: (playerId: string, sub: SubPosition | null) => boolean;
  startNewSeason: () => void;
  // PRD-04: Trades
  executeTrade: (
    offeredPlayerIds: string[],
    offeredPickIds: string[],
    receivedPlayerIds: string[],
    receivedPickIds: string[],
    counterpartTeamId: string,
    skipValueCheck?: boolean,
    forceGodMode?: boolean,
  ) => { success: boolean; reason?: string };
  generateCounterOffer: (
    receivedPlayerIds: string[],
    receivedPickIds: string[],
    counterpartTeamId: string,
  ) => { sendPlayerIds: string[]; sendPickIds: string[] } | null;
  respondToTradeProposal: (proposalId: string, accept: boolean) => boolean;
  rejectAllTradeProposals: () => void;
  solicitTradingBlockProposals: (playerIds: string[], pickIds: string[], seekPositions: Position[], seekDraftPicks?: boolean) => void;
  // PRD-07: Scouting
  setScoutingLevel: (level: 0 | 1 | 2) => void;
  scoutPlayer: (playerId: string) => boolean;
  filmReviewPlayer: (playerId: string) => boolean;
  inPersonEvalPlayer: (playerId: string) => boolean;
  fullEvalPlayer: (playerId: string) => boolean;
  /**
   * Premium-only: walks every draft prospect and ensures film review,
   * in-person eval, and full eval data are all populated. Idempotent —
   * safe to call repeatedly. The binary tier model gives premium users
   * the full scouting profile without spending points.
   */
  autoPopulateAllScoutingForPremium: () => void;
  /** Raise the baked scouting/intel allocations to the current entitlement when
   *  it's higher. Scout points + intel reports are seeded into the save from a
   *  module cache that defaults to free and resolves async (SubscriptionProvider),
   *  so a premium/founder user who seeded before the resolve gets free values
   *  frozen in. Called on rehydrate and whenever the resolved tier changes.
   *  Only ever RAISES (server enforces true entitlement), so it can't punish a
   *  lapsed sub mid-season. */
  syncEntitlementAllocations: () => void;
  // Free Agency Intel Report
  intelReportFA: (playerId: string) => boolean;
  // Coaching
  replaceCoach: (role: import('@/types').CoachRole, specificCoach?: import('@/types').Coach) => void;
  /** Promote an existing coach to a new (higher) role. Validates that the
   *  target slot is open. Tofftanaut 4/27 ask. */
  promoteCoachToRole: (coachId: string, newRole: import('@/types').CoachRole) => void;
  /** Extend a coach's contract by N years at the same AAV (or a new
   *  AAV if provided). Atxym + tofftanaut 4/28 expiry-reminders ask. */
  extendCoachContract: (coachId: string, years: number, salary?: number) => void;
  // PRD-13: Depth chart
  reorderDepthChart: (position: Position, playerIds: string[]) => void;
  resetDepthChart: (position: Position) => void;
  /** Line a player on the user's active roster up at any position on the depth
   *  chart (his own position sends him back). Only the chart changes: his listed
   *  position, contract and trade value stay. Returns false when not allowed. */
  setDepthPosition: (playerId: string, position: Position) => boolean;
  /** Permanently change the listed position of a player on the user's team.
   *  His overall and potential are recomputed from his ratings for the new
   *  position (previewPositionChange shows the result first), and with them
   *  everything valued from position + overall: trade value, market salary. */
  changePlayerPosition: (playerId: string, position: Position) => boolean;
  simAllStarGame: () => void;
  commitLiveGame: (result: GameResult, matchupId?: string) => void;
  /** Pre-simulate the non-user games of the current week and stash them for the
   *  live Around-the-League scoreboard + halftime updates. No-op outside the
   *  regular season. The stash is consumed + cleared by simulateOneWeek so the
   *  scoreboard's finals match the committed weekly results. */
  initLiveScoreboard: (excludeGameId: string) => void;
  updateLeagueSettings: (settings: Partial<LeagueSettings>) => void;
  /** God Mode: edit any player's attributes */
  editPlayer: (playerId: string, updates: Partial<Player>) => void;
  /** God Mode: re-roll the auto-generated avatar portrait for a player */
  rerollPortrait: (playerId: string) => void;
  /** Toggle the "starred" flag on a draft prospect. milkytoad 4/27. */
  toggleStarProspect: (playerId: string) => void;
  /** God Mode: create a new player and add to the user's team */
  createPlayer: (data: { firstName: string; lastName: string; position: Position; age: number; overall: number; potential: number }) => string | null;
  setSuppressTradePopups: (val: boolean) => void;
  saveToSlot: (slot: number) => Promise<void>;
  loadFromSlot: (slot: number) => Promise<void>;
  createExpansionTeam: (config: ExpansionTeamConfig) => boolean;
  protectPlayers: (teamId: string, playerIds: string[]) => boolean;
  runExpansionDraftAction: () => void;
  cancelExpansionDraft: () => void;
  getTeam: (id: string) => Team | undefined;
  getPlayer: (id: string) => Player | undefined;
  getTeamRoster: (teamId: string) => Player[];
  getWeekGames: (week: number) => GameResult[];
  switchTeam: (newTeamId: string) => void;
  /** 'add' (default) adds the prospects to the class; 'replace' first removes the class's un-drafted prospects, once the
   *  file has produced at least one valid prospect, and is refused (`blocked`) after the draft's first pick. */
  importDraftClass: (prospects: import('@/types').ImportedProspect[], targetYear?: number, mode?: 'add' | 'replace') => { count: number; skipped: number; removed?: number; blocked?: boolean };
}

// ---------------------------------------------------------------------------
// Stat helpers
// ---------------------------------------------------------------------------

function addStats(target: PlayerStats, source: Partial<PlayerStats>): PlayerStats {
  // Baseline every field to a numeric 0 before accumulation. Old saves created
  // before newer stat keys were added lack those keys on target; without this
  // `undefined += n` yields NaN, which fails the `> 0` display guard and blanks
  // out passing stats on the player profile / box score. Purely additive; no
  // save-version bump needed.
  const result = { ...emptyStats(), ...target };
  for (const key of Object.keys(source) as (keyof PlayerStats)[]) {
    (result[key] as number) += (source[key] as number) ?? 0;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Depth chart helpers (PRD-13)
// ---------------------------------------------------------------------------

function buildDefaultDepthChart(players: Player[]): Record<Position, string[]> {
  return POSITIONS.reduce<Record<Position, string[]>>((acc, pos) => {
    acc[pos] = players
      .filter(p => p.position === pos)
      .sort((a, b) => b.ratings.overall - a.ratings.overall)
      .map(p => p.id);
    return acc;
  }, {} as Record<Position, string[]>);
}

/** Insert a player into a depth chart position, sorted by OVR */
function insertIntoDepthChart(
  chart: Record<Position, string[]>,
  position: Position,
  playerId: string,
  allPlayers: Player[],
): Record<Position, string[]> {
  const newChart = { ...chart };
  const existing = [...(newChart[position] ?? []), playerId];
  // Sort by OVR descending
  // Rated at this position: the list may hold a player the owner lined up here
  // from another position, and his own-position overall says nothing about it.
  const at = (id: string) => {
    const p = allPlayers.find(pl => pl.id === id);
    return p ? ratingAtPosition(p, position) : 0;
  };
  newChart[position] = existing.sort((a, b) => at(b) - at(a));
  return newChart;
}

/** Sort roster so depth-chart starter appears first — used before simulateGame */
function sortRosterByDepthChart(
  roster: Player[],
  depthChart: Record<Position, string[]>,
): Player[] {
  return [...roster].sort((a, b) => {
    const aRaw = depthChart[a.position]?.indexOf(a.id) ?? -1;
    const bRaw = depthChart[b.position]?.indexOf(b.id) ?? -1;
    // Players not in depth chart (indexOf returns -1) sort to the end
    const ai = aRaw < 0 ? 999 : aRaw;
    const bi = bRaw < 0 ? 999 : bRaw;
    return ai - bi;
  });
}

/** A team's game roster in lineup order, plus the depth chart it was sorted
 *  by (pass it on to simulateGame). The saved chart is lined up per game so
 *  each formation slot's player starts — the same players the roster page's
 *  formation card shows (see lineup.ts). */
function gameLineup(team: Team | undefined, roster: Player[]): { roster: Player[]; depthChart?: Record<Position, string[]> } {
  // Scheme fit and morale first: every game engine sees game-day ratings.
  roster = gameDayRoster(team, roster);
  if (!team?.depthChart) return { roster };
  // Anyone the chart lines up away from his listed position plays there, at
  // his rating for that spot (atDepthPositions). Stats are keyed by id, so
  // they still land on the real player.
  const lined = atDepthPositions(team, roster);
  const depthChart = lineupDepthChart(team, lined);
  return { roster: sortRosterByDepthChart(lined, depthChart), depthChart };
}

// ---------------------------------------------------------------------------
// Auto-draft helper
// ---------------------------------------------------------------------------

/** The user's queued prospect (from a mock) for this draft: the first in pick order still on the board. */
/** True once the open draft has a pick in it. Replacing the draft class is only allowed before that. */
export function draftHasStarted(state: Pick<LeagueState, 'phase' | 'draftResults'>): boolean {
  return state.phase === 'draft' && state.draftResults.length > 0;
}

/**
 * The un-drafted prospects a Replace import of the `year` draft class removes. While the draft is open that is the whole
 * board (free agents with no pro experience). Before it opens, it is the prospects already waiting for that year: an
 * earlier import or the roster file's rookie pool; a class the game has not generated yet has nothing to remove.
 */
export function replaceableProspectIds(state: Pick<LeagueState, 'phase' | 'players' | 'freeAgents'>, year: number): string[] {
  if (state.phase === 'draft') {
    const pool = new Set(state.freeAgents);
    return state.players.filter(p => pool.has(p.id) && p.teamId === null && p.experience === 0).map(p => p.id);
  }
  // Same test advanceToDraft uses to find a class that is already waiting.
  return state.players
    .filter(p => p.teamId === null && p.experience === 0 && p.draftYear === year && p.contract.yearsLeft === 0)
    .map(p => p.id);
}

/**
 * The year of the draft this league holds next. In the draft, that draft's own year. During a season, next year's:
 * the season has a champion by the time its draft opens. In the offseason before it, the rule advanceToDraft uses.
 */
export function nextDraftYear(state: Pick<LeagueState, 'phase' | 'season' | 'currentDraftYear' | 'champions'>): number {
  if (state.phase === 'draft') return state.currentDraftYear ?? state.season;
  if (state.phase === 'preseason' || state.phase === 'regular' || state.phase === 'playoffs') return state.season + 1;
  return state.champions.some(c => c.season === state.season) ? state.season + 1 : state.season;
}

/**
 * Starts a league at the current real week and has the AI run every team, the user's included, through the rest of
 * the season, the playoffs, re-signing and free agency. Resolves in the draft with no pick made and the user's team
 * handed back. `beforeDraft` runs in free agency, just before the draft opens.
 */
async function openNewLeagueAtDraft(
  teamId: string,
  leagueFileUrl: string,
  onProgress?: (stage: MockDraftStartStage, detail?: string) => void,
  opts?: { entry?: LeagueEntry; beforeDraft?: () => void },
): Promise<void> {
  const get = () => useGameStore.getState();
  // Let the browser paint between weeks so the progress overlay stays live.
  const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  onProgress?.('loading');
  // Spectator: the AI makes every team's moves, the user's included, until the draft.
  await get().newLeague(teamId, leagueFileUrl, 'regular', true, opts?.entry ? { entry: opts.entry } : undefined);
  if (!get().initialized) throw new Error('League failed to load');

  for (let guard = 0; get().phase === 'regular' && guard < 30; guard++) {
    onProgress?.('season', `Week ${get().week}`);
    get().simWeek();
    await breathe();
  }
  if (get().phase === 'playoffs') {
    onProgress?.('playoffs');
    await breathe();
    get().simAllPlayoffGames();
    get().advanceToResigning();
  }
  if (get().phase === 'resigning') {
    onProgress?.('offseason', 'Re-signing');
    await breathe();
    get().advanceToFreeAgency();
  }
  if (get().phase === 'freeAgency') {
    onProgress?.('offseason', 'Free agency');
    await breathe();
    opts?.beforeDraft?.();
    get().advanceToDraft();
  }
  if (get().phase !== 'draft') throw new Error(`Expected the draft, reached ${get().phase}`);

  // Hand the user their team back for the draft.
  const userTeamId = get().teams.find((t) => t.abbreviation === teamId)?.id ?? get().userTeamId;
  useGameStore.setState({ isSpectator: false, userTeamId });
}

export function queuedDraftPick(state: Pick<LeagueState, 'queuedDraftClass' | 'currentDraftYear' | 'freeAgents' | 'players' | 'userTeamId'>, pickingTeamId: string): string | undefined {
  const queue = state.queuedDraftClass;
  if (!queue || pickingTeamId !== state.userTeamId || queue.draftYear !== state.currentDraftYear) return undefined;
  const available = new Set(state.freeAgents);
  return queue.playerIds.find((id) => available.has(id) && state.players.some((p) => p.id === id));
}

function autoDraftPlayerId(state: LeagueState, pickingTeamId: string): string | undefined {
  // A class the user queued from a mock comes first for their own picks. Gone? The next queued player, then the usual logic.
  const queued = queuedDraftPick(state, pickingTeamId);
  if (queued) return queued;
  // A team that called the user to trade up for someone takes him if he's still there.
  if (pickingTeamId !== state.userTeamId && state.draftCallLog?.length) {
    const year = state.currentDraftYear ?? state.season;
    const pursued = state.draftCallLog.find(c =>
      c.teamId === pickingTeamId && c.draftYear === year && state.freeAgents.includes(c.playerId)
      && state.players.some(p => p.id === c.playerId));
    if (pursued) return pursued.playerId;
  }
  const totalPicks = state.draftPickOrder?.length || state.teams.length * 7;
  // Clamp to >=1: historical-era saves can carry a draftOrder longer than draftPickOrder (stale totalPicks), which made this go <=0 and surface a phantom "pick #0". (football-draft-pick-zero)
  const overallPick = Math.max(1, totalPicks - state.draftOrder.length + 1);
  const round = Math.ceil(overallPick / state.teams.length);

  // Validate any returned pid actually resolves to a real player in state.players.
  // Without this guard, an orphaned ID in freeAgents leads to "ghost picks" in
  // the draft results table (team shows but player is "--").
  const playerExists = (id: string | undefined): boolean => {
    if (!id) return false;
    return state.players.some(p => p.id === id);
  };

  // Mock first-round picks: use mock in round 1, with ~40% BPA deviation
  // Real NFL mocks are ~50-60% accurate — top 5 picks more predictable
  if (round === 1 && state.nflMockDraft && state.nflMockDraft.length > 0) {
    const availableIds = new Set(state.freeAgents);

    // Find the mock pick for this overall pick number — only consider it valid
    // if both freeAgents has it AND a real player exists for the id.
    const mockForPick = state.nflMockDraft.find(m => m.pickNum === overallPick);
    let mockPickId: string | undefined;

    if (mockForPick && availableIds.has(mockForPick.playerId) && playerExists(mockForPick.playerId)) {
      mockPickId = mockForPick.playerId;
    }
    if (!mockPickId) {
      for (const mock of state.nflMockDraft) {
        if (availableIds.has(mock.playerId) && playerExists(mock.playerId)) {
          mockPickId = mock.playerId;
          break;
        }
      }
    }

    if (mockPickId) {
      // Pick 1: ALWAYS use mock (guaranteed #1 overall)
      if (overallPick === 1) return mockPickId;
      if (Math.random() < mockFollowChance(overallPick)) return mockPickId;
    }
  }

  const roster = state.players.filter((player) => player.teamId === pickingTeamId);
  const teamCtx = teamContextFromRoster(
    roster.map((player) => ({
      position: player.position,
      overall: player.ratings.overall,
      experience: player.experience,
      potential: player.potential,
    })),
    POSITIONS,
  );

  let prospects = state.freeAgents
    .map((id) => state.players.find((player) => player.id === id))
    .filter((player): player is Player => Boolean(player))
    .filter((player) => player.experience === 0);
  // Fallback: if experience filter killed all prospects, include all free agents
  if (prospects.length === 0) {
    prospects = state.freeAgents
      .map((id) => state.players.find((player) => player.id === id))
      .filter((player): player is Player => Boolean(player));
  }
  if (prospects.length === 0) {
    // Last resort: if no BPA prospects found in round 1, fall back to mock pick
    if (round === 1 && state.nflMockDraft && state.nflMockDraft.length > 0) {
      const availableIds = new Set(state.freeAgents);
      for (const mock of state.nflMockDraft) {
        if (availableIds.has(mock.playerId)) return mock.playerId;
      }
    }
    return undefined;
  }

  const ranked = rankProspects(
    prospects.map((p) => ({ id: p.id, position: p.position, overall: p.ratings.overall, potential: p.potential })),
    teamCtx,
  );

  // Walk down the ranked list — return the first one whose player exists.
  for (const r of ranked) {
    if (playerExists(r.playerId)) return r.playerId;
  }

  // Safety net: fall back to mock pick for round 1
  if (round === 1 && state.nflMockDraft && state.nflMockDraft.length > 0) {
    const availableIds = new Set(state.freeAgents);
    for (const mock of state.nflMockDraft) {
      if (availableIds.has(mock.playerId) && playerExists(mock.playerId)) return mock.playerId;
    }
  }

  // Last resort for any round: pick the first free agent that exists
  for (const id of state.freeAgents) {
    if (playerExists(id)) return id;
  }

  return undefined;
}

// ---------------------------------------------------------------------------
// Injury helpers (PRD-09)
// ---------------------------------------------------------------------------

const INJURY_TYPES: { type: string; minWeeks: number; maxWeeks: number; prob: number }[] = [
  { type: 'Sprain', minWeeks: 1, maxWeeks: 2, prob: 0.50 },
  { type: 'Muscle Pull', minWeeks: 2, maxWeeks: 4, prob: 0.25 },
  { type: 'Fracture', minWeeks: 4, maxWeeks: 8, prob: 0.15 },
  { type: 'ACL Tear', minWeeks: 10, maxWeeks: 10, prob: 0.10 },
];

function rollInjuryType(): { type: string; weeksLeft: number } {
  const r = Math.random();
  let cumulative = 0;
  for (const entry of INJURY_TYPES) {
    cumulative += entry.prob;
    if (r < cumulative) {
      const weeksLeft = entry.minWeeks + Math.floor(Math.random() * (entry.maxWeeks - entry.minWeeks + 1));
      return { type: entry.type, weeksLeft };
    }
  }
  return { type: 'Sprain', weeksLeft: 1 };
}

// Severity ordering for re-injury escalation. Picked to be monotonic: each
// entry is strictly worse than the previous.
const INJURY_SEVERITY_LADDER: { type: string; minWeeks: number; maxWeeks: number }[] = [
  { type: 'Sprain', minWeeks: 1, maxWeeks: 2 },
  { type: 'Strain', minWeeks: 2, maxWeeks: 4 },
  { type: 'Fracture', minWeeks: 4, maxWeeks: 8 },
  { type: 'ACL Tear', minWeeks: 10, maxWeeks: 14 },
];

/** Roll re-injury for each player who played through an injury in this game.
 *  Returns the updated player list plus a list of news entries describing each
 *  re-injury. A re-injury replaces the existing injury with one severity tier
 *  worse, and at least +50% longer than what was remaining. */
function rollReInjuries(
  players: Player[],
  teamRosterIds: Set<string>,
  gameLabel: string,
  season: number,
  week: number,
  userTeamId: string,
): { players: Player[]; news: NewsItem[] } {
  const news: NewsItem[] = [];
  const newPlayers = players.map(p => {
    if (!teamRosterIds.has(p.id)) return p;
    if (!p.playingThroughInjury || !p.injury || p.injury.weeksLeft <= 0) return p;
    const w = p.injury.weeksLeft;
    const chance = w >= 3 ? 0.25 : w === 2 ? 0.15 : 0.08;
    if (Math.random() >= chance) return p;
    // Escalate severity by one tier (capped at the worst)
    const currentTierIdx = INJURY_SEVERITY_LADDER.findIndex(t => t.type === p.injury!.type);
    const nextTier = INJURY_SEVERITY_LADDER[Math.min(
      (currentTierIdx >= 0 ? currentTierIdx : 0) + 1,
      INJURY_SEVERITY_LADDER.length - 1,
    )];
    // +50% longer than the current weeksLeft, or the tier's minimum — whichever is larger
    const minWeeks = Math.max(nextTier.minWeeks, Math.ceil(w * 1.5));
    const maxWeeks = Math.max(minWeeks, nextTier.maxWeeks);
    const newWeeks = minWeeks + Math.floor(Math.random() * (maxWeeks - minWeeks + 1));
    news.push(makeNews({
      season,
      week,
      type: 'injury',
      teamId: p.teamId ?? undefined,
      playerIds: [p.id],
      headline: `${p.firstName} ${p.lastName} re-injured playing through — ${nextTier.type}, out ${newWeeks} week${newWeeks > 1 ? 's' : ''}.`,
      body: `${p.firstName} ${p.lastName} aggravated an existing ${p.injury.type} in ${gameLabel} and now has a ${nextTier.type}. Expected to miss ${newWeeks} week${newWeeks > 1 ? 's' : ''}.`,
      isUserTeam: p.teamId === userTeamId,
    }));
    // Logged as a fresh injury to the same part, so aggravating it can leave a mark.
    const reInjury = { type: nextTier.type, weeksLeft: newWeeks, part: p.injury.part };
    return applyNewInjury({ ...p, playingThroughInjury: false }, reInjury, season).player;
  });
  return { players: newPlayers, news };
}

/** Decrement each injured player's weeksLeft by `weeks`, clearing the injury
 *  when it reaches 0. Used during playoffs where the regular-season weekly
 *  tick doesn't run. Also clears the playingThroughInjury flag when the
 *  injury finishes healing. */
function decrementInjuryWeeks(players: Player[], weeks: number): Player[] {
  if (weeks <= 0) return players;
  return players.map(p => {
    if (!p.injury || p.injury.weeksLeft <= 0) return p;
    const newLeft = p.injury.weeksLeft - weeks;
    if (newLeft <= 0) return { ...p, injury: null, playingThroughInjury: false };
    return { ...p, injury: { ...p.injury, weeksLeft: newLeft } };
  });
}

/** "an ankle sprain", "an ACL tear", "a hamstring pull" for a headline. */
function injuryPhrase(inj: NewInjury): string {
  const label = injuryLabel(inj.type, inj.part);
  const text = label.startsWith('ACL') ? label : label.toLowerCase();
  return `${/^[aeiouAEIOU]/.test(text) ? 'an' : 'a'} ${text}`;
}

function generateInjuries(
  players: Player[],
  playerIdsWhoPlayed: Set<string>,
  season: number,
): Map<string, NewInjury> {
  const injuries = new Map<string, NewInjury>();
  for (const p of players) {
    if (!playerIdsWhoPlayed.has(p.id)) continue;
    if (p.injury && p.injury.weeksLeft > 0) continue;
    // Tuned 0.012 → 0.0085 on 4/29 (its.camare report). The 4/28 evening
    // play-distribution rewrite now credits stats to more players per
    // game (RB2/RB3 carries, WR3/4 targets, CB rotations), which expands
    // playerIdsWhoPlayed by ~30-40% and proportionally inflated weekly
    // injuries even though the per-player chance was unchanged. Scaling
    // back to land roughly on the 4/26 baseline of ~3-7 IR placements
    // per team per season.
    let chance = 0.0085;
    if (p.age >= 30) chance *= 1.3;
    if (p.ratings.stamina < 60) chance *= 1.2;
    // Hidden durability trait (0.6×–1.8×, league average ~1.0). Also covers
    // the "Injury history" draft label, which pins a player to a bad tier.
    chance *= durabilityInjuryMult(p);
    if (Math.random() < chance) {
      // Body part: leans toward one he has already hurt.
      const inj = rollInjuryType();
      injuries.set(p.id, { ...inj, part: rollBodyPart(inj.type, p.injuryLog, season) });
    }
  }
  return injuries;
}

// ---------------------------------------------------------------------------
// News helpers (PRD-08)
// ---------------------------------------------------------------------------

function makeNews(fields: Omit<NewsItem, 'id'>): NewsItem {
  return { id: uuid(), ...fields };
}

/**
 * News for the records and round career numbers the user's players passed in
 * the games just committed (Player Arcs). `recordBreaks` reports a mark only
 * in the change that broke it, so each one is posted once.
 */
function recordBreakNews(state: LeagueState, newPlayers: Player[]): NewsItem[] {
  try {
    return recordBreaks(state, { ...state, players: newPlayers }).map(c => makeNews({
      season: state.season,
      week: state.week,
      type: 'milestone',
      teamId: state.userTeamId ?? undefined,
      playerIds: [c.playerId],
      headline: `${breakHeadline(c)}.`,
      body: breakDetail(c),
      isUserTeam: true,
    }));
  } catch {
    return [];
  }
}

function generateWeekNews(
  state: LeagueState,
  updatedGames: GameResult[],
  newInjuries: Map<string, NewInjury>,
): NewsItem[] {
  const news: NewsItem[] = [];
  const { season, week, userTeamId, players, teams } = state;

  // Top passer of the week
  let topPasser: { playerId: string; yards: number; teamId: string; game: GameResult } | null = null;
  for (const game of updatedGames) {
    for (const [pid, stats] of Object.entries(game.playerStats)) {
      if ((stats.passYards ?? 0) > (topPasser?.yards ?? 250)) {
        const p = players.find(pl => pl.id === pid);
        if (p && p.teamId) {
          topPasser = { playerId: pid, yards: stats.passYards ?? 0, teamId: p.teamId, game };
        }
      }
    }
  }
  if (topPasser) {
    const p = players.find(pl => pl.id === topPasser!.playerId);
    const t = teams.find(t => t.id === topPasser!.teamId);
    if (p && t) {
      const g = topPasser.game;
      const isHome = g.homeTeamId === t.id;
      const teamScore = isHome ? g.homeScore : g.awayScore;
      const oppScore = isHome ? g.awayScore : g.homeScore;
      const oppTeam = teams.find(ot => ot.id === (isHome ? g.awayTeamId : g.homeTeamId));
      const result = teamScore > oppScore ? 'win' : teamScore < oppScore ? 'loss' : 'tie';
      const resultText = result === 'win' ? `${teamScore}-${oppScore} win` : result === 'loss' ? `${oppScore}-${teamScore} loss` : `${teamScore}-${oppScore} tie`;
      news.push(makeNews({
        season, week, type: 'performance',
        teamId: t.id,
        playerIds: [p.id],
        headline: `${p.firstName} ${p.lastName} threw for ${topPasser.yards} yards in ${t.abbreviation}'s ${resultText} against ${oppTeam?.abbreviation ?? 'opponent'}.`,
        isUserTeam: t.id === userTeamId,
      }));
    }
  }

  // Injury news for notable players
  for (const [pid, inj] of newInjuries.entries()) {
    const p = players.find(pl => pl.id === pid);
    if (p && p.teamId && p.ratings.overall >= 75) {
      const t = teams.find(t => t.id === p.teamId);
      if (t) {
        news.push(makeNews({
          season, week, type: 'injury',
          teamId: t.id,
          playerIds: [p.id],
          headline: `${p.firstName} ${p.lastName} suffered ${injuryPhrase(inj)}. Expected to miss ${inj.weeksLeft} week${inj.weeksLeft > 1 ? 's' : ''}.`,
          isUserTeam: t.id === userTeamId,
        }));
      }
    }
  }

  // Post-game report cards for user team games
  for (const game of updatedGames) {
    if (!game.played) continue;
    const isUserHome = game.homeTeamId === userTeamId;
    const isUserAway = game.awayTeamId === userTeamId;
    if (!isUserHome && !isUserAway) continue;

    const ut = teams.find(t => t.id === userTeamId);
    const oppId = isUserHome ? game.awayTeamId : game.homeTeamId;
    const ot = teams.find(t => t.id === oppId);
    if (!ut || !ot) continue;

    const userScore = isUserHome ? game.homeScore : game.awayScore;
    const oppScore = isUserHome ? game.awayScore : game.homeScore;
    const margin = Math.abs(userScore - oppScore);
    const won = userScore > oppScore;
    const tied = userScore === oppScore;
    const resultWord = won ? 'defeat' : tied ? 'tie' : 'fall to';

    const headline = `${ut.abbreviation} ${resultWord} ${ot.abbreviation} ${userScore}\u2013${oppScore}`;

    const performers: { name: string; line: string }[] = [];
    for (const [pid, stats] of Object.entries(game.playerStats)) {
      const p = players.find(pl => pl.id === pid);
      if (!p || p.teamId !== userTeamId) continue;
      const s = stats as Record<string, number>;

      if (p.position === 'QB' && (s.passYards ?? 0) > 0) {
        const tds = s.passTDs ?? 0; const ints = s.interceptions ?? 0;
        performers.push({ name: `${p.firstName} ${p.lastName}`, line: `${s.passYards} yds, ${tds} TD${tds !== 1 ? 's' : ''}${ints > 0 ? `, ${ints} INT${ints !== 1 ? 's' : ''}` : ''} passing` });
      }
      if ((s.rushYards ?? 0) >= 40) {
        const tds = s.rushTDs ?? 0;
        performers.push({ name: `${p.firstName} ${p.lastName}`, line: `${s.rushYards} yds${tds > 0 ? `, ${tds} TD${tds !== 1 ? 's' : ''}` : ''} rushing` });
      }
      if ((s.receivingYards ?? 0) >= 40) {
        const rec = s.receptions ?? 0; const tds = s.receivingTDs ?? 0;
        performers.push({ name: `${p.firstName} ${p.lastName}`, line: `${rec} rec, ${s.receivingYards} yds${tds > 0 ? `, ${tds} TD${tds !== 1 ? 's' : ''}` : ''}` });
      }
      if ((s.sacks ?? 0) >= 1) performers.push({ name: `${p.firstName} ${p.lastName}`, line: `${s.sacks} sack${(s.sacks ?? 0) !== 1 ? 's' : ''}` });
      if ((s.defensiveINTs ?? 0) >= 1) performers.push({ name: `${p.firstName} ${p.lastName}`, line: `${s.defensiveINTs} INT${(s.defensiveINTs ?? 0) !== 1 ? 's' : ''}` });
    }
    const topPerformers = performers.slice(0, 4);

    const seed = season * 10000 + week * 100 + (won ? 1 : 0);
    const coachQuotes = won
      ? margin >= 21 ? [`"Complete performance on both sides of the ball."`, `"That's our standard. We brought it tonight."`, `"Dominant effort. Proud of these guys."`, `"Everything clicked today. That's championship football."`]
      : margin >= 10 ? [`"Solid win. We controlled the game start to finish."`, `"Really pleased with how we executed the game plan."`, `"The guys came out focused. That's what good teams do."`, `"Good complementary football. Defense and offense both showed up."`]
      : [`"Gutsy win. These close ones build character."`, `"That was a dogfight. Respect to ${ot.abbreviation} — they made us earn it."`, `"Finding ways to win tight games — that's growth."`, `"We kept our composure in a tough environment."`]
      : tied ? [`"Frustrating not to close that out."`, `"A tie feels like a loss when you had chances to win."`]
      : margin >= 21 ? [`"That's on me. I have to put our guys in better positions."`, `"Embarrassing. We got outcoached and outplayed."`, `"No excuses. We weren't prepared and it showed."`, `"Unacceptable. We'll be making changes this week."`]
      : margin >= 10 ? [`"We were outmatched today. Back to the drawing board."`, `"${ot.abbreviation} was the better team. We have to respond."`, `"Too many mistakes. Can't beat good teams playing like that."`, `"Disappointing. We're better than what we showed today."`]
      : [`"We were in it until the end but couldn't finish."`, `"Close loss. We need to learn how to win these."`, `"Just didn't make the plays when it mattered."`, `"A few plays away. We'll get it corrected."`];

    const coachLine = coachQuotes[seed % coachQuotes.length];

    const record = ut.record;
    const totalGames = record.wins + record.losses;
    const winPct = totalGames > 0 ? record.wins / totalGames : 0.5;
    const fanReactions = won
      ? winPct >= 0.7 ? [`Fans chanting "Super Bowl!" as the stadium empties.`, `Electric atmosphere. Season ticket renewals through the roof.`]
      : winPct >= 0.4 ? [`A much-needed win gives the fanbase reason for optimism.`, `Solid crowd energy today. Fans starting to believe.`]
      : [`Fans relieved to finally see a W. "About time."`, `A rare bright spot in a tough season.`]
      : winPct <= 0.3 ? [`Boos rain down as the clock hits zero.`, `Sections of empty seats by the fourth quarter.`, `Fan frustration boiling over.`]
      : winPct <= 0.5 ? [`A quiet crowd files out. Patience wearing thin.`, `Mixed reactions from a fanbase searching for answers.`]
      : [`Stunned silence from a crowd that expected more.`, `Disappointing result for a team with higher aspirations.`];
    const fanLine = fanReactions[seed % fanReactions.length];

    const bodyLines: string[] = [];
    if (topPerformers.length > 0) {
      bodyLines.push('KEY PERFORMERS:');
      for (const perf of topPerformers) bodyLines.push(`\u2022 ${perf.name}: ${perf.line}`);
      bodyLines.push('');
    }
    bodyLines.push(`POSTGAME: ${coachLine} \u2014 ${ut.abbreviation} HC`);
    bodyLines.push('');
    bodyLines.push(`FANS: ${fanLine}`);

    const recapPlayerIds = topPerformers.map(perf => {
      const match = players.find(p => p.teamId === userTeamId && `${p.firstName} ${p.lastName}` === perf.name);
      return match?.id;
    }).filter((id): id is string => !!id);

    news.push(makeNews({ season, week, type: 'recap', teamId: userTeamId!, playerIds: recapPlayerIds, headline, body: bodyLines.join('\n'), isUserTeam: true }));
  }

  // Trade rumors (losing teams with high-OVR veterans, weeks 4-14)
  if (week >= 4 && week <= 14) {
    const rumorTemplates = [
      (team: string, player: string, pos: string) => `League sources: ${team} exploring trade options for ${pos} ${player}.`,
      (team: string, player: string, pos: string) => `Multiple teams have inquired about ${team}'s ${pos} ${player}, per sources.`,
      (team: string, player: string, pos: string) => `Don't be surprised if ${team} make ${pos} ${player} available before the deadline.`,
      (team: string, player: string, pos: string) => `Sources: ${team} "open to moving" ${pos} ${player} for the right package.`,
      (team: string, player: string, pos: string) => `Expect ${team} to shop ${pos} ${player} aggressively before the deadline.`,
      (team: string, player: string, pos: string) => `${team} reportedly listening to offers for ${pos} ${player} as they look toward the future.`,
    ];
    const losingTeams = teams.filter(t => t.id !== userTeamId && t.record.losses > t.record.wins + 2);
    let rumorCount = 0;
    for (const lt of losingTeams) {
      if (rumorCount >= 2) break;
      const tradeable = players.filter(p =>
        p.teamId === lt.id && p.ratings.overall >= 78 && p.age >= 27 && !p.retired
      ).sort((a, b) => b.ratings.overall - a.ratings.overall);
      if (tradeable.length === 0) continue;
      const target = tradeable[0];
      const rumorSeed = season * 10000 + week * 100 + lt.id.charCodeAt(0);
      const template = rumorTemplates[rumorSeed % rumorTemplates.length];
      news.push(makeNews({
        season, week, type: 'rumor',
        teamId: lt.id,
        playerIds: [target.id],
        headline: template(`${lt.city} ${lt.name}`, `${target.firstName} ${target.lastName}`, target.position),
        isUserTeam: false,
      }));
      rumorCount++;
    }
  }

  // Stat milestones
  const milestoneChecks: { stat: keyof PlayerStats; threshold: number; label: string }[] = [
    { stat: 'passYards', threshold: 3000, label: 'passing yards' },
    { stat: 'passYards', threshold: 4000, label: 'passing yards' },
    { stat: 'rushYards', threshold: 1000, label: 'rushing yards' },
    { stat: 'receivingYards', threshold: 1000, label: 'receiving yards' },
    { stat: 'sacks', threshold: 10, label: 'sacks' },
    { stat: 'passTDs', threshold: 30, label: 'passing touchdowns' },
    { stat: 'rushTDs', threshold: 10, label: 'rushing touchdowns' },
    { stat: 'defensiveINTs', threshold: 7, label: 'interceptions' },
  ];
  for (const game of updatedGames) {
    if (!game.played) continue;
    for (const [pid, gameStats] of Object.entries(game.playerStats)) {
      const p = players.find(pl => pl.id === pid);
      if (!p || !p.teamId) continue;
      for (const m of milestoneChecks) {
        const prevStat = (p.stats[m.stat] as number) ?? 0;
        const gameStat = ((gameStats as Record<string, number>)[m.stat]) ?? 0;
        const newTotal = prevStat + gameStat;
        if (prevStat < m.threshold && newTotal >= m.threshold) {
          const t = teams.find(tm => tm.id === p.teamId);
          news.push(makeNews({
            season, week, type: 'milestone',
            teamId: p.teamId!,
            playerIds: [p.id],
            headline: `${p.firstName} ${p.lastName} reaches ${newTotal.toLocaleString()} ${m.label} this season${t ? ` for the ${t.city} ${t.name}` : ''}.`,
            isUserTeam: p.teamId === userTeamId,
          }));
        }
      }
    }
  }

  // Upsets: lower-OVR team wins by 10+
  for (const game of updatedGames) {
    if (!game.played) continue;
    const homeTeam = teams.find(t => t.id === game.homeTeamId);
    const awayTeam = teams.find(t => t.id === game.awayTeamId);
    if (!homeTeam || !awayTeam) continue;
    const homeRoster = players.filter(p => p.teamId === game.homeTeamId);
    const awayRoster = players.filter(p => p.teamId === game.awayTeamId);
    const homeOvr = homeRoster.reduce((s, p) => s + p.ratings.overall, 0) / Math.max(1, homeRoster.length);
    const awayOvr = awayRoster.reduce((s, p) => s + p.ratings.overall, 0) / Math.max(1, awayRoster.length);
    const margin = Math.abs(game.homeScore - game.awayScore);
    if (margin >= 10) {
      const winner = game.homeScore > game.awayScore ? homeTeam : awayTeam;
      const loser = game.homeScore > game.awayScore ? awayTeam : homeTeam;
      const winnerOvr = game.homeScore > game.awayScore ? homeOvr : awayOvr;
      const loserOvr = game.homeScore > game.awayScore ? awayOvr : homeOvr;
      if (winnerOvr < loserOvr - 5) {
        const winScore = game.homeScore > game.awayScore ? game.homeScore : game.awayScore;
        const loseScore = game.homeScore > game.awayScore ? game.awayScore : game.homeScore;
        news.push(makeNews({
          season, week, type: 'performance',
          teamId: winner.id,
          headline: `Upset alert: ${winner.abbreviation} defeated ${loser.abbreviation} ${winScore}-${loseScore}.`,
          isUserTeam: winner.id === userTeamId || loser.id === userTeamId,
        }));
      }
    }
  }

  return news;
}

// The trade value formula (playerTradeValue, positionalNeedMultiplier,
// playerTradeValueForTeam, pickTradeValue) lives in ./tradeEvaluator, next to
// the evaluator that judges offers with it. Re-exported below for old importers.

/** Generates a position-by-position preview grade for the upcoming draft class.
 *  Uses a fresh sample-generated draft class to preview class quality without
 *  committing to specific players. The actual class is generated at draft time.
 *
 *  Exported 5/25 (its_camare07 5/16 msg 1505029205602205797): the
 *  draft-preview page renders multiple future years (+0/+1/+2) using this
 *  generator on-demand. Calls are cheap (single generateDraftClass +
 *  small math) but the function is pure relative to its season arg, so
 *  the page memoizes results.
 */
export function generateDraftClassPreview(season: number, strength?: DraftClassStrength): { season: number; groups: { position: string; grade: string; depthNote: string; ovrLow: number; ovrHigh: number; topOvr: number }[] } {
  // Generate a sample class to estimate quality distributions
  const sample = generateDraftClass(224, { chaosDraft: false, strength });
  const POSITIONS_TO_RATE: Position[] = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S'];

  function gradeFromOvrs(ovrs: number[]): { grade: string; depthNote: string; ovrLow: number; ovrHigh: number; topOvr: number } {
    if (ovrs.length === 0) {
      return { grade: 'C', depthNote: 'No prospects available', ovrLow: 0, ovrHigh: 0, topOvr: 0 };
    }
    const sorted = [...ovrs].sort((a, b) => b - a);
    const top1 = sorted[0];
    const top3Avg = sorted.slice(0, 3).reduce((s, v) => s + v, 0) / Math.min(3, sorted.length);
    const top10 = sorted.slice(0, 10);
    const top10Avg = top10.reduce((s, v) => s + v, 0) / top10.length;
    const startersCount = ovrs.filter(o => o >= 70).length;

    // Composite score: top1 weighted more, then top3, then top10
    const composite = top1 * 0.4 + top3Avg * 0.35 + top10Avg * 0.25;

    let grade: string;
    if (composite >= 86) grade = 'A+';
    else if (composite >= 82) grade = 'A';
    else if (composite >= 79) grade = 'A-';
    else if (composite >= 76) grade = 'B+';
    else if (composite >= 73) grade = 'B';
    else if (composite >= 70) grade = 'B-';
    else if (composite >= 67) grade = 'C+';
    else if (composite >= 64) grade = 'C';
    else grade = 'C-';

    let depthNote: string;
    if (top1 >= 85 && startersCount >= 8) depthNote = 'Loaded class — elite top, deep pool';
    else if (top1 >= 85 && startersCount < 5) depthNote = 'Strong top-end talent, limited depth';
    else if (top1 < 75 && startersCount >= 8) depthNote = 'Thin at the top, good depth';
    else if (startersCount >= 6) depthNote = 'Deep class with several starters';
    else if (top1 >= 80) depthNote = 'A few quality prospects, weak depth';
    else depthNote = 'Weak class overall — developmental prospects';

    // OVR range covers the top-10 prospects at this position with a small noise
    // pad so the range feels like a scouting estimate rather than a hard number.
    const top10Min = Math.min(...top10);
    return {
      grade,
      depthNote,
      ovrLow: Math.max(40, top10Min - 1),
      ovrHigh: Math.min(95, top1 + 1),
      topOvr: top1,
    };
  }

  const groups = POSITIONS_TO_RATE.map(pos => {
    const posOvrs = sample.filter(p => p.position === pos).map(p => p.ratings.overall);
    const result = gradeFromOvrs(posOvrs);
    return { position: pos, ...result };
  });

  return { season, groups };
}

// ---------------------------------------------------------------------------
// Scouting helpers (PRD-07)
// ---------------------------------------------------------------------------

/**
 * Scouting noise system — rank-aware variance.
 *
 * Top prospects are well-known commodities (low noise).
 * Later picks have more uncertainty, making scouting valuable.
 *
 * Base OVR error by tier (Entry scouting, level 0):
 *   Top 10:    ±6-9    (everyone knows the top talent)
 *   Picks 11-32: ±8-12
 *   Day 2 (33-100): ±11-17
 *   Late/UDFA (100+): ±15-23
 *
 * Pro scouting (level 1) cuts error by ~55%.
 * Elite scouting (level 2) cuts error by ~80%.
 * Deep Scout narrows to ±2 and re-centers on true OVR.
 *
 * Bust/boom flags (~5% of top-20, ~4% of picks 40-80) add extra noise.
 */

/** Simple hash from player ID + salt */
type NewScoutingState = NonNullable<LeagueState['scoutingState']>;
function migrateScoutingState(raw: LeagueState['scoutingState']): NewScoutingState {
  if (raw && 'filmReviews' in raw) return raw as NewScoutingState;
  return { scoutPoints: (raw as any)?.scoutPoints ?? 10, maxScoutPoints: (raw as any)?.maxScoutPoints ?? 20, filmReviews: {}, inPersonEvals: {}, inPersonEvalCount: 0, fullEvals: {}, fullEvalCount: 0 };
}

function seedFromId(id: string, salt = 0): number {
  let h = salt;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/** Deterministic hash from player ID → stable noise factor in [-1, 1] */
function playerNoiseDirection(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  const h2 = ((h * 2654435769) >>> 0) / 4294967296;
  const u1 = Math.max(0.001, h2);
  const h3 = (((h * 1103515245 + 12345) >>> 0) & 0x7fffffff) / 2147483647;
  const u2 = h3;
  const gaussian = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return Math.max(-2.5, Math.min(2.5, gaussian));
}

/** Deterministic bust/boom flag based on player ID */
function playerBustBoomRoll(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = ((h << 5) - h + id.charCodeAt(i)) | 0;
  }
  return ((h * 48271) >>> 0) / 4294967296; // [0, 1)
}

/** Base error for a prospect at a given true rank.
 *  Wide enough that scouting always adds meaningful value.
 *  Deep scouting narrows to ±2. */
function baseErrorForRank(rank: number): number {
  if (rank <= 10) return 6 + Math.min(3, rank * 0.3);            // ±6-9
  if (rank <= 32) return 8 + Math.min(4, (rank - 10) * 0.18);    // ±8-12
  if (rank <= 100) return 11 + Math.min(6, (rank - 32) * 0.09);  // ±11-17
  return 15 + Math.min(8, (rank - 100) * 0.05);                   // ±15-23
}

/** Scouting level multipliers — how much error is retained.
 *  Entry: wide ranges, Pro: moderate, Elite: tight. */
const SCOUTING_LEVEL_MULT = [1.0, 0.45, 0.20]; // Entry, Pro, Elite

function computeScoutingData(
  prospects: Player[],
  scoutingLevel: number,
): Record<string, { scoutedOvr: number; error: number; deepScouted: boolean }> {
  // Sort by true OVR (desc) to determine true rank tiers — K/P deprioritized
  const sorted = [...prospects].sort((a, b) => {
    const aAdj = (a.position === 'K' || a.position === 'P') ? a.ratings.overall * 0.5 : a.ratings.overall;
    const bAdj = (b.position === 'K' || b.position === 'P') ? b.ratings.overall * 0.5 : b.ratings.overall;
    return bAdj - aAdj;
  });
  const trueRankMap = new Map<string, number>();
  sorted.forEach((p, i) => trueRankMap.set(p.id, i + 1));

  const levelMult = SCOUTING_LEVEL_MULT[scoutingLevel] ?? 1.0;
  const data: Record<string, { scoutedOvr: number; error: number; deepScouted: boolean }> = {};

  for (const p of prospects) {
    const trueRank = trueRankMap.get(p.id) ?? 100;
    const rawError = baseErrorForRank(trueRank);
    const error = Math.max(1, Math.round(rawError * levelMult));

    // Deterministic noise direction — stable across scouting levels
    const direction = playerNoiseDirection(p.id);
    const normalizedDir = direction / 2.5; // [-1, 1]

    // Bust/boom: rare chance of extra noise
    const bbRoll = playerBustBoomRoll(p.id);
    let extraNoise = 0;
    if (trueRank <= 20 && bbRoll < 0.06) {
      // ~6% bust flag on top-20: scouted OVR drops 8-15 points
      extraNoise = -(8 + Math.round(bbRoll * 100)); // deterministic drop
    } else if (trueRank >= 40 && trueRank <= 80 && bbRoll > 0.96) {
      // ~4% boom flag on picks 40-80: scouted OVR rises 8-12 points
      extraNoise = 8 + Math.round((1 - bbRoll) * 100);
    }
    // Scouting reduces bust/boom noise too
    const scaledExtra = Math.round(extraNoise * levelMult);

    const noise = Math.round(normalizedDir * error) + scaledExtra;
    const scoutedOvr = Math.max(20, Math.min(99, p.ratings.overall + noise));
    data[p.id] = { scoutedOvr, error, deepScouted: false };
  }
  return data;
}

// ---------------------------------------------------------------------------
// Re-signing helpers (PRD-03)
// ---------------------------------------------------------------------------

// estimateSalary is now imported from ./salary.ts (re-exported above for external consumers)

/** estimateSalary with cap inflation derived from a team's current salary cap */
function marketSalary(p: Player, teamCap: number): number {
  return estimateSalary(p.ratings.overall, p.position, p.age, p.potential, capInflationFactor(teamCap));
}

/** Compute franchise tag salary: blended positional average scaled by the player's quality.
 *  For elite players (OVR 85+), this equals the top-5 positional average (like the real league).
 *  For average or below players, the tag is capped at a reasonable multiple of their market value
 *  so you don't see a 49 OVR player commanding $36M on a tag.
 */
/**
 * Recalculate a team's totalPayroll from scratch using actual roster contracts + dead cap.
 * Prevents payroll drift from incremental tracking errors.
 */
export function recalculateTeamPayroll(team: Team, allPlayers: Player[]): number {
  const rosterPayroll = team.roster.reduce((sum, pid) => {
    const p = allPlayers.find(pl => pl.id === pid);
    if (!p || p.retired) return sum;
    return sum + getCapHit(p.contract);
  }, 0);
  // Coaching buyouts (isCoaching) are owner-budget expenses, not cap hits —
  // like the real NFL, coach pay never counts against the salary cap.
  const deadCapTotal = (team.deadCap ?? []).filter(dc => !dc.isCoaching).reduce((sum, dc) => sum + dc.amount, 0);
  return Math.round((rosterPayroll + deadCapTotal) * 10) / 10;
}

/**
 * Next season's committed payroll during the re-signing window: the normal
 * payroll (active-roster cap hits + dead cap) minus the cap hits of players
 * still waiting on a re-sign decision, whose deals end with the season just
 * played. This is the number the re-sign screen and the top bar show cap space
 * against, so every re-sign action (walk, re-sign, tag) recomputes it from
 * scratch instead of nudging totalPayroll by a delta.
 *
 * Only players on the active roster are subtracted: practice-squad and IR
 * players were never in the payroll, so they must not be taken out of it
 * either (doing that inflated cap space, which then fell back when they
 * walked).
 */
export function resigningPhasePayroll(team: Team, allPlayers: Player[], pendingIds: Iterable<string>): number {
  const pending = new Set(pendingIds);
  const pendingCapHits = team.roster.reduce((sum, pid) => {
    if (!pending.has(pid)) return sum;
    const p = allPlayers.find(pl => pl.id === pid);
    if (!p || p.retired) return sum;
    return sum + getCapHit(p.contract);
  }, 0);
  return Math.round((recalculateTeamPayroll(team, allPlayers) - pendingCapHits) * 10) / 10;
}

/** True while the player is waiting on a re-sign decision: his contract ends
 *  with the season just played, so letting him go costs no dead money. */
export function isPendingResign(
  state: { phase: string; resigningPlayers?: { playerId: string }[] },
  playerId: string,
): boolean {
  return state.phase === 'resigning' && (state.resigningPlayers ?? []).some(e => e.playerId === playerId);
}

export function computeFranchiseTagSalary(position: Position, players: Player[], taggedPlayer?: Player): number {
  const posPlayers = players
    .filter(p => p.position === position && p.teamId && !p.retired)
    .sort((a, b) => b.contract.salary - a.contract.salary);
  const top5 = posPlayers.slice(0, 5);
  if (top5.length === 0) return LEAGUE_MINIMUM_SALARY;
  const positionalAvg = top5.reduce((sum, p) => sum + p.contract.salary, 0) / top5.length;

  // If no specific player provided, return the raw positional average
  if (!taggedPlayer) return Math.round(positionalAvg * 10) / 10;

  // Franchise tag = guaranteed 1-year deal at a modest premium over market value.
  // It should be competitive with (slightly above) the player's asking price,
  // making it a viable "guaranteed retention" tool vs. the negotiation risk of extending.
  // Elite players: tag approaches the top-5 positional average (real NFL formula).
  // Others: tag = market value + small premium (5-15%).
  // Market value — franchise tag is based on top-5 positional averages which already
  // reflect cap inflation through existing contracts, so no explicit inflation needed here.
  const playerMarket = estimateSalary(taggedPlayer.ratings.overall, taggedPlayer.position, taggedPlayer.age, taggedPlayer.potential);
  const ovr = taggedPlayer.ratings.overall;

  let tag: number;
  if (ovr >= 85) {
    // True elite: top-5 positional average (but floor at market + 10%)
    tag = Math.max(positionalAvg, playerMarket * 1.10);
  } else if (ovr >= 75) {
    // Very good: blend between market and positional average
    const blend = (ovr - 75) / 10; // 0 at 75, 1 at 85
    tag = playerMarket * (1.08 + blend * 0.07) // 108% to 115%
  } else {
    // Starters and below: small premium (5-8%) over market
    tag = playerMarket * (ovr >= 65 ? 1.08 : 1.05);
  }

  // Floor: at least market value
  tag = Math.max(tag, playerMarket);

  return Math.round(tag * 10) / 10;
}

/** Returns the price multiplier for the current FA day (1.0 on day 1, minimum 0.50 on day 30). */
export function faPriceDecay(faDay: number): number {
  if (faDay <= 5) return 1.0;
  if (faDay <= 15) return 1.0 - (faDay - 5) * 0.02;   // -2%/day → day 15 = 0.80
  if (faDay <= 25) return 0.80 - (faDay - 15) * 0.03;  // -3%/day → day 25 = 0.50
  return 0.50;                                           // floor at 50%
}

/** Assign a free-agency priority to a player based on deterministic seed. */
function assignFAPriority(player: Player): 'money' | 'winning' | 'role' | 'loyalty' {
  const seed = seedFromId(player.id, 42);
  // Weight by player attributes
  const isElite = player.ratings.overall >= 82;
  const isOld = player.age >= 31;
  const isYoung = player.age <= 25;
  const hasLoyalty = (player.experience ?? 0) >= 5;

  // Deterministic bucket from seed
  const bucket = seed % 100;

  if (isElite && isOld) {
    // Older elite players want rings
    if (bucket < 55) return 'winning';
    if (bucket < 80) return 'money';
    if (bucket < 95) return 'loyalty';
    return 'role';
  }
  if (isYoung) {
    // Young players want money or role
    if (bucket < 45) return 'money';
    if (bucket < 75) return 'role';
    if (bucket < 90) return 'winning';
    return 'loyalty';
  }
  if (hasLoyalty) {
    if (bucket < 30) return 'loyalty';
    if (bucket < 60) return 'money';
    if (bucket < 85) return 'winning';
    return 'role';
  }
  // Default distribution
  if (bucket < 40) return 'money';
  if (bucket < 65) return 'winning';
  if (bucket < 85) return 'role';
  return 'loyalty';
}

/** Determines which free agents refuse to negotiate with the user's team. */
function computeFARefusals(
  freeAgentIds: string[],
  players: Player[],
  userTeam: Team,
  faDay: number,
): string[] {
  const totalGames = userTeam.record.wins + userTeam.record.losses + userTeam.record.ties;
  const winPct = totalGames > 0 ? (userTeam.record.wins + userTeam.record.ties * 0.5) / totalGames : 0.5;
  const isBadTeam = winPct < 0.35;

  return freeAgentIds.filter(pid => {
    const p = players.find(pl => pl.id === pid);
    if (!p) return false;

    // Previously unhappy → always refuses initially
    if (p.mood < 40) {
      // But even unhappy players acquiesce over time
      if (faDay >= 15) {
        const hash = p.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
        const acquiesceChance = (faDay - 15) * 0.06;
        const acquiesceRoll = ((hash * 13 + faDay * 17) % 100) / 100;
        if (acquiesceRoll < acquiesceChance) return false;
      }
      return true;
    }

    // Bad team: some players refuse based on quality
    if (isBadTeam) {
      const eliteThreshold = p.ratings.overall >= 85 ? 0.60 : p.ratings.overall >= 75 ? 0.35 : 0.15;
      // Deterministic hash for stable refusal within a day
      const hash = p.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
      const roll = ((hash * 7 + faDay * 3) % 100) / 100;
      if (roll < eliteThreshold) {
        // Acquiesce: after day 15, growing chance they stop refusing
        if (faDay >= 15) {
          const acquiesceChance = (faDay - 15) * 0.06;
          const acquiesceRoll = ((hash * 13 + faDay * 17) % 100) / 100;
          if (acquiesceRoll < acquiesceChance) return false;
        }
        return true;
      }
    }

    return false;
  });
}

/** Starters a team fields at each position; anyone ranked inside this is not depth when he asks for a new deal. */
const RESIGN_STARTER_SLOTS: Partial<Record<Position, number>> = { WR: 3, OL: 5, DL: 4, LB: 3, CB: 3, S: 2 };

export function computeResigningEntry(player: Player, team: Team, teamRoster?: Player[], season?: number): ResigningEntry {
  const ci = capInflationFactor(team.salaryCap);
  // Recent awards raise the price (accoladePremium), capped at the position ceiling.
  const accolades = accoladePremium(player.awards, season);
  const floor = accoladeFloor(player.awards, player.position, season, ci);
  const withAccolades = (m: number) => Math.max(m, floor, Math.min(m * accolades, askCeiling(player.position, ci)));
  // Very unhappy players (mood < 20) refuse to re-sign entirely
  if (player.mood < 20) {
    const base = withAccolades(estimateSalary(player.ratings.overall, player.position, player.age, player.potential, ci, player.subPosition));
    return { playerId: player.id, askingSalary: Math.round(base * 10) / 10, askingYears: 1, refusesToResign: true };
  }

  const base = withAccolades(estimateSalary(player.ratings.overall, player.position, player.age, player.potential, ci, player.subPosition));
  const tg = team.record.wins + team.record.losses + team.record.ties;
  const winPct = tg > 0 ? (team.record.wins + team.record.ties * 0.5) / tg : 0.5;
  let mult = 1.0;
  // Winning teams get a small hometown discount; losing teams pay a premium
  if (winPct < 0.4) mult *= 1.10;
  else if (winPct > 0.65) mult *= 0.95;
  // Unhappy players (mood 20-40) demand a premium to stay
  if (player.mood < 30) mult *= 1.15;
  else if (player.mood < 40) mult *= 1.08;
  // Older players accept slight discounts but not massive ones
  if (player.age >= 32) mult *= 0.90;

  // Depth-chart role + potential dampener for low-tier vets.
  // Tyler-direct via Cowork chat 5/3: depth players at 56 OVR / Low POT were
  // pricing at $3-7M/yr (well above the real NFL vet-min ~$1.2M). The salary
  // curve in estimateSalary is OVR-anchored and doesn't see depth-chart role
  // or remaining upside, so 56-OVR backups priced like 56-OVR starters.
  // Two new factors:
  //   - depthRank: 1 = top OVR at this position on the team, 2 = next, 3+ = depth.
  //   - lowPotential: potential <= overall (no upside left, ceiling ~= snapshot).
  // Both are multiplicative dampeners applied only to the 3rd+ string + low-OVR
  // band so 1st-string starters and high-POT players are untouched.
  // depthRank is counted past the position's starters (RESIGN_STARTER_SLOTS): before 12/30 it was the raw
  // rank at the position, so a team's 3rd corner, 3rd receiver or 3rd-best lineman, all starters, were marked
  // down 40-60% as "depth".
  if (teamRoster && player.ratings.overall <= 65) {
    const sameSlot = teamRoster
      .filter(p => p.position === player.position && !p.retired)
      .sort((a, b) => b.ratings.overall - a.ratings.overall);
    const depthRank = Math.max(1, sameSlot.findIndex(p => p.id === player.id) + 1 - ((RESIGN_STARTER_SLOTS[player.position] ?? 1) - 1));
    const potentialUpside = (player.potential ?? player.ratings.overall) - player.ratings.overall;
    const lowPotential = potentialUpside <= 2;
    if (depthRank >= 3 && lowPotential) {
      mult *= 0.40; // capped depth
    } else if (depthRank >= 3) {
      mult *= 0.60; // depth-only (some upside)
    } else if (lowPotential && depthRank >= 2) {
      mult *= 0.75; // backup with no upside: gentler dampener
    }
  }

  let askingSalary = Math.round(Math.max(LEAGUE_MINIMUM_SALARY, base * mult) * 10) / 10;
  // K/P salary caps — scale with cap inflation
  if (player.position === 'K') askingSalary = Math.min(askingSalary, 4.0 * ci);
  if (player.position === 'P') askingSalary = Math.min(askingSalary, 2.5 * ci);
  // Re-round after the K/P caps: 2.5 * 1.07 = 2.6750000000000003 leaked into the UI.
  askingSalary = Math.round(askingSalary * 10) / 10;
  // Players want long-term security — asking for multi-year deals
  // makes the 1-year franchise tag a meaningful strategic trade-off
  const askingYears = player.age >= 34 ? 2
    : player.age >= 32 ? 3
    : player.age >= 30 ? 3 + (player.ratings.overall >= 70 ? 1 : 0) // 3-4yr
    : player.age >= 28 ? 4 + (player.ratings.overall >= 75 ? 1 : 0) // 4-5yr
    : player.ratings.overall >= 70 ? 4 + (player.age <= 26 ? 1 : 0) // good young: 4-5yr
    : 3 + (player.age <= 25 ? 1 : 0); // average young: 3-4yr
  return { playerId: player.id, askingSalary, askingYears };
}

/**
 * Compute holdout demands for under-contract players who are underpaid/unhappy.
 * Only applies to the user's team. Capped at 3 holdouts.
 */
function computeHoldoutDemands(players: Player[], userTeamId: string, season: number): HoldoutEntry[] {
  const candidates = players.filter(p =>
    p.teamId === userTeamId &&
    !p.retired &&
    !p.onIR &&
    p.contract.yearsLeft >= 2 && // must have 2+ years remaining
    !(p.lastRestructuredSeason !== undefined && season - p.lastRestructuredSeason < 2), // not recently restructured
  );

  const eligible: { player: Player; underpaidRatio: number }[] = [];

  for (const p of candidates) {
    const marketValue = estimateSalary(p.ratings.overall, p.position, p.age, p.potential);
    const underpaidRatio = marketValue / Math.max(0.5, p.contract.salary);

    // Must be significantly underpaid (market > 1.35x current salary)
    if (underpaidRatio < 1.35) continue;

    // Gate: low mood OR elite player
    if (p.mood >= 50 && p.ratings.overall < 85) continue;

    eligible.push({ player: p, underpaidRatio });
  }

  // Sort by underpaid ratio (most underpaid first), star priority
  eligible.sort((a, b) => {
    return b.underpaidRatio - a.underpaidRatio;
  });

  // Cap at 3
  const selected = eligible.slice(0, 3);

  return selected.map(({ player }) => {
    const marketValue = estimateSalary(player.ratings.overall, player.position, player.age, player.potential);
    // They want somewhere between market and 110% of market
    const demandedSalary = Math.round(marketValue * (1.0 + Math.random() * 0.1) * 10) / 10;
    const demandedYears = player.age >= 30 ? 2 : player.age >= 27 ? 3 : 4;
    return {
      playerId: player.id,
      demandedSalary,
      demandedYears,
      resolved: false,
    };
  });
}

/**
 * The user-team half of the playoffs → re-signing transition: expiring
 * contracts, their re-sign asks, and holdout demands. Shared by
 * advanceToResigning and acceptGmJob (a fired GM who takes a new job enters
 * re-signing with the new team's roster).
 */
function buildUserResigningSetup(
  players: Player[],
  rosterPlayers: Player[],
  userTeam: Team,
  season: number,
): { expiringPlayers: Player[]; resigningPlayers: ResigningEntry[]; holdoutDemands: HoldoutEntry[]; holdoutNews: NewsItem[] } {
  // Include players whose contract expires OR whose next year is all void years
  // (void year contracts need to be re-signed before they auto-void)
  const expiringPlayers = players.filter(p => {
    if (p.teamId !== userTeam.id || p.retired) return false;
    if (p.contract.yearsLeft === 1) return true;
    // Check if only 1 real year left (rest are void)
    if (p.contract.contractYears && p.contract.contractYears.length > 1) {
      const realYears = p.contract.contractYears.filter(y => !y.isVoidYear).length;
      if (realYears === 1) return true;
    }
    return false;
  });

  const userRoster = rosterPlayers.filter(p => p.teamId === userTeam.id && !p.retired);
  const resigningPlayers = expiringPlayers.map(p => computeResigningEntry(p, userTeam, userRoster, season));

  // Compute holdout demands for under-contract stars
  const holdoutDemands = computeHoldoutDemands(players, userTeam.id, season);
  const holdoutNews: NewsItem[] = holdoutDemands.map(h => {
    const hp = players.find(p => p.id === h.playerId);
    if (!hp) return null;
    return makeNews({
      season,
      week: 0,
      type: 'system',
      teamId: userTeam.id,
      playerIds: [h.playerId],
      headline: `${hp.firstName} ${hp.lastName} demands a new contract`,
      body: `The ${hp.position} is unhappy with his current deal ($${hp.contract.salary}M/yr) and wants $${h.demandedSalary}M/yr for ${h.demandedYears} years. He will hold out if denied.`,
      isUserTeam: true,
    });
  }).filter((n): n is NewsItem => n !== null);

  return { expiringPlayers, resigningPlayers, holdoutDemands, holdoutNews };
}

/** How far a team got in this season's bracket, in the owner-objective vocabulary. */
function playoffResultFor(bracket: PlayoffMatchup[] | null, teamId: string): string {
  if (!bracket) return 'missed';
  const inPlayoffs = bracket.some(m => m.homeTeamId === teamId || m.awayTeamId === teamId);
  if (!inPlayoffs) return 'missed';
  const sb = bracket.find(m => m.id === 'championship');
  if (sb?.winnerId === teamId) return 'champion';
  if (sb?.homeTeamId === teamId || sb?.awayTeamId === teamId) return 'runnerup';
  const confGames = bracket.filter(m => m.round === 3);
  if (confGames.some(m => m.homeTeamId === teamId || m.awayTeamId === teamId)) return 'conference';
  const divGames = bracket.filter(m => m.round === 2);
  if (divGames.some(m => m.homeTeamId === teamId || m.awayTeamId === teamId)) return 'divisional';
  return 'wildcard';
}

// ---------------------------------------------------------------------------
// Playoff helpers
// ---------------------------------------------------------------------------

function winPct(t: Team): number {
  const totalGames = t.record.wins + t.record.losses + t.record.ties;
  return totalGames > 0 ? (t.record.wins + t.record.ties * 0.5) / totalGames : 0;
}

function pointDiff(t: Team): number {
  return t.record.pointsFor - t.record.pointsAgainst;
}

function teamCompareFn(a: Team, b: Team): number {
  return winPct(b) - winPct(a) || pointDiff(b) - pointDiff(a);
}

function computePlayoffSeeds(teams: Team[]): { AC: string[]; NC: string[] } {
  const result: { AC: string[]; NC: string[] } = { AC: [], NC: [] };
  const divisions = ['North', 'South', 'East', 'West'] as const;

  for (const conf of ['AC', 'NC'] as const) {
    const confTeams = teams.filter(t => t.conference === conf);

    const divWinners = divisions
      .map(div => [...confTeams.filter(t => t.division === div)].sort(teamCompareFn)[0])
      .filter(Boolean)
      .sort(teamCompareFn);

    const divWinnerIds = new Set(divWinners.map(t => t.id));

    const wildCards = confTeams
      .filter(t => !divWinnerIds.has(t.id))
      .sort(teamCompareFn)
      .slice(0, 3);

    result[conf] = [...divWinners, ...wildCards].map(t => t.id);
  }

  return result;
}

function buildBracket(seeds: { AC: string[]; NC: string[] }, _teams: Team[]): import('@/types').PlayoffMatchup[] {
  const matchups: import('@/types').PlayoffMatchup[] = [];

  for (const conf of ['AC', 'NC'] as const) {
    const s = seeds[conf];
    const c = conf.toLowerCase();

    matchups.push({
      id: `${c}-wc-0`, round: 1, conference: conf,
      homeTeamId: s[1] ?? null, awayTeamId: s[6] ?? null,
      homeSeed: 2, awaySeed: 7,
      homeScore: null, awayScore: null, winnerId: null,
    });
    matchups.push({
      id: `${c}-wc-1`, round: 1, conference: conf,
      homeTeamId: s[2] ?? null, awayTeamId: s[5] ?? null,
      homeSeed: 3, awaySeed: 6,
      homeScore: null, awayScore: null, winnerId: null,
    });
    matchups.push({
      id: `${c}-wc-2`, round: 1, conference: conf,
      homeTeamId: s[3] ?? null, awayTeamId: s[4] ?? null,
      homeSeed: 4, awaySeed: 5,
      homeScore: null, awayScore: null, winnerId: null,
    });

    // Divisional round: no feedsFrom — re-seeded dynamically in propagateWinner
    // after all 3 WC games in the conference are decided.
    // #1 seed plays lowest remaining seed; other two winners play each other.
    matchups.push({
      id: `${c}-div-0`, round: 2, conference: conf,
      homeTeamId: s[0] ?? null, awayTeamId: null,
      homeSeed: 1, awaySeed: null,
      homeScore: null, awayScore: null, winnerId: null,
    });
    matchups.push({
      id: `${c}-div-1`, round: 2, conference: conf,
      homeTeamId: null, awayTeamId: null,
      homeSeed: null, awaySeed: null,
      homeScore: null, awayScore: null, winnerId: null,
    });

    matchups.push({
      id: `${c}-conf`, round: 3, conference: conf,
      homeTeamId: null, awayTeamId: null,
      homeSeed: null, awaySeed: null,
      homeScore: null, awayScore: null, winnerId: null,
      homeFeedsFrom: `${c}-div-0`,
      awayFeedsFrom: `${c}-div-1`,
      seedDeterminesHome: true,
    });
  }

  matchups.push({
    id: 'championship', round: 4, conference: 'Championship',
    homeTeamId: null, awayTeamId: null,
    homeSeed: null, awaySeed: null,
    homeScore: null, awayScore: null, winnerId: null,
    homeFeedsFrom: 'ac-conf',
    awayFeedsFrom: 'nc-conf',
  });

  return matchups;
}

function propagateWinner(
  matchups: import('@/types').PlayoffMatchup[],
  decidedId: string,
  winnerId: string,
  playoffSeeds: { AC: string[]; NC: string[] },
): import('@/types').PlayoffMatchup[] {
  const teamSeedMap = new Map<string, number>();
  for (const teamIds of Object.values(playoffSeeds)) {
    teamIds.forEach((id, idx) => teamSeedMap.set(id, idx + 1));
  }

  const winnerSeed = teamSeedMap.get(winnerId) ?? null;

  let result = matchups.map(m => {
    let updated = { ...m };

    if (m.homeFeedsFrom === decidedId) {
      updated = { ...updated, homeTeamId: winnerId, homeSeed: winnerSeed };
    }
    if (m.awayFeedsFrom === decidedId) {
      updated = { ...updated, awayTeamId: winnerId, awaySeed: winnerSeed };
    }

    if (
      updated.seedDeterminesHome &&
      updated.homeTeamId &&
      updated.awayTeamId &&
      (m.homeTeamId === null || m.awayTeamId === null)
    ) {
      const hs = teamSeedMap.get(updated.homeTeamId) ?? 99;
      const as_ = teamSeedMap.get(updated.awayTeamId) ?? 99;
      if (hs > as_) {
        [updated.homeTeamId, updated.awayTeamId] = [updated.awayTeamId!, updated.homeTeamId!];
        [updated.homeSeed, updated.awaySeed] = [updated.awaySeed, updated.homeSeed];
      }
    }

    return updated;
  });

  // Re-seeding: after all 3 Wild Card games in a conference finish,
  // assign divisional matchups so #1 plays the LOWEST remaining seed.
  for (const conf of ['AC', 'NC'] as const) {
    const c = conf.toLowerCase();
    const wcGames = result.filter(m => m.conference === conf && m.round === 1);
    const allWcDone = wcGames.every(m => m.winnerId !== null);
    if (!allWcDone) continue;

    const div0 = result.find(m => m.id === `${c}-div-0`);
    const div1 = result.find(m => m.id === `${c}-div-1`);
    if (!div0 || !div1) continue;
    // Only re-seed if divisional away slots haven't been filled yet
    if (div0.awayTeamId && div1.homeTeamId && div1.awayTeamId) continue;

    // Collect the 3 wild card winners and sort by seed (ascending = lowest seed first)
    const wcWinners = wcGames
      .map(m => m.winnerId!)
      .sort((a, b) => (teamSeedMap.get(a) ?? 99) - (teamSeedMap.get(b) ?? 99));

    // Highest seed (worst) plays #1 in div-0
    const lowestSeed = wcWinners[wcWinners.length - 1]; // highest seed number = worst team
    const remaining = wcWinners.filter(id => id !== lowestSeed);
    // Sort remaining so higher seed (better) is home
    remaining.sort((a, b) => (teamSeedMap.get(a) ?? 99) - (teamSeedMap.get(b) ?? 99));

    result = result.map(m => {
      if (m.id === `${c}-div-0`) {
        return { ...m, awayTeamId: lowestSeed, awaySeed: teamSeedMap.get(lowestSeed) ?? null };
      }
      if (m.id === `${c}-div-1`) {
        return {
          ...m,
          homeTeamId: remaining[0],
          homeSeed: teamSeedMap.get(remaining[0]) ?? null,
          awayTeamId: remaining[1],
          awaySeed: teamSeedMap.get(remaining[1]) ?? null,
        };
      }
      return m;
    });
  }

  return result;
}

// ---------------------------------------------------------------------------
// Season awards (PRD-10 prep)
// ---------------------------------------------------------------------------

// Award scoring + season-end winner determination + in-season race tracker
// all live in src/lib/engine/awards.ts (305mike 4/27 — needed exports for the
// Award Race page). This block intentionally re-exports so older imports
// resolve unchanged.
import { computeSeasonAwards as computeSeasonAwardsImpl, allLeagueScore as allLeagueScoreImpl } from './awards';
function computeSeasonAwards(state: LeagueState) { return computeSeasonAwardsImpl(state); }

// ---------------------------------------------------------------------------
// All-League / All-Rookie team selection
// ---------------------------------------------------------------------------

/** Positional slot counts for All-League teams (mirrors All-Pro roster format). */
const ALL_LEAGUE_SLOTS: { position: Position; count: number }[] = [
  { position: 'QB', count: 1 },
  { position: 'RB', count: 2 },
  { position: 'WR', count: 3 },
  { position: 'TE', count: 1 },
  { position: 'OL', count: 3 },
  { position: 'DL', count: 3 },
  { position: 'LB', count: 3 },
  { position: 'CB', count: 2 },
  { position: 'S', count: 2 },
  { position: 'K', count: 1 },
  { position: 'P', count: 1 },
];

// allLeagueScore moved to src/lib/engine/awards.ts; re-export shim retained
// so computeAllLeagueTeams below keeps its existing call site.
const allLeagueScore = allLeagueScoreImpl;

export function computeAllLeagueTeams(
  state: LeagueState,
  seasonAwards?: { award: string; playerId: string; teamId: string }[],
): {
  first: { position: Position; playerId: string; teamId: string }[];
  second: { position: Position; playerId: string; teamId: string }[];
  allRookie: { position: Position; playerId: string; teamId: string }[];
} {
  const activePlayers = state.players.filter(p => !p.retired && p.teamId && p.stats.gamesPlayed >= 10);
  const rookies = activePlayers.filter(makeRookieTest(state.players, state.season));

  const first: { position: Position; playerId: string; teamId: string }[] = [];
  const second: { position: Position; playerId: string; teamId: string }[] = [];
  const allRookie: { position: Position; playerId: string; teamId: string }[] = [];

  // Build conference lookup
  const teamConf = new Map(state.teams.map(t => [t.id, t.conference]));

  // Pre-seed DROY + OROY winners into All-Rookie when season awards are available.
  // Tyler-direct (Cowork chat 5/3): the All-Rookie team must always honor the
  // awards-winner outputs as authoritative — otherwise an awards-formula tweak
  // can leave the named DROY/OROY winner missing from the all-rookie team at his
  // own position group, which is structurally incoherent.
  const allRookieSeededIds = new Set<string>();
  if (seasonAwards && seasonAwards.length > 0) {
    for (const awardName of ['Offensive ROY', 'Defensive ROY']) {
      const a = seasonAwards.find(x => x.award === awardName);
      if (!a) continue;
      const player = state.players.find(p => p.id === a.playerId);
      if (!player) continue;
      // Only pre-seed if the position has an All-Rookie slot to fill.
      const slot = ALL_LEAGUE_SLOTS.find(s => s.position === player.position);
      if (!slot) continue;
      allRookie.push({ position: player.position, playerId: player.id, teamId: a.teamId });
      allRookieSeededIds.add(player.id);
    }
  }

  for (const { position, count } of ALL_LEAGUE_SLOTS) {
    // Select per conference so both AC and NC are represented
    for (const conf of ['AC', 'NC']) {
      const confPlayers = activePlayers
        .filter(p => p.position === position && teamConf.get(p.teamId!) === conf)
        .sort((a, b) => allLeagueScore(b) - allLeagueScore(a));

      for (let i = 0; i < count && i < confPlayers.length; i++) {
        first.push({ position, playerId: confPlayers[i].id, teamId: confPlayers[i].teamId! });
      }
      for (let i = count; i < count * 2 && i < confPlayers.length; i++) {
        second.push({ position, playerId: confPlayers[i].id, teamId: confPlayers[i].teamId! });
      }
    }

    // All-Rookie: 1 per position. Skip positions already filled by an
    // awards-winner pre-seed pass above.
    const seededAtPosition = allRookie.filter(r => r.position === position).length;
    if (seededAtPosition >= 1) continue;
    const posRookies = rookies
      .filter(p => p.position === position && !allRookieSeededIds.has(p.id))
      .sort((a, b) => allLeagueScore(b) - allLeagueScore(a));
    if (posRookies.length > 0) {
      allRookie.push({ position, playerId: posRookies[0].id, teamId: posRookies[0].teamId! });
    }
  }

  return { first, second, allRookie };
}

// ---------------------------------------------------------------------------
// AI trade proposal generation (PRD-04)
// ---------------------------------------------------------------------------

/** Positions that are NOT interesting for AI-initiated trade proposals (easily replaced via FA). */
const TRADE_EXCLUDED_POSITIONS = new Set<Position>(['K', 'P']);

function generateAITradeProposals(state: LeagueState): TradeProposal[] {
  const dl = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).tradeDeadlineWeek;
  const isOffseason = state.phase === 'resigning' || state.phase === 'draft' || state.phase === 'freeAgency';
  // Block proposals only during regular season after the deadline (offseason is always open)
  if (!isOffseason && state.week > dl + 1) return [];
  const proposals: TradeProposal[] = [];
  const userTeam = state.teams.find(t => t.id === state.userTeamId);
  if (!userTeam) return [];

  const aiTeams = state.teams.filter(t => t.id !== state.userTeamId);
  const userPlayers = state.players
    .filter(p => p.teamId === state.userTeamId && !TRADE_EXCLUDED_POSITIONS.has(p.position));
  if (userPlayers.length === 0) return [];

  // Trade-request loop (Phase 1): a user player who has formally filed a trade
  // request is "more available" — AI teams circle him first so the request
  // actually surfaces offers, even if he isn't the top-OVR name. Contained
  // weighting only (deeper ask-discounting is Phase 2).
  const requestingUserPlayers = userPlayers
    .filter(p => hasActiveTradeRequest(p, state.season))
    .sort((a, b) => b.ratings.overall - a.ratings.overall);

  // Each AI team has a 5% chance per week of proposing a trade (15% if active rumor)
  for (const aiTeam of aiTeams) {
    const hasActiveRumor = (state.tradeRumors ?? []).some(r => r.teamId === aiTeam.id && !r.resolved && r._accurate);
    // A disgruntled star who wants out draws league-wide calls — bump the odds
    // this AI team comes knocking so offers actually materialize for him.
    const tradeChance = requestingUserPlayers.length > 0 ? 0.2 : hasActiveRumor ? 0.15 : 0.05;
    if (Math.random() > tradeChance) continue;
    if (state.tradeProposals.filter(p => p.proposingTeamId === aiTeam.id && p.status === 'pending').length > 0) continue;

    const aiRoster = state.players.filter(p => p.teamId === aiTeam.id && !p.retired);

    // Find all positions where AI is at or below minimum (excluding K/P)
    const aiNeeds = POSITIONS.filter(pos =>
      !TRADE_EXCLUDED_POSITIONS.has(pos) &&
      aiRoster.filter(p => p.position === pos).length <= ROSTER_LIMITS[pos].min,
    );

    // Pick a random need position (if any), or null for general interest
    const aiNeedPos = aiNeeds.length > 0 ? aiNeeds[Math.floor(Math.random() * aiNeeds.length)] : null;

    let targetPlayer: Player | undefined;
    // Requesting players are shopped first: prefer one at the AI's need
    // position, else the most valuable player who has asked out.
    if (requestingUserPlayers.length > 0 && Math.random() < 0.7) {
      targetPlayer =
        (aiNeedPos ? requestingUserPlayers.find(p => p.position === aiNeedPos) : undefined) ??
        requestingUserPlayers[0];
    }
    if (!targetPlayer && aiNeedPos) {
      // Target best user player at that position
      const candidates = userPlayers
        .filter(p => p.position === aiNeedPos)
        .sort((a, b) => b.ratings.overall - a.ratings.overall);
      targetPlayer = candidates[0];
    }
    if (!targetPlayer) {
      // General interest: target a random high-value user player (top 8, random pick)
      const sorted = [...userPlayers].sort((a, b) => b.ratings.overall - a.ratings.overall);
      const topN = sorted.slice(0, Math.min(8, sorted.length));
      targetPlayer = topN[Math.floor(Math.random() * topN.length)];
    }

    if (!targetPlayer) continue;

    // Rivalry restriction: AI won't trade stars (75+) to rivals with intensity >= 50
    const rivalry = (state.rivalries ?? []).find(r =>
      r.intensity >= 50 &&
      ((r.team1Id === aiTeam.id && r.team2Id === state.userTeamId) ||
       (r.team2Id === aiTeam.id && r.team1Id === state.userTeamId)));
    if (rivalry && targetPlayer.ratings.overall >= 75) continue;

    const targetValue = playerTradeValue(targetPlayer);

    // AI offers a player of similar value from their roster (excluding K/P)
    const aiPlayers = aiRoster.filter(p =>
      !p.injury && !TRADE_EXCLUDED_POSITIONS.has(p.position),
    );
    const aiOffer = aiPlayers
      .map(p => ({ player: p, diff: Math.abs(playerTradeValue(p) - targetValue) }))
      .sort((a, b) => a.diff - b.diff)[0]?.player;

    if (!aiOffer) continue;

    // Skip if OVR gap is too large (prevents 64-for-85 type proposals)
    const ovrGap = Math.abs(aiOffer.ratings.overall - targetPlayer.ratings.overall);
    if (ovrGap > 15) continue;

    // Don't offer the same position back (not interesting)
    if (aiOffer.position === targetPlayer.position && Math.random() > 0.3) continue;

    // Contender guard: a winning team (>= .550) doesn't propose to trade
    // away their top-OVR starter at a position unless they have a backup
    // within 10 OVR. Reported example: 9-2 Detroit offered Goff (QB1) for
    // a 71 OVR DL. QB has a stricter version — winning teams never deal
    // their starting QB regardless of backup, since QB1 carries the team.
    const aiTotalGames = aiTeam.record.wins + aiTeam.record.losses;
    const aiWinPct2 = aiTotalGames > 0 ? aiTeam.record.wins / aiTotalGames : 0.5;
    const isContender = aiWinPct2 >= 0.55;
    if (isContender) {
      const samePosRoster = aiRoster.filter(p => p.position === aiOffer.position);
      const isTopAtPosition = samePosRoster.length > 0
        && samePosRoster.every(p => p.id === aiOffer.id || p.ratings.overall <= aiOffer.ratings.overall);
      if (isTopAtPosition && aiOffer.position === 'QB') continue;
      if (isTopAtPosition) {
        const backups = samePosRoster.filter(p => p.id !== aiOffer.id);
        const bestBackup = backups.sort((a, b) => b.ratings.overall - a.ratings.overall)[0];
        if (!bestBackup || aiOffer.ratings.overall - bestBackup.ratings.overall > 10) continue;
      }
    }

    let offeredValue = playerTradeValue(aiOffer);
    const offeredPickIds: string[] = [];

    // Determine AI team strategy — rebuilding teams should HOARD picks, not give them away
    const aiTotal = aiTeam.record.wins + aiTeam.record.losses;
    const aiWinPct = aiTotal > 0 ? aiTeam.record.wins / aiTotal : 0.5;
    const isRebuilding = aiWinPct < 0.35;

    // Rebuilding teams: NEVER add pick sweeteners (they want picks, not to trade them)
    // Contending teams: ~40% chance to include a draft pick to sweeten
    if (!isRebuilding && Math.random() < 0.40) {
      const aiPicks = aiTeam.draftPicks.filter(pk => pk.year >= state.season && !isDraftPickSpent(pk, state));
      if (aiPicks.length > 0) {
        // Prefer lower-round picks (less valuable) to add as sweetener
        // Don't add a pick that would make the offer more than 1.15x target value
        const sortedPicks = [...aiPicks].sort((a, b) => b.round - a.round);
        const pick = sortedPicks.find(pk => offeredValue + pickTradeValue(pk, state.teams, state.draftPickOrder) <= targetValue * 1.15);
        if (pick) {
          offeredPickIds.push(pick.id);
          offeredValue += pickTradeValue(pick, state.teams, state.draftPickOrder);
        }
      }
    }

    // ~20% chance: offer ONLY a draft pick (no player) for a mid-tier player
    // Pick must be proportional to player value — don't offer Rd 1 for a scrub
    // Rebuilding teams skip this — they don't trade picks for players
    // Floor at 200 (≈ 65 OVR starter) prevents 56-OVR-scrub-for-2nd-round
    // proposals reported in 4/27 §1.2.
    const pickOnlyTrade = !isRebuilding && Math.random() < 0.20 && targetValue >= 200 && targetValue < 400;
    let offeredPlayerIds = [aiOffer.id];
    if (pickOnlyTrade) {
      // Find the best-fit pick that doesn't massively overshoot
      const aiPicks = aiTeam.draftPicks
        .filter(pk => pk.year >= state.season && !isDraftPickSpent(pk, state))
        .map(pk => ({ pick: pk, pv: pickTradeValue(pk, state.teams, state.draftPickOrder) }))
        .filter(({ pv }) => pv <= targetValue * 1.15) // Don't overshoot by more than 15%
        .sort((a, b) => Math.abs(a.pv - targetValue) - Math.abs(b.pv - targetValue));
      if (aiPicks.length > 0) {
        const { pick, pv } = aiPicks[0];
        offeredPlayerIds = [];
        offeredPickIds.length = 0;
        offeredPickIds.push(pick.id);
        offeredValue = pv;
      }
    }

    // Floor total offered value — AI should never propose less than 60% of the target's value
    if (offeredValue < targetValue * 0.60) continue;

    // Cap total offered value — AI should never overpay by more than 15%
    if (offeredValue > targetValue * 1.15) continue;

    const ratio = offeredValue / Math.max(1, targetValue);
    const valueAssessment: TradeProposal['valueAssessment'] =
      ratio > 1.05 ? 'lopsided-you-win' :
      ratio >= 0.95 ? 'fair' : 'lopsided-they-win';

    proposals.push({
      id: uuid(),
      season: state.season,
      week: state.week,
      proposingTeamId: aiTeam.id,
      offeredPlayerIds,
      offeredPickIds,
      requestedPlayerIds: [targetPlayer.id],
      requestedPickIds: [],
      status: 'pending',
      valueAssessment,
    });
  }

  return proposals;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Contract Extension helper
// ---------------------------------------------------------------------------

/**
 * What a player under contract asks to extend. Always above what he'd ask at re-signing (computeResigningEntry):
 * the same market value and award premium, plus 5–20% for giving up his shot at the open market. Enforced in
 * extendPlayer — before 12/8 the roster dialog let the user pick anything from 70% of an OVR-only market value
 * and it was always accepted (Tyler: "way too easy to extend a player for way less than at re-signing").
 */
export function computeExtensionAskingSalary(player: Player, userTeam: Team, ci: number, season?: number): { salary: number; years: number; premium: number } {
  const ceiling = askCeiling(player.position, ci);
  // Same market value + award premium as the re-signing ask (premium never pushes past the position ceiling).
  const baseMarket = estimateSalary(player.ratings.overall, player.position, player.age, player.potential, ci, player.subPosition);
  const marketSalary = Math.max(
    baseMarket,
    accoladeFloor(player.awards, player.position, season, ci),
    Math.min(baseMarket * accoladePremium(player.awards, season), ceiling),
  );
  const mood = player.mood ?? 70;
  let premium = 1.10;

  const underpaidRatio = marketSalary / Math.max(player.contract.salary, 0.75);
  if (underpaidRatio >= 2.0) premium += 0.05;
  else if (underpaidRatio >= 1.5) premium += 0.03;

  if (mood >= 80) premium -= 0.05;
  else if (mood >= 60) premium -= 0.02;
  else if (mood < 40) premium += 0.05;
  else if (mood < 25) premium += 0.08;

  const totalGames = userTeam.record.wins + userTeam.record.losses;
  const winPct = totalGames > 0 ? userTeam.record.wins / totalGames : 0.5;
  if (winPct >= 0.65) premium -= 0.03;
  else if (winPct < 0.35) premium += 0.04;

  if (player.ratings.overall >= 85) premium += 0.03;
  if (player.age <= 26 && player.potential >= 80) premium += 0.03;

  premium = Math.max(1.05, Math.min(1.20, premium));
  // The extension premium can take a star past the position ceiling a little (a top QB extension resets the
  // market), but no further than 10% over it.
  const salary = Math.round(Math.max(marketSalary, Math.min(marketSalary * premium, ceiling * 1.10)) * 10) / 10;
  const years = player.age >= 32 ? 2 : player.age >= 29 ? 3 : player.age >= 26 ? 4 : 5;

  return { salary, years, premium };
}

const EMPTY_LEAGUE_STATE: LeagueState = {
  marketScale: null,
  photoBackfillVersion: 0,
  season: 2026,
  week: 1,
  phase: 'preseason',
  userTeamId: '',
  teams: [],
  players: [],
  schedule: [],
  draftOrder: [],
  draftResults: [],
  freeAgents: [],
  faDay: 0,
  faRefusals: [],
  playoffBracket: null,
  playoffSeeds: null,
  champions: [],
  newsItems: [],
  newsLastReadWeek: 0,
  newsLastReadSeason: 0,
  seasonHistory: [],
  saveVersion: SAVE_VERSION,
  resigningPlayers: [],
  holdoutDemands: [],
  tradeProposals: [],
  scoutingLevel: 2,
  draftScoutingData: {},
  finalsMvpPlayerId: null, allStarGame: null,
  leagueSettings: { ...DEFAULT_LEAGUE_SETTINGS },
  suppressTradePopups: false,
  weeklyRecaps: [],
  achievements: [],
  tradeRumors: [],
  socialPosts: [],
  rivalries: [],
  firedState: null,
  expansionDraft: null,
  extensionsUsedThisSeason: 0,
  retiredSigningsThisSeason: 0,
  pendingFarewells: [],
  hallOfFame: [],
  pendingHofClass: null,
};

// ---------------------------------------------------------------------------
// Trade Rumors
// ---------------------------------------------------------------------------

function generateTradeRumors(state: LeagueState): TradeRumor[] {
  const rumDl = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).tradeDeadlineWeek;
  const isRegular = state.phase === 'regular' && state.week >= 4 && state.week <= rumDl + 1;
  const isOffseason = state.phase === 'draft' || state.phase === 'freeAgency' || state.phase === 'resigning';
  if (!isRegular && !isOffseason) return [];
  const rumors: TradeRumor[] = [];
  const maxNew = 3;

  for (const team of state.teams) {
    if (rumors.length >= maxNew) break;
    const rumorChance = isOffseason ? 0.25 : 0.15; // Higher chance during offseason (fewer trigger points)
    if (Math.random() > rumorChance) continue;

    const teamRoster = state.players.filter(p => p.teamId === team.id && !p.retired);
    const winPctVal = team.record.wins / Math.max(1, team.record.wins + team.record.losses);
    const isAccurate = Math.random() < 0.6; // 60% accuracy

    // Deadline buzz: any team
    if (state.week >= 10 && Math.random() < 0.4) {
      const target = teamRoster.filter(p => p.ratings.overall >= 70)
        .sort((a, b) => b.ratings.overall - a.ratings.overall)[0];
      if (target) {
        rumors.push({
          id: uuid(), season: state.season, week: state.week,
          type: 'deadline_buzz', teamId: team.id, playerIds: [target.id],
          headline: `Trade deadline heating up around ${target.firstName} ${target.lastName}`,
          detail: `Multiple teams reportedly making calls about the ${team.city} ${team.name} ${target.position}. ${target.contract.yearsLeft <= 1 ? 'With an expiring contract, the price may be right.' : 'A deal would be costly given his contract.'}`,
          resolved: false, _accurate: isAccurate,
        });
        continue;
      }
    }

    // Star available: losing team with good player on expiring deal
    if (winPctVal <= 0.4) {
      const expStars = teamRoster.filter(p => p.ratings.overall >= 80 && p.contract.yearsLeft <= 1)
        .sort((a, b) => b.ratings.overall - a.ratings.overall);
      if (expStars.length > 0) {
        const p = expStars[0];
        rumors.push({
          id: uuid(), season: state.season, week: state.week,
          type: 'star_available', teamId: team.id, playerIds: [p.id],
          headline: `Sources: ${team.city} listening to offers for ${p.firstName} ${p.lastName}`,
          detail: `The ${team.name} (${team.record.wins}-${team.record.losses}) are reportedly open to moving their ${p.ratings.overall} OVR ${p.position} with an expiring contract.`,
          resolved: false, _accurate: isAccurate,
        });
        continue;
      }

      // Bad teams want to accumulate picks, not sell them
      if (Math.random() < 0.5) {
        // Shopping a veteran for picks
        const vets = teamRoster.filter(p => p.age >= 28 && p.contract.salary >= 5 && p.ratings.overall >= 65)
          .sort((a, b) => b.contract.salary - a.contract.salary);
        if (vets.length > 0) {
          const vet = vets[0];
          rumors.push({
            id: uuid(), season: state.season, week: state.week,
            type: 'star_available', teamId: team.id, playerIds: [vet.id],
            headline: `${team.city} looking to move ${vet.firstName} ${vet.lastName} for draft capital`,
            detail: `The ${team.name} (${team.record.wins}-${team.record.losses}) are in rebuild mode and may sell ${vet.firstName} ${vet.lastName} ($${vet.contract.salary}M) to stockpile picks.`,
            resolved: false, _accurate: isAccurate,
          });
          continue;
        }
      }
    }

    // Contenders shopping picks for win-now help
    if (winPctVal >= 0.55 && team.record.wins >= 7 && Math.random() < 0.4) {
      rumors.push({
        id: uuid(), season: state.season, week: state.week,
        type: 'shopping_pick', teamId: team.id, playerIds: [],
        headline: `${team.city} may move future draft capital for impact player`,
        detail: `With a ${team.record.wins}-${team.record.losses} record, the ${team.name} are reportedly willing to trade future picks to bolster their playoff push.`,
        resolved: false, _accurate: isAccurate,
      });
      continue;
    }

    // Position need: team weak at a position
    const posStarters = POSITIONS.filter(pos => pos !== 'K' && pos !== 'P').map(pos => {
      const posPlayers = teamRoster.filter(p => p.position === pos).sort((a, b) => b.ratings.overall - a.ratings.overall);
      return { pos, bestOvr: posPlayers[0]?.ratings.overall ?? 0 };
    }).sort((a, b) => a.bestOvr - b.bestOvr);
    const weakest = posStarters[0];
    if (weakest && weakest.bestOvr < 65) {
      rumors.push({
        id: uuid(), season: state.season, week: state.week,
        type: 'position_need', teamId: team.id, playerIds: [],
        headline: `${team.city} actively seeking ${weakest.pos} help`,
        detail: `The ${team.name} starter at ${weakest.pos} grades out at just ${weakest.bestOvr} OVR — one of the worst at the position league-wide. Expect calls to be made.`,
        resolved: false, _accurate: isAccurate,
      });
      continue;
    }

    // Blockbuster: two teams with complementary needs
    if (Math.random() < 0.3) {
      const otherTeam = state.teams.find(t => t.id !== team.id && Math.random() < 0.1);
      if (otherTeam) {
        rumors.push({
          id: uuid(), season: state.season, week: state.week,
          type: 'blockbuster', teamId: team.id, targetTeamId: otherTeam.id, playerIds: [],
          headline: `Early talks between ${team.city} and ${otherTeam.city}`,
          detail: `Sources indicate the ${team.name} and ${otherTeam.name} have had preliminary trade discussions. No deal is imminent, but both sides are engaged.`,
          resolved: false, _accurate: isAccurate,
        });
      }
    }
  }

  return rumors;
}

function resolveTradeRumors(state: LeagueState): { rumors: TradeRumor[]; news: NewsItem[] } {
  const news: NewsItem[] = [];
  const updatedRumors = state.tradeRumors.map(r => {
    if (r.resolved) return r;

    // Past trade deadline — all unresolved become false alarms
    const resDl = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).tradeDeadlineWeek;
    if (state.week > resDl + 1) {
      const resolved = { ...r, resolved: true, outcome: 'false_alarm' as const, resolvedWeek: state.week };
      if (r.playerIds.length > 0) {
        const p = state.players.find(pl => pl.id === r.playerIds[0]);
        if (p) {
          news.push(makeNews({
            season: state.season, week: state.week, type: 'rumor',
            headline: `Despite rumors, ${p.firstName} ${p.lastName} stays put in ${state.teams.find(t => t.id === r.teamId)?.city ?? 'town'}`,
            isUserTeam: r.teamId === state.userTeamId,
            teamId: r.teamId, playerIds: [p.id],
          }));
        }
      }
      return resolved;
    }
    return r;
  });

  return { rumors: updatedRumors, news };
}

// ---------------------------------------------------------------------------
// Dynamic Rivalries
// ---------------------------------------------------------------------------

function updateRivalries(state: LeagueState, weekGames: GameResult[]): { rivalries: Rivalry[]; news: NewsItem[] } {
  const rivalries = [...(state.rivalries ?? [])];
  const news: NewsItem[] = [];

  for (const game of weekGames) {
    if (!game.played) continue;
    const homeTeam = state.teams.find(t => t.id === game.homeTeamId);
    const awayTeam = state.teams.find(t => t.id === game.awayTeamId);
    if (!homeTeam || !awayTeam) continue;

    const margin = Math.abs(game.homeScore - game.awayScore);
    const winnerId = game.homeScore > game.awayScore ? game.homeTeamId : game.awayTeamId;
    const loserId = winnerId === game.homeTeamId ? game.awayTeamId : game.homeTeamId;
    const winnerTeam = state.teams.find(t => t.id === winnerId)!;
    const loserTeam = state.teams.find(t => t.id === loserId)!;

    // Find existing rivalry
    let rivalry = rivalries.find(r =>
      (r.team1Id === game.homeTeamId && r.team2Id === game.awayTeamId) ||
      (r.team1Id === game.awayTeamId && r.team2Id === game.homeTeamId)
    );

    // Determine intensity delta
    let delta = 0;
    const events: RivalryEvent[] = [];
    const isDivision = homeTeam.conference === awayTeam.conference && homeTeam.division === awayTeam.division;

    if (isDivision) delta += 3;
    if (margin <= 7) {
      delta += 8;
      if (margin <= 3) {
        events.push({ season: state.season, week: state.week, description: `${winnerTeam.abbreviation} edges ${loserTeam.abbreviation} ${game.homeScore > game.awayScore ? game.homeScore : game.awayScore}-${game.homeScore > game.awayScore ? game.awayScore : game.homeScore}`, type: 'upset' });
      }
    }
    if (margin >= 21) {
      // Check if underdog won (simple heuristic: worse record won)
      const winnerWinPct = winnerTeam.record.wins / Math.max(1, winnerTeam.record.wins + winnerTeam.record.losses);
      const loserWinPct = loserTeam.record.wins / Math.max(1, loserTeam.record.wins + loserTeam.record.losses);
      if (winnerWinPct < loserWinPct - 0.15) {
        delta += 12;
        events.push({ season: state.season, week: state.week, description: `Underdog ${winnerTeam.abbreviation} blows out ${loserTeam.abbreviation} ${Math.max(game.homeScore, game.awayScore)}-${Math.min(game.homeScore, game.awayScore)}`, type: 'blowout' });
      } else {
        events.push({ season: state.season, week: state.week, description: `${winnerTeam.abbreviation} dominates ${loserTeam.abbreviation} ${Math.max(game.homeScore, game.awayScore)}-${Math.min(game.homeScore, game.awayScore)}`, type: 'blowout' });
        delta += 5;
      }
    }

    if (delta < 3 && !isDivision) continue; // Not interesting enough to form/update rivalry

    if (rivalry) {
      rivalry.intensity = Math.min(100, rivalry.intensity + delta);
      rivalry.events.push(...events);
      // Keep events trimmed
      if (rivalry.events.length > 10) rivalry.events = rivalry.events.slice(-10);
    } else if (delta >= 8 || isDivision) {
      // Cap at ~20 active rivalries
      if (rivalries.length >= 20) continue;
      rivalry = {
        id: uuid(),
        team1Id: game.homeTeamId,
        team2Id: game.awayTeamId,
        intensity: Math.min(100, delta + 10),
        formed: state.season,
        events,
        type: isDivision ? 'divisional' : 'emerging',
      };
      rivalries.push(rivalry);
    }

    // Generate news for intense rivalry games
    if (rivalry && rivalry.intensity >= 50 && margin <= 7) {
      news.push(makeNews({
        season: state.season, week: state.week, type: 'rumor',
        headline: `Rivalry heats up: ${winnerTeam.city} edges ${loserTeam.city} ${Math.max(game.homeScore, game.awayScore)}-${Math.min(game.homeScore, game.awayScore)}`,
        body: `The rivalry between the ${homeTeam.name} and ${awayTeam.name} continues to intensify after another hard-fought battle.`,
        teamId: winnerId,
        isUserTeam: winnerId === state.userTeamId || loserId === state.userTeamId,
      }));
    }
  }

  return { rivalries, news };
}

function decayRivalries(rivalries: Rivalry[]): Rivalry[] {
  return rivalries
    .map(r => ({ ...r, intensity: r.intensity - 15 }))
    .filter(r => r.intensity >= 10);
}

// ---------------------------------------------------------------------------
// Preseason schedule generation — random matchups, no divisions matter
// ---------------------------------------------------------------------------
function generatePreseasonSchedule(teams: Team[], numGames: number, season: number): GameResult[] {
  const games: GameResult[] = [];
  for (let week = 1; week <= numGames; week++) {
    // Shuffle teams and pair them up
    const shuffled = [...teams].sort(() => Math.random() - 0.5);
    for (let i = 0; i < shuffled.length - 1; i += 2) {
      games.push({
        id: `pre-${season}-${week}-${i}`,
        week,
        season,
        homeTeamId: shuffled[i].id,
        awayTeamId: shuffled[i + 1].id,
        homeScore: 0,
        awayScore: 0,
        played: false,
        playerStats: {},
      });
    }
  }
  return games;
}

// ---------------------------------------------------------------------------
// Pure function: simulate one week of games (no store dependency)
// Returns state patch + whether season is over, or null if nothing to sim
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Around-the-League scoreboard helpers (feature: live other-game scores +
// halftime updates). simulateScheduledGame is the single source of truth for
// simming one scheduled regular-season game, shared by simulateOneWeek and the
// initLiveScoreboard pre-sim so the live scoreboard's finals equal the
// committed weekly results.
// ---------------------------------------------------------------------------

/** AI teams auto-resort their depth charts by OVR each week; the user's team
 *  keeps its manual order. Extracted so the live-scoreboard pre-sim uses the
 *  exact same lineups simulateOneWeek would. */
function resortAiDepthCharts(state: LeagueState): Team[] {
  return state.teams.map(t => {
    if (t.id === state.userTeamId) return t; // preserve user's manual depth chart
    const newDepthChart = { ...t.depthChart };
    for (const pos of POSITIONS) {
      const arr = newDepthChart[pos] ?? [];
      if (arr.length > 1) {
        newDepthChart[pos] = [...arr].sort((a, b) => {
          const pa = state.players.find(p => p.id === a);
          const pb = state.players.find(p => p.id === b);
          return (pb?.ratings.overall ?? 0) - (pa?.ratings.overall ?? 0);
        });
      }
    }
    return { ...t, depthChart: newDepthChart };
  });
}

/** Simulate one scheduled regular-season game and enrich it with the betting
 *  line + ATS/total results, exactly as simulateOneWeek does per game. */
export function simulateScheduledGame(state: LeagueState, resortedTeams: Team[], game: GameResult): GameResult {
    const homeTeam = resortedTeams.find(t => t.id === game.homeTeamId);
    const awayTeam = resortedTeams.find(t => t.id === game.awayTeamId);
    // Exclude suspended players from the game roster (shared helper keeps
    // every lineup-construction site in lockstep — see discipline.ts).
    // Suspended players and anyone sitting out over a grievance don't dress.
    const dresses = (p: Player) => !isPlayerSuspended(p) && !isSittingOut(p, state.season, game.week);
    const homeRosterRaw = state.players.filter(p => p.teamId === game.homeTeamId && dresses(p));
    const awayRosterRaw = state.players.filter(p => p.teamId === game.awayTeamId && dresses(p));
    const homeLineup = gameLineup(homeTeam, homeRosterRaw);
    const awayLineup = gameLineup(awayTeam, awayRosterRaw);
    const homeRoster = homeLineup.roster;
    const awayRoster = awayLineup.roster;

    // Coaching bonus applied to team power
    let homeCoachBonus = homeTeam ? coachingBonus(homeTeam, homeRosterRaw) : 0;
    let awayCoachBonus = awayTeam ? coachingBonus(awayTeam, awayRosterRaw) : 0;

    // McAfee Mode: special teams rating modifier
    const mcafeeMode = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).mcafeeMode;
    if (mcafeeMode) {
      const homeST = teamSpecialTeamsRating(homeRosterRaw);
      const awayST = teamSpecialTeamsRating(awayRosterRaw);
      homeCoachBonus += (homeST.overall - 65) * 0.05;
      awayCoachBonus += (awayST.overall - 65) * 0.05;
    }

    const bsMode = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).bsMode;

    // BS Mode: Ewing Theory boost
    if (bsMode) {
      if (homeTeam?.ewingTheory) homeCoachBonus += homeTeam.ewingTheory.teamPowerBoost;
      if (awayTeam?.ewingTheory) awayCoachBonus += awayTeam.ewingTheory.teamPowerBoost;
    }

    // Generate betting line before game
    const bettingLine = generateBettingLine(homeRosterRaw, awayRosterRaw, homeCoachBonus, awayCoachBonus);

    // Check for rivalry intensity between these teams
    const rivalry = (state.rivalries ?? []).find(r =>
      (r.team1Id === game.homeTeamId && r.team2Id === game.awayTeamId) ||
      (r.team1Id === game.awayTeamId && r.team2Id === game.homeTeamId)
    );
    const rivalryIntensity = rivalry?.intensity ?? 0;

    // Apply user's pre-game plan (only for the user's game)
    let userGamePlan: {
      plan: {
        passRate: number;
        aggressiveness: 'conservative' | 'balanced' | 'aggressive';
        redZoneStrategy: 'run' | 'balanced' | 'pass';
        blitzRate?: number;
        coverage?: 'man' | 'zone' | 'balanced';
        tempo?: 'fast' | 'normal' | 'slow';
      };
      userTeamSide: 'home' | 'away'
    } | undefined;
    if (state.nextGamePlan && (game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId)) {
      userGamePlan = {
        plan: state.nextGamePlan,
        userTeamSide: game.homeTeamId === state.userTeamId ? 'home' : 'away',
      };
    }

    const result = simulateGame(game, homeRoster, awayRoster, homeCoachBonus, awayCoachBonus, rivalryIntensity, bsMode, mcafeeMode, userGamePlan, homeLineup.depthChart, awayLineup.depthChart);

    // Compute ATS coverage
    const scoreDiff = result.homeScore - result.awayScore;
    const adjustedDiff = scoreDiff + bettingLine.spread; // spread is negative when home favored
    const spreadCover: 'home' | 'away' | 'push' =
      adjustedDiff > 0 ? 'home' : adjustedDiff < 0 ? 'away' : 'push';
    const totalPoints = result.homeScore + result.awayScore;
    const overHit = totalPoints > bettingLine.overUnder;
    return { ...result, bettingLine, spreadCover, overHit };
}

/** Deterministic per-quarter cumulative score split (index 0..3 = end of
 *  Q1..Q4; index 3 === total). Seeded by the game id so the same game shows a
 *  stable progression across re-renders. Purely cosmetic — for the live
 *  scoreboard's in-progress + halftime numbers. */
export function splitScoreByQuarter(seedStr: string, home: number, away: number): { home: number[]; away: number[] } {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) { h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
  let seed = h >>> 0;
  const rand = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Decompose a final score into a plausible sequence of real scoring plays
  // (TD+XP=7, TD no XP=6, FG=3, safety=2) instead of treating the total as an
  // arbitrary number to slice proportionally. The old approach rounded a
  // random proportional split of the total, which could land a cumulative
  // "through Q2" checkpoint on a number like 4 or 5 — a value no real
  // football score can ever sit at, at ANY point in a game (Tyler report:
  // Around-the-League halftime scores looked "weird", e.g. "5 to 4").
  const PLAY_VALUES = [7, 6, 3, 2];
  const PLAY_WEIGHTS: Record<number, number> = { 7: 5, 3: 3, 6: 1, 2: 0.4 };
  function decomposeIntoPlays(total: number): number[] {
    if (total <= 0) return [];
    const reachable: boolean[] = new Array(total + 1).fill(false);
    reachable[0] = true;
    for (let n = 1; n <= total; n++) {
      for (const v of PLAY_VALUES) if (v <= n && reachable[n - v]) { reachable[n] = true; break; }
    }
    if (!reachable[total]) return [total]; // unreachable total (shouldn't happen) — single lump play
    const plays: number[] = [];
    let remaining = total;
    while (remaining > 0) {
      const options = PLAY_VALUES.filter(v => v <= remaining && reachable[remaining - v]);
      const wsum = options.reduce((s, v) => s + PLAY_WEIGHTS[v], 0);
      let r = rand() * wsum;
      let chosen = options[options.length - 1];
      for (const v of options) { r -= PLAY_WEIGHTS[v]; if (r <= 0) { chosen = v; break; } }
      plays.push(chosen);
      remaining -= chosen;
    }
    return plays;
  }
  const dist = (total: number): number[] => {
    const plays = decomposeIntoPlays(total);
    const cum = [0, 0, 0, 0];
    if (plays.length === 0) return cum;
    // One shared per-team weight vector biases which quarters this team
    // tends to score in; each individual scoring play then lands in a
    // quarter drawn from that bias, so every cumulative checkpoint below is
    // a genuine sum of real scoring plays.
    const w = [rand() + 0.15, rand() + 0.15, rand() + 0.15, rand() + 0.15];
    const wsum = w[0] + w[1] + w[2] + w[3];
    for (const pts of plays) {
      let r = rand() * wsum;
      let q = 3;
      for (let i = 0; i < 4; i++) { r -= w[i]; if (r <= 0) { q = i; break; } }
      cum[q] += pts;
    }
    for (let i = 1; i < 4; i++) cum[i] += cum[i - 1];
    return cum;
  };
  return { home: dist(home), away: dist(away) };
}

/** Per-quarter cumulative splits from the sim's actual scoring-play log
 *  (index 0..3 = end of Q1..Q4; OT folds into index 3 so it equals the final).
 *  Falls back to the synthetic `splitScoreByQuarter` only when the log is
 *  missing or doesn't reconcile with the final score. Using the real plays
 *  keeps halftime numbers to what actually happened in the sim instead of a
 *  random re-decomposition (which over-produced safeties: halftime 2s/4s/5s). */
export function splitsFromResult(r: Pick<GameResult, 'id' | 'homeTeamId' | 'awayTeamId' | 'homeScore' | 'awayScore' | 'scoringPlays'>): { home: number[]; away: number[] } {
  const plays = r.scoringPlays ?? [];
  if (plays.length > 0 || (r.homeScore === 0 && r.awayScore === 0)) {
    const home = [0, 0, 0, 0];
    const away = [0, 0, 0, 0];
    for (const p of plays) {
      const q = Math.min(4, Math.max(1, p.quarter)) - 1;
      if (p.teamId === r.homeTeamId) home[q] += p.points;
      else if (p.teamId === r.awayTeamId) away[q] += p.points;
    }
    for (let i = 1; i < 4; i++) { home[i] += home[i - 1]; away[i] += away[i - 1]; }
    if (home[3] === r.homeScore && away[3] === r.awayScore) return { home, away };
  }
  return splitScoreByQuarter(r.id, r.homeScore, r.awayScore);
}

/** Return the stashed pre-sim result for a game if the live scoreboard covers
 *  the current week, else undefined. Keeps simulateOneWeek and its test in
 *  lockstep on the reuse rule. */
export function resolveWeekGameResult(
  liveScoreboard: LeagueState['liveScoreboard'],
  week: number,
  gameId: string,
): GameResult | undefined {
  if (!liveScoreboard || liveScoreboard.week !== week) return undefined;
  return liveScoreboard.results[gameId];
}

// ---------------------------------------------------------------------------
/** Fold one played game into `team`'s record in place: W/L/T, points, streak,
 *  division split and ATS. Shared by the weekly sim and the real-season import. */
function applyGameToRecord(record: TeamRecord, team: Team, game: GameResult, teams: Team[]): void {
  const isHome = game.homeTeamId === team.id;
  const teamScore = isHome ? game.homeScore : game.awayScore;
  const oppScore = isHome ? game.awayScore : game.homeScore;
  record.pointsFor += teamScore;
  record.pointsAgainst += oppScore;
  if (teamScore > oppScore) {
    record.wins += 1;
    record.streak = record.streak >= 0 ? record.streak + 1 : 1;
  } else if (teamScore < oppScore) {
    record.losses += 1;
    record.streak = record.streak <= 0 ? record.streak - 1 : -1;
  } else {
    record.ties += 1;
    record.streak = 0;
  }
  const opponent = teams.find(t => t.id === (isHome ? game.awayTeamId : game.homeTeamId));
  if (opponent && opponent.conference === team.conference && opponent.division === team.division) {
    if (teamScore > oppScore) record.divisionWins += 1;
    else if (teamScore < oppScore) record.divisionLosses += 1;
  }
  // ATS tracking
  if (game.spreadCover) {
    const teamCovered = (isHome && game.spreadCover === 'home') || (!isHome && game.spreadCover === 'away');
    const teamLostCover = (isHome && game.spreadCover === 'away') || (!isHome && game.spreadCover === 'home');
    if (teamCovered) record.atsWins = (record.atsWins ?? 0) + 1;
    else if (teamLostCover) record.atsLosses = (record.atsLosses ?? 0) + 1;
    else record.atsPushes = (record.atsPushes ?? 0) + 1;
  }
}

function simulateOneWeek(state: LeagueState): { patch: Record<string, unknown>; isSeasonOver: boolean } | null {
  if (state.phase !== 'regular') return null;

  const weekGames = state.schedule.filter(g => g.week === state.week && !g.played);
  if (weekGames.length === 0) return null;

  // Auto-resort AI teams' depth charts by OVR each week (user team untouched).
  const resortedTeams = resortAiDepthCharts(state);
  const updatedGames = weekGames.map(game => {
    // Reuse the live Around-the-League pre-sim (if the user just watched this
    // week live) so the scoreboard's finals equal the committed results.
    const stashed = resolveWeekGameResult(state.liveScoreboard, state.week, game.id);
    if (stashed) return stashed;
    return simulateScheduledGame(state, resortedTeams, game);
  });

  const newSchedule = state.schedule.map(g => {
    const updated = updatedGames.find(u => u.id === g.id);
    return updated ?? g;
  });

  const newTeams = resortedTeams.map(team => {
    const teamGames = updatedGames.filter(
      g => g.homeTeamId === team.id || g.awayTeamId === team.id,
    );
    const record = { ...team.record };
    for (const game of teamGames) applyGameToRecord(record, team, game, state.teams);
    return { ...team, record };
  });

  const newPlayers = state.players.map(p => {
    const allGameStats = updatedGames.reduce<Partial<PlayerStats>>((acc, game) => {
      const s = game.playerStats[p.id];
      if (s) {
        for (const key of Object.keys(s) as (keyof PlayerStats)[]) {
          (acc[key] as number) = ((acc[key] as number) ?? 0) + ((s[key] as number) ?? 0);
        }
      }
      return acc;
    }, {});
    if (Object.keys(allGameStats).length === 0) return p;
    return { ...p, stats: addStats(p.stats, allGameStats), careerStats: addStats(p.careerStats, allGameStats) };
  });

  const playerIdsWhoPlayed = new Set<string>();
  for (const game of updatedGames) {
    for (const pid of Object.keys(game.playerStats)) {
      playerIdsWhoPlayed.add(pid);
    }
  }
  const newInjuries = generateInjuries(newPlayers, playerIdsWhoPlayed, state.season);
  // Roll re-injury BEFORE the weekly decrement, using the pre-tick weeksLeft
  // values. Affects players who were flagged as playing through an injury.
  const reInjResult = rollReInjuries(newPlayers, playerIdsWhoPlayed, `Week ${state.week}`, state.season, state.week, state.userTeamId);
  const postReInjPlayers = reInjResult.players;

  /** Players whose new injury this week permanently cost them ratings. */
  const lastingInjuryIds: string[] = [];
  const injuredPlayers = postReInjPlayers.map(p => {
    let injury = p.injury;
    let playingThroughInjury = p.playingThroughInjury;
    if (injury && injury.weeksLeft > 0) {
      injury = { ...injury, weeksLeft: injury.weeksLeft - 1 };
      if (injury.weeksLeft <= 0) {
        injury = null;
        playingThroughInjury = false;
      }
    }
    const newInj = newInjuries.get(p.id);
    if (newInj && !injury) {
      const hurt = applyNewInjury({ ...p, playingThroughInjury }, newInj, state.season);
      if (hurt.lasting) lastingInjuryIds.push(p.id);
      return hurt.player;
    }
    return { ...p, injury, playingThroughInjury };
  });

  // BS Mode: Ewing Theory — when a team's best player is injured 3+ weeks, 15% chance to activate
  const ewingBsMode = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).bsMode;
  const ewingNews: NewsItem[] = [];
  if (ewingBsMode) {
    for (const team of newTeams) {
      if (team.ewingTheory) {
        // Check if star returned — clear Ewing Theory
        const star = injuredPlayers.find(p => p.id === team.ewingTheory!.injuredPlayerId);
        if (star && (!star.injury || star.injury.weeksLeft === 0)) {
          team.ewingTheory = undefined;
        }
        continue;
      }
      const teamRoster = injuredPlayers.filter(p => team.roster.includes(p.id) && !p.retired);
      const bestPlayer = teamRoster.reduce((best, p) =>
        p.ratings.overall > (best?.ratings.overall ?? 0) ? p : best, null as Player | null);
      if (bestPlayer?.injury && bestPlayer.injury.weeksLeft >= 3 && Math.random() < 0.15) {
        team.ewingTheory = { injuredPlayerId: bestPlayer.id, teamPowerBoost: 3 };
        ewingNews.push(makeNews({
          season: state.season, week: state.week, type: 'rumor',
          headline: `${team.city} rallies after losing ${bestPlayer.firstName} ${bestPlayer.lastName}`,
          body: `The ${team.name} seem to be playing with renewed energy after their star's injury. Teammates are stepping up.`,
          teamId: team.id, isUserTeam: team.id === state.userTeamId,
        }));
      }
    }
  }

  const weekNews = generateWeekNews(state, updatedGames, newInjuries);
  // Tell the user when one of his players comes out of an injury diminished.
  for (const pid of lastingInjuryIds) {
    const after = injuredPlayers.find(pl => pl.id === pid);
    const before = newPlayers.find(pl => pl.id === pid);
    if (!after || !before || !after.injury || after.teamId !== state.userTeamId) continue;
    const lost = before.ratings.overall - after.ratings.overall;
    weekNews.push(makeNews({
      season: state.season, week: state.week, type: 'injury',
      teamId: after.teamId ?? undefined,
      playerIds: [pid],
      headline: `Doctors: ${after.firstName} ${after.lastName} won't be quite the same after ${injuryPhrase(after.injury)}.`,
      body: lost > 0
        ? `The medical staff expects a permanent drop of about ${lost} overall.`
        : 'The medical staff expects him to lose a step, though not enough to move his overall.',
      isUserTeam: true,
    }));
  }

  // Generate social media posts for this week
  const userTeamForSocial = newTeams.find(t => t.id === state.userTeamId);
  const socialRoster = injuredPlayers.filter(p => p.teamId === state.userTeamId && !p.retired);
  const weekSocialPosts: SocialPost[] = userTeamForSocial
    ? generateSocialPosts({
        team: userTeamForSocial,
        roster: socialRoster,
        allTeams: newTeams,
        players: injuredPlayers,
        season: state.season,
        week: state.week,
        games: updatedGames,
      })
    : [];

  const simDl = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).tradeDeadlineWeek;
  const newTradeProposals = state.week <= simDl + 1
    ? generateAITradeProposals({ ...state, teams: newTeams, players: injuredPlayers })
    : [];

  // Rivalry mood swing (feature #8): beating a rival lifts the whole roster's
  // mood, losing to one stings — more so on a blowout. Precompute per-team once so
  // the per-player loop below is a cheap lookup. Rival = intensity >= 40 (a real
  // rivalry, matching the approval hook's spirit).
  const RIVALRY_MOOD_THRESHOLD = 40;
  const rivalryMoodByTeam = new Map<string, number>();
  for (const game of updatedGames) {
    if (!game.played) continue;
    for (const teamId of [game.homeTeamId, game.awayTeamId]) {
      const oppId = teamId === game.homeTeamId ? game.awayTeamId : game.homeTeamId;
      const isRival = (state.rivalries ?? []).some(r => r.intensity >= RIVALRY_MOOD_THRESHOLD &&
        ((r.team1Id === teamId && r.team2Id === oppId) || (r.team2Id === teamId && r.team1Id === oppId)));
      if (!isRival) continue;
      const teamScore = teamId === game.homeTeamId ? game.homeScore : game.awayScore;
      const oppScore = teamId === game.homeTeamId ? game.awayScore : game.homeScore;
      const blowout = Math.abs(teamScore - oppScore) >= 21;
      let delta = 0;
      if (teamScore > oppScore) delta = blowout ? 5 : 3;       // beat the rival
      else if (teamScore < oppScore) delta = blowout ? -5 : -3; // lost to the rival
      rivalryMoodByTeam.set(teamId, delta);
    }
  }

  const moodUpdatedPlayers = injuredPlayers.map(p => {
    if (!p.teamId) return p;
    const team = newTeams.find(t => t.id === p.teamId);
    if (!team) return p;
    let moodDelta = 0;
    const wpGames = team.record.wins + team.record.losses + team.record.ties;
    const wp = wpGames > 0 ? (team.record.wins + team.record.ties * 0.5) / wpGames : 0.5;
    if (wp >= 0.6) moodDelta += 1;
    else if (wp <= 0.35) moodDelta -= 2;
    const starterSlots: Record<string, number> = {
      QB: 1, RB: 1, WR: 3, TE: 1, OL: 5,
      DL: 4, LB: 3, CB: 2, S: 2, K: 1, P: 1,
    };
    // A player lined up at another position is judged on his role there.
    const playsAt = (POSITIONS.find(pos => pos !== p.position && team.depthChart[pos]?.includes(p.id))) ?? p.position;
    const slots = starterSlots[playsAt] ?? 1;
    const depthPos = team.depthChart[playsAt]?.indexOf(p.id) ?? -1;
    const isStarterRole = depthPos >= 0 && depthPos < slots;
    if (isStarterRole) moodDelta += 1;
    else if (depthPos >= 0 && depthPos < slots * 2) { /* backup — no change */ }
    else if (depthPos >= 0) moodDelta -= 1;
    const marketSalary = estimateSalary(p.ratings.overall, p.position, p.age, p.potential);
    if (p.contract.salary < marketSalary * 0.7) moodDelta -= 1;
    if (team.record.streak >= 3) moodDelta += 1;
    if (team.record.streak <= -3) moodDelta -= 1;
    moodDelta += rivalryMoodByTeam.get(p.teamId) ?? 0; // rivalry result (feature #8)
    // What he signed up for (role, winning, money) against what he got.
    moodDelta += expectationMoodDelta(p, { isStarter: isStarterRole, winPct: wp, gamesPlayed: wpGames });
    const newMood = Math.max(0, Math.min(100, (p.mood ?? 70) + moodDelta));
    return { ...p, mood: newMood };
  });

  // Trade requests / refuse-to-play (Phase 1): sustained-discontent players
  // file a formal trade request — persisted on the player, kept separate from
  // the contract holdout. Newly-filed requests seed the rumor feed below and
  // (via hasActiveTradeRequest) make the player more available to AI offers.
  // Pure + deterministic: reads the mood just recomputed above, no RNG.
  const { players: requestUpdatedPlayers, rumors: requestRumors } = refreshTradeRequests({
    players: moodUpdatedPlayers,
    teams: newTeams,
    season: state.season,
    week: state.week,
    userTeamId: state.userTeamId,
  });

  // Trade rumors
  const newRumors = [...generateTradeRumors(state), ...requestRumors];
  const rumorNews: NewsItem[] = newRumors.map(r => makeNews({
    season: state.season, week: state.week, type: 'rumor',
    headline: r.headline, body: r.detail,
    teamId: r.teamId, isUserTeam: r.teamId === state.userTeamId,
  }));
  const { rumors: resolvedRumors, news: rumorResolutionNews } = resolveTradeRumors({
    ...state, tradeRumors: [...(state.tradeRumors ?? []), ...newRumors],
  });

  // Dynamic rivalries
  const { rivalries: updatedRivalries, news: rivalryNews } = updateRivalries(state, updatedGames);

  const maxWeek = Math.max(...state.schedule.map(g => g.week));
  const nextWeek = state.week + 1;
  const isSeasonOver = nextWeek > maxWeek;

  // AI IR upkeep: healed players who have served the IR minimum come back,
  // and the club settles back to 53. The user's IR stays manual (spectator
  // leagues have no human, so every club is handled there).
  const irRosterLimit = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).rosterLimitEnabled !== false
    ? 53 : Number.MAX_SAFE_INTEGER;
  let irTeams = newTeams;
  // Sit-outs: a miserable player with leverage refuses to play next week.
  const sitOutResult = rollSitOuts({
    players: requestUpdatedPlayers,
    teams: newTeams,
    season: state.season,
    week: state.week,
    maxWeek: Math.max(...state.schedule.map(g => g.week)),
    userTeamId: state.userTeamId,
    holdoutDemands: state.holdoutDemands,
  });
  const sitOutNews: NewsItem[] = sitOutResult.news.map(n => makeNews(n));
  let irPlayers = sitOutResult.players;
  const irReleased: string[] = [];
  for (const t of newTeams) {
    if (!state.isSpectator && t.id === state.userTeamId) continue;
    if (!(t.injuredReserve?.length)) continue;
    const r = activateHealedInjuredReserve(t, irPlayers, { week: state.week, rosterLimit: irRosterLimit });
    if (r.activated.length === 0) continue;
    irTeams = irTeams.map(x => (x.id === t.id ? r.team : x));
    irPlayers = irPlayers.map(p => {
      const patch = r.playerPatches.get(p.id);
      return patch ? { ...p, ...patch } : p;
    });
    irReleased.push(...r.released);
  }

  return {
    patch: {
      schedule: newSchedule,
      teams: irTeams,
      players: irPlayers,
      ...(irReleased.length > 0 ? { freeAgents: [...state.freeAgents, ...irReleased] } : {}),
      week: isSeasonOver ? state.week : nextWeek,
      phase: isSeasonOver ? 'playoffs' : 'regular',
      newsItems: [...state.newsItems, ...weekNews, ...recordBreakNews(state, newPlayers), ...ewingNews, ...rumorNews, ...rumorResolutionNews, ...rivalryNews, ...reInjResult.news, ...sitOutNews],
      tradeProposals: [...state.tradeProposals, ...newTradeProposals],
      tradeRumors: resolvedRumors,
      rivalries: updatedRivalries,
      socialPosts: [...(state.socialPosts ?? []), ...weekSocialPosts],
      // Live scoreboard consumed — clear the transient overlay.
      liveScoreboard: null,
    },
    isSeasonOver,
  };
}

export const useGameStore = create<GameStore>()(
  persist(
    (set, get) => ({
      initialized: false,
      ...EMPTY_LEAGUE_STATE,

      newLeague: async (userTeamId: string, leagueFileUrl?: string, startMode?: 'offseason' | 'regular', isSpectator?: boolean, opts?: { source?: 'exhibition'; entry?: LeagueEntry }) => {
        try {
          resetUsedNames();
          if (!leagueFileUrl) throw new Error('No league file URL provided');
          const imported = await loadLeagueFromUrl(leagueFileUrl);
          // Real 2026 NFL draft order — original team by record (worst to best)
          const REAL_2026_ORIGINAL_ORDER = [
            'LV','NYJ','ARI','TEN','NYG','CLE','WAS','NO','KC','CIN',
            'MIA','DAL','ATL','BAL','TB','IND','DET','MIN','CAR','GB',
            'PIT','LAC','PHI','JAX','CHI','BUF','SF','HOU','LAR','DEN','NE','SEA',
          ];
          // Traded first-round picks: originalTeam → newOwner
          const REAL_2026_R1_TRADES: Record<string, string> = {
            'ATL': 'LAR',  // Pick 13: LAR via ATL
            'BAL': 'LV',   // Pick 14: LV via BAL
            'IND': 'NYJ',  // Pick 16: NYJ via IND
            'GB':  'DAL',  // Pick 20: DAL via GB
            'JAX': 'CLE',  // Pick 24: CLE via JAX
            'LAR': 'KC',   // Pick 29: KC via LAR
          };
          // Assign records based on draft position — use pointsFor to break ties
          for (const team of imported.teams) {
            const draftIdx = REAL_2026_ORIGINAL_ORDER.indexOf(team.abbreviation);
            if (draftIdx >= 0) {
              const wins = Math.round(2 + (draftIdx / 31) * 12);
              team.record = { ...emptyRecord(), wins, losses: 17 - wins, pointsFor: draftIdx };
            } else {
              team.record = { ...emptyRecord(), wins: 8, losses: 9 };
            }
            // Transfer traded R1 picks
            const newOwnerAbbrev = REAL_2026_R1_TRADES[team.abbreviation];
            if (newOwnerAbbrev) {
              const newOwner = imported.teams.find(t => t.abbreviation === newOwnerAbbrev);
              if (newOwner) {
                const r1Pick = team.draftPicks.find(pk => pk.year === imported.season && pk.round === 1);
                if (r1Pick) {
                  // Move pick from original team to new owner
                  team.draftPicks = team.draftPicks.filter(pk => pk.id !== r1Pick.id);
                  newOwner.draftPicks.push({ ...r1Pick, ownerTeamId: newOwner.id });
                }
              }
            }
          }

          // Generate coaching staff for all teams if not already present.
          // For era leagues (season === 2007), overlay the real 2007 NFL head
          // coaches from camare's 4/29 #feature-requests data dump on top of
          // the auto-generated staff. Coordinators + position coaches stay
          // autogen — only HCs are real for v1.
          for (const team of imported.teams) {
            if (!team.coaches || team.coaches.length === 0) {
              team.coaches = generateCoachingStaff();
            }
            applyEraHeadCoach(team.coaches, team.abbreviation, imported.season);
            if (!team.ownerPersonality) {
              team.ownerPersonality = rollOwnerPersonality();
            }
            if (!team.baseFormation) {
              team.baseFormation = '4-3';
            }
          }
          // Sub-position split first (OL slot assignment below depends on it),
          // then auto-assign OL slots — done from imported.players
          // (allImportedPlayers is defined later, but only adds street FAs which
          // aren't on a team).
          for (const team of imported.teams) {
            const teamRoster = imported.players.filter(p => p.teamId === team.id);
            // Imported real roster — honor the curated OL sub-position overrides
            // (FBGM source only carries coarse "OL"; tofftanaut #bug-reports).
            backfillTeamSubPositions(teamRoster, true);
            const teamOL = teamRoster.filter(p => p.position === 'OL');
            const slotMap = assignOlSlots(teamOL);
            for (const p of teamOL) {
              const slot = slotMap.get(p.id);
              if (slot) (p as { olSlot?: 'LT' | 'LG' | 'C' | 'RG' | 'RT' }).olSlot = slot;
            }
          }
          // Backfill coaching history for all coaches
          for (const team of imported.teams) {
            if (team.coaches) {
              for (const coach of team.coaches) {
                if (!coach.history || coach.history.length === 0) {
                  coach.history = backfillCoachHistory(coach, team.id, imported.teams, imported.season);
                }
              }
            }
          }
          // Live roster file: rename each team's HC to the real current head
          // coach (bsCoaches, refreshed weekly from ESPN). Runs after the history
          // backfill so a real coach's résumé isn't invented stints elsewhere.
          // Real coordinators / position coaches (and reported HC contracts) ride
          // along in the same block; any role without a real name stays autogen.
          if (imported.realHeadCoaches) {
            for (const team of imported.teams) {
              applyRealHeadCoach(team.coaches, team, imported.realHeadCoaches, imported.season);
              applyRealStaff(team.coaches, team, imported.realHeadCoaches, imported.season);
            }
          }

          const userTeam = imported.teams.find((t) => t.abbreviation === userTeamId) ?? imported.teams[0];
          const isRegularStart = startMode === 'regular';
          // A file carrying the real season so far (NFL 2026) picks up at the
          // current real week: real completed games + the real remaining slate,
          // with records and season stats rebuilt from the real box scores.
          const realSeason = isRegularStart ? imported.realSeason : undefined;
          const schedule = realSeason?.schedule ?? generateSchedule(imported.teams, imported.season);

          // Generate street free agents for in-season signings
          const fbgmFAs: Player[] = [];
          for (let i = 0; i < 80; i++) {
            const pos = POSITIONS[Math.floor(Math.random() * POSITIONS.length)];
            const talentMean = 40 + Math.random() * 20;
            const p = generatePlayer(pos, talentMean, {
              age: 23 + Math.floor(Math.random() * 8),
              experience: Math.floor(Math.random() * 5),
              teamId: null,
            });
            p.contract = { salary: LEAGUE_MINIMUM_SALARY, yearsLeft: 0, guaranteed: 0, totalYears: 0 };
            fbgmFAs.push(p);
          }

          // For post-draft variants (e.g. NFL 2026 Updated), the current
          // season's draft has already happened in real life. Strip leftover
          // year=season picks (rounds 2-7 with no playerId) and convert
          // leftover year=season prospects (UDFAs) into ordinary free agents
          // so the next offseason draft cleanly uses year=season+1 picks.
          const cleanedTeams = isRegularStart
            ? imported.teams.map(t => ({
                ...t,
                draftPicks: t.draftPicks.filter(pk => pk.year > imported.season),
              }))
            : imported.teams;
          const cleanedPlayers = isRegularStart
            ? imported.players.map(p =>
                p.teamId === null && p.experience === 0 && p.draftYear === imported.season
                  ? { ...p, draftYear: null }
                  : p,
              )
            : imported.players;
          const leftoverProspectIds = isRegularStart
            ? imported.players
                .filter(p => p.teamId === null && p.experience === 0 && p.draftYear === imported.season)
                .map(p => p.id)
            : [];
          const playedRealGames = (realSeason?.schedule ?? []).filter(g => g.played);
          const realSeasonStats = new Map<string, PlayerStats>();
          for (const game of playedRealGames) {
            for (const [pid, line] of Object.entries(game.playerStats)) {
              realSeasonStats.set(pid, addStats(realSeasonStats.get(pid) ?? emptyStats(), line));
            }
          }
          // Career totals only accrue from here on, so they start at the season line.
          // A player who changed clubs during the real season keeps his whole season line, but the yards from
          // before the move are marked so they don't count toward his new team's totals.
          const priorTeamYards = priorTeamYardsFromGames(
            playedRealGames,
            new Map([...cleanedPlayers, ...fbgmFAs].map(p => [p.id, p.teamId])),
          );
          const allImportedPlayers = [...cleanedPlayers, ...fbgmFAs].map(p => {
            const stats = realSeasonStats.get(p.id);
            if (!stats) return p;
            const prior = priorTeamYards.get(p.id);
            return prior ? { ...p, stats, careerStats: { ...stats }, priorTeamYards: prior } : { ...p, stats, careerStats: { ...stats } };
          });

          // For regular season start, reset all records to 0-0, then replay any
          // real games already played.
          const startTeams = isRegularStart
            ? cleanedTeams.map(t => {
                const record = emptyRecord();
                for (const game of playedRealGames) {
                  if (game.homeTeamId === t.id || game.awayTeamId === t.id) applyGameToRecord(record, t, game, cleanedTeams);
                }
                return { ...t, record };
              })
            : cleanedTeams;

          // Only compute re-signing entries for offseason start
          const resigningEntries = isRegularStart ? [] : (() => {
            const expiringPlayers = allImportedPlayers.filter(
              p => p.teamId === userTeam.id && p.contract.yearsLeft === 1 && !p.retired,
            );
            const userTeamRoster = allImportedPlayers.filter(p => p.teamId === userTeam.id && !p.retired);
            return expiringPlayers.map(p => computeResigningEntry(p, userTeam, userTeamRoster));
          })();

          // Initialize approval for user team
          const userApproval = defaultApproval();
          userApproval.objectives = generateSeasonObjectives(userTeam, allImportedPlayers, imported.season);
          const teamsWithApproval = startTeams.map(t =>
            t.id === userTeam.id ? { ...t, approval: userApproval } : t,
          );

          const startWeek = realSeason?.currentWeek ?? 1;
          // Picking up the real season: the file lists everyone under contract
          // with a club (53 + practice squad + IR, 69-87 players). Seat the
          // user's team the way the real club already is — real IR to IR, real
          // practice squad to the PS — so the league opens on a legal 53
          // instead of a 75-man roster the user has to cut before the first
          // sim (Tyler 11/13). AI teams are seated the same way: trimming them
          // by OVR alone cut real starters the low-rated import data
          // undersold (Brevyn Spann-Ford, DAL's starting TE, went to free
          // agency) while keeping real practice-squad players. Healed AI IR
          // players come back weekly (activateHealedInjuredReserve).
          // initializeFreshLeagueRosters below is then a no-op for the roster
          // trim on these teams.
          const settledByTeam = new Map<string, SettleRosterResult>();
          if (realSeason) {
            for (const t of teamsWithApproval) {
              settledByTeam.set(t.id, settleRosterTiers(t, allImportedPlayers, {
                week: startWeek, realStatus: imported.realRosterStatus, release: true,
              }));
            }
          }
          const seated = !isSpectator ? settledByTeam.get(userTeam.id) ?? null : null;
          const seatedMoves = seated ? describeRosterSettle(seated) : '';
          const seatedTeams = settledByTeam.size > 0
            ? teamsWithApproval.map(t => settledByTeam.get(t.id)?.team ?? t)
            : teamsWithApproval;
          const seatPatches = new Map<string, Partial<Player>>();
          const seatReleased: string[] = [];
          for (const r of settledByTeam.values()) {
            r.playerPatches.forEach((patch, id) => seatPatches.set(id, patch));
            seatReleased.push(...r.released);
          }
          const seatedPlayers = seatPatches.size > 0
            ? allImportedPlayers.map(p => {
                const patch = seatPatches.get(p.id);
                return patch ? { ...p, ...patch } : p;
              })
            : allImportedPlayers;
          set({
            initialized: true,
            season: imported.season,
            week: startWeek,
            // Spectator leagues skip the re-signing window — there's no user
            // team to manage, jump straight to regular season.
            phase: isSpectator || isRegularStart ? 'regular' : 'resigning',
            userTeamId: userTeam.id,
            isSpectator: !!isSpectator,
            queuedDraftClass: undefined,
            teams: seatedTeams,
            players: reconcileJerseys(seatedPlayers, seatedTeams),
            schedule,
            draftOrder: [],
            draftResults: [],
            // Merge generated street FAs with snapshot ghost-FAs (veterans
            // whose contract expired before the import season — they were
            // listed on their old team in the source JSON but belong in the
            // FA pool) plus leftover year=season prospects when starting in
            // post-draft mode.
            // De-duplicated: leftover year=season prospects are ALREADY in
            // imported.freeAgentIds (the importer treats draftYear === season
            // as a current FA), so spreading both listed ~166 players twice.
            // Duplicate ids → duplicate React keys on the FA table → the list
            // stopped responding to the position / affordable filters for
            // the whole first season of a /rosters-loaded league (Tyler 10/28).
            freeAgents: Array.from(new Set([...fbgmFAs.map(p => p.id), ...imported.freeAgentIds, ...leftoverProspectIds, ...seatReleased])),
            faDay: 0,
            faRefusals: [],
            playoffBracket: null,
            playoffSeeds: null,
            champions: [],
            newsItems: realSeason ? [makeNews({
              season: imported.season, week: startWeek, type: 'system',
              headline: `Picking up the real ${imported.season} season at Week ${startWeek}`,
              body: `Records, results and player stats are real${realSeason.asOf ? ` as of ${realSeason.asOf}` : ''}, and ratings reflect how players have actually performed. Every team plays its real remaining schedule.${seatedMoves ? ` Your roster is set at ${seatedTeams.find(t => t.id === userTeam.id)!.roster.length}: ${seatedMoves}.` : ''}`,
              isUserTeam: true,
            })] : [],
            newsLastReadWeek: 0,
            newsLastReadSeason: 0,
            seasonHistory: [],
            saveVersion: SAVE_VERSION,
            resigningPlayers: resigningEntries,
            holdoutDemands: [],
            tradeProposals: [],
            scoutingLevel: 2,
            draftScoutingData: {},
            finalsMvpPlayerId: null, allStarGame: null,
            leagueSettings: { ...DEFAULT_LEAGUE_SETTINGS },
            suppressTradePopups: false,
            weeklyRecaps: [],
            achievements: [],
            tradeRumors: [],
            socialPosts: [],
            rivalries: [],
            firedState: null,
            expansionDraft: null,
            extensionsUsedThisSeason: 0,
            retiredSigningsThisSeason: 0,
            pendingFarewells: [],
            hallOfFame: [],
            pendingHofClass: null,
          });
          // Retrofit cut + cap-compliance for imported FBGM rosters. The
          // raw JSON snapshots ship with ~90-player rosters and team
          // payrolls well above cap; without this call every AI team
          // would carry that overage into Week 1 (.akrav 5/10).
          get().initializeFreshLeagueRosters();
          trackEvent('league_created', {
            source: opts?.source ?? 'import',
            // blob: URLs (uploaded files) carry a random id, not a file name
            roster_file: leagueFileUrl.startsWith('blob:') ? 'upload' : leagueFileUrl.split('/').pop()?.split('?')[0] ?? null,
            team: isSpectator ? null : userTeam.abbreviation,
            start_mode: isSpectator ? 'spectator' : isRegularStart ? 'regular' : 'offseason',
            season: imported.season,
            entry: opts?.entry ?? null,
          });
          return;
        } catch (error) {
          console.warn('Failed to import league data, falling back to generated league.', error);
        }

        const allPlayers: Player[] = [];
        const teams: Team[] = LEAGUE_TEAMS.map(t => {
          const id = uuid();
          const tierMean = 55 + Math.random() * 20;
          const roster = generateRoster(id, tierMean);
          allPlayers.push(...roster);

          return {
            id,
            ...t,
            record: emptyRecord(),
            salaryCap: DEFAULT_LEAGUE_SETTINGS.salaryCap,
            totalPayroll: roster.reduce((sum, p) => sum + p.contract.salary, 0),
            roster: roster.map(p => p.id),
            draftPicks: [2026, 2027, 2028].flatMap(year =>
              [1, 2, 3, 4, 5, 6, 7].map(round => ({
                id: uuid(),
                year,
                round,
                originalTeamId: id,
                ownerTeamId: id,
              })),
            ),
            depthChart: buildDefaultDepthChart(roster),
            deadCap: [],
            franchiseTagUsed: false,
            revenue: { tickets: 0, merchandise: 0, tvDeal: 0, total: 0 },
            coaches: generateCoachingStaff(),
            ownerPersonality: rollOwnerPersonality(),
            baseFormation: '4-3' as const,
          };
        });
        // Sub-position split + OL slot assignment for synthetic rosters
        // (generateRoster already backfills, but re-run here so any post-gen
        // roster adjustment is reflected before slotting).
        for (const team of teams) {
          const teamRoster = allPlayers.filter(p => p.teamId === team.id);
          backfillTeamSubPositions(teamRoster);
          const teamOL = teamRoster.filter(p => p.position === 'OL');
          const slotMap = assignOlSlots(teamOL);
          for (const p of teamOL) {
            const slot = slotMap.get(p.id);
            if (slot) (p as { olSlot?: 'LT' | 'LG' | 'C' | 'RG' | 'RT' }).olSlot = slot;
          }
        }

        // Real 2026 NFL draft order — original team by record (worst to best)
        // Uses BS Football abbreviations: NYS (not NYJ), LAA (not LAR for Rams equiv)
        const GEN_ORIGINAL_ORDER = [
          'LV','NYS','ARI','TEN','NYG','CLE','WAS','NO','KC','CIN',
          'MIA','DAL','ATL','BAL','TB','IND','DET','MIN','CAR','GB',
          'PIT','LAC','PHI','JAX','CHI','BUF','SF','HOU','LAA','DEN','NE','SEA',
        ];
        const GEN_R1_TRADES: Record<string, string> = {
          'ATL': 'LAA', 'BAL': 'LV', 'IND': 'NYS', 'GB': 'DAL', 'JAX': 'CLE', 'LAA': 'KC',
        };
        for (const t of teams) {
          const draftIdx = GEN_ORIGINAL_ORDER.indexOf(t.abbreviation);
          if (draftIdx >= 0) {
            const wins = Math.round(2 + (draftIdx / 31) * 12);
            t.record = { ...emptyRecord(), wins, losses: 17 - wins, pointsFor: draftIdx };
          } else {
            t.record = { ...emptyRecord(), wins: 8, losses: 9 };
          }
          const newOwnerAbbrev = GEN_R1_TRADES[t.abbreviation];
          if (newOwnerAbbrev) {
            const newOwner = teams.find(tt => tt.abbreviation === newOwnerAbbrev);
            if (newOwner) {
              const r1Pick = t.draftPicks.find(pk => pk.year === 2026 && pk.round === 1);
              if (r1Pick) {
                t.draftPicks = t.draftPicks.filter(pk => pk.id !== r1Pick.id);
                newOwner.draftPicks.push({ ...r1Pick, ownerTeamId: newOwner.id });
              }
            }
          }
        }

        // Backfill coaching history for generated teams
        for (const team of teams) {
          if (team.coaches) {
            for (const coach of team.coaches) {
              if (!coach.history || coach.history.length === 0) {
                coach.history = backfillCoachHistory(coach, team.id, teams, 2026);
              }
            }
          }
        }

        const userTeam = teams.find(t => t.abbreviation === userTeamId) ?? teams[0];
        const schedule = generateSchedule(teams, 2026);

        // Generate initial street free agents for in-season signings
        const initialFAs: Player[] = [];
        for (let i = 0; i < 80; i++) {
          const pos = POSITIONS[Math.floor(Math.random() * POSITIONS.length)];
          const talentMean = 40 + Math.random() * 20;
          const p = generatePlayer(pos, talentMean, {
            age: 23 + Math.floor(Math.random() * 8),
            experience: Math.floor(Math.random() * 5),
            teamId: null,
          });
          p.contract = { salary: LEAGUE_MINIMUM_SALARY, yearsLeft: 0, guaranteed: 0, totalYears: 0 };
          initialFAs.push(p);
        }
        allPlayers.push(...initialFAs);

        // Week 1 start (spectator, or the homepage's fictional-league default):
        // skip the offseason entirely. The fake 2025 records above only exist
        // to seed the 2026 draft order, which a Week 1 league never runs, so
        // reset every record to 0-0 and drop the unused 2026 picks (the next
        // offseason drafts with 2027 picks, same as an imported Week 1 start).
        // New players who started in the re-signing phase had to get through
        // re-signings, free agency and the draft before seeing a game; 56% of
        // them never simmed a week (Tyler 11/14).
        const genRegularStart = !!isSpectator || startMode === 'regular';
        if (genRegularStart) {
          for (const t of teams) {
            t.record = emptyRecord();
            t.draftPicks = t.draftPicks.filter(pk => pk.year > 2026);
          }
        }

        // Otherwise start in re-signing phase (offseason)
        const genExpiring = allPlayers.filter(
          p => p.teamId === userTeam.id && p.contract.yearsLeft === 1 && !p.retired,
        );
        const genUserRoster = allPlayers.filter(p => p.teamId === userTeam.id && !p.retired);
        const genResigningEntries = genExpiring.map(p => computeResigningEntry(p, userTeam, genUserRoster));

        // Initialize approval
        const genApproval = defaultApproval();
        genApproval.objectives = generateSeasonObjectives(userTeam, allPlayers, 2026);
        const genTeamsWithApproval = teams.map(t =>
          t.id === userTeam.id ? { ...t, approval: genApproval } : t,
        );

        set({
          initialized: true,
          season: 2026,
          week: 1,
          phase: genRegularStart ? 'regular' : 'resigning',
          userTeamId: userTeam.id,
          isSpectator: !!isSpectator,
          queuedDraftClass: undefined,
          teams: genTeamsWithApproval,
          players: reconcileJerseys(allPlayers, genTeamsWithApproval),
          schedule,
          draftOrder: [],
          draftResults: [],
          freeAgents: initialFAs.map(p => p.id),
          faDay: 0,
          faRefusals: [],
          playoffBracket: null,
          playoffSeeds: null,
          champions: [],
          newsItems: [],
          newsLastReadWeek: 0,
          newsLastReadSeason: 0,
          seasonHistory: [],
          saveVersion: SAVE_VERSION,
          resigningPlayers: genRegularStart ? [] : genResigningEntries,
          holdoutDemands: [],
          tradeProposals: [],
          scoutingLevel: 2,
          draftScoutingData: {},
          finalsMvpPlayerId: null, allStarGame: null,
          leagueSettings: { ...DEFAULT_LEAGUE_SETTINGS },
          suppressTradePopups: false,
          weeklyRecaps: [],
          achievements: [],
          tradeRumors: [],
          socialPosts: [],
          rivalries: [],
          firedState: null,
          expansionDraft: null,
          extensionsUsedThisSeason: 0,
          retiredSigningsThisSeason: 0,
          pendingFarewells: [],
          hallOfFame: [],
          pendingHofClass: null,
        });
        // Trim AI teams to 53 + enforce cap-compliance for synthetic
        // generation too. generateRoster intentionally over-builds so
        // teams have draft-class flex; without this call AI teams would
        // hit Week 1 still padded.
        get().initializeFreshLeagueRosters();
        trackEvent('league_created', {
          source: 'generated',
          // Generated leagues are only reached when the import above threw.
          import_failed: !!leagueFileUrl,
          roster_file: leagueFileUrl?.split('/').pop()?.split('?')[0] ?? null,
          team: isSpectator ? null : userTeam.abbreviation,
          start_mode: isSpectator ? 'spectator' : genRegularStart ? 'regular' : 'offseason',
          season: 2026,
          entry: opts?.entry ?? null,
        });
      },

      startAtMockDraft: async (teamId, leagueFileUrl, plan, onProgress) => {
        await openNewLeagueAtDraft(teamId, leagueFileUrl, onProgress);

        // Put the draft in the mock's order. A slot is a (round, original team)
        // pick; the mock's owner gets it even if the AI traded it during the sim.
        onProgress?.('draft');
        const state = get();
        const draftYear = state.currentDraftYear ?? plan.draftYear;
        const unused = state.teams.flatMap((t) => t.draftPicks.filter((pk) => pk.year === draftYear && !pk.playerId));
        const taken = new Set<string>();
        const orderedPicks: { id: string; owner: string }[] = [];
        for (const slot of plan.slots) {
          const pk = unused.find(
            (p) => !taken.has(p.id) && p.round === slot.round && p.originalTeamId === `team-${slot.originalTid}`,
          );
          if (!pk) break;
          taken.add(pk.id);
          orderedPicks.push({ id: pk.id, owner: `team-${slot.tid}` });
        }
        // Only reorder when every slot matched. Otherwise the game's own order stands and nothing is pre-picked.
        if (orderedPicks.length !== plan.slots.length) {
          console.warn('[startAtMockDraft] draft picks did not match the mock; keeping the game order');
          onProgress?.('done');
          return { applied: 0, skipped: plan.slots.filter((s) => s.pid !== undefined).length };
        }
        const ownerById = new Map(orderedPicks.map((p) => [p.id, p.owner]));
        const allPicks = new Map(state.teams.flatMap((t) => t.draftPicks.map((pk) => [pk.id, pk] as const)));
        const teams = state.teams.map((t) => {
          const kept = t.draftPicks.filter((pk) => (ownerById.get(pk.id) ?? t.id) === t.id);
          const incoming = orderedPicks
            .filter((p) => p.owner === t.id && !t.draftPicks.some((pk) => pk.id === p.id))
            .map((p) => ({ ...allPicks.get(p.id)!, ownerTeamId: t.id }));
          return kept.length === t.draftPicks.length && incoming.length === 0
            ? t
            : { ...t, draftPicks: [...kept, ...incoming].map((pk) => (ownerById.has(pk.id) ? { ...pk, ownerTeamId: ownerById.get(pk.id)! } : pk)) };
        });
        // Any pick the mock doesn't know about (none, normally) keeps its place after the mock's.
        const extraIds = (state.draftPickOrder ?? []).filter((id) => !ownerById.has(id));
        const extraOwners = extraIds.map((id) => allPicks.get(id)?.ownerTeamId ?? '');
        set({
          teams,
          draftPickOrder: [...orderedPicks.map((p) => p.id), ...extraIds],
          draftOrder: [...orderedPicks.map((p) => p.owner), ...extraOwners],
        });

        // Make the mock's picks. A prospect who isn't on the board (shouldn't
        // happen: same file, same class) gets an AI pick instead.
        let applied = 0;
        let skipped = 0;
        for (const slot of plan.slots) {
          if (slot.pid === undefined) break;
          const playerId = `player-${slot.pid}`;
          if (get().freeAgents.includes(playerId)) {
            get().draftPlayer(playerId);
            applied++;
          } else {
            get().simDraftPick();
            skipped++;
          }
        }
        onProgress?.('done');
        return { applied, skipped };
      },

      startAtImportedDraft: async (teamId, leagueFileUrl, prospects, onProgress) => {
        let imported: { count: number; skipped: number; removed?: number; blocked?: boolean } | null = null;
        await openNewLeagueAtDraft(teamId, leagueFileUrl, onProgress, {
          entry: 'college_draft',
          // Before the draft opens, so the class is ranked, scouted and projected exactly like one that was already waiting.
          beforeDraft: () => { imported = get().importDraftClass(prospects, nextDraftYear(get()), 'replace'); },
        });
        // No pick has been made, so the open draft's board can still be replaced if the class did not go in above.
        const result = imported ?? get().importDraftClass(prospects, undefined, 'replace');
        if (result.blocked || result.count === 0) throw new Error('The draft class could not be loaded');
        onProgress?.('done');
        return { count: result.count, skipped: result.skipped, removed: result.removed };
      },

      resetLeague: () => {
        set({ initialized: false, ...EMPTY_LEAGUE_STATE });
      },

      setNextGamePlan: (plan) => {
        set({ nextGamePlan: plan ?? undefined });
      },

      renameTeam: (teamId, config) => {
        const state = get();
        // Only allowed in true offseason personnel phases — relocating a team
        // mid-season (or during playoffs) would be disruptive. Matches the
        // button gating on the roster page.
        const OFFSEASON_PHASES = ['resigning', 'draft', 'freeAgency', 'offseason'];
        if (!OFFSEASON_PHASES.includes(state.phase)) {
          return 'Team relocation is only available during the offseason.';
        }
        const team = state.teams.find(t => t.id === teamId);
        if (!team) return 'Team not found.';

        const city = config.city.trim();
        const name = config.name.trim();
        const abbreviation = config.abbreviation.trim().toUpperCase();
        const primaryColor = config.primaryColor.trim();
        const secondaryColor = config.secondaryColor.trim();

        if (city.length < 2 || city.length > 24) return 'City must be 2–24 characters.';
        if (name.length < 2 || name.length > 24) return 'Team name must be 2–24 characters.';
        if (!/^[A-Z]{2,4}$/.test(abbreviation)) return 'Abbreviation must be 2–4 letters (A–Z).';
        const hex = /^#[0-9a-fA-F]{6}$/;
        if (!hex.test(primaryColor)) return 'Primary color must be a 6-digit hex value like #0A2342.';
        if (!hex.test(secondaryColor)) return 'Secondary color must be a 6-digit hex value like #0A2342.';

        // Abbreviation is used as a display/market key — keep it unique.
        const clash = state.teams.some(t => t.id !== teamId && t.abbreviation.toUpperCase() === abbreviation);
        if (clash) return `Abbreviation ${abbreviation} is already in use by another team.`;

        set({
          teams: state.teams.map(t =>
            t.id === teamId
              ? { ...t, city, name, abbreviation, primaryColor, secondaryColor }
              : t
          ),
        });
        return '';
      },

      ensureDraftClassPreview: () => {
        const state = get();
        // Target the UPCOMING draft year. If the current season's draft has
        // already happened (draftResults populated), the next draft is for
        // state.season + 1. Otherwise it's the current state.season.
        const targetYear = state.draftResults.length > 0 ? state.season + 1 : state.season;
        if (state.draftClassPreview && state.draftClassPreview.season === targetYear) return;
        set({ draftClassPreview: generateDraftClassPreview(targetYear, state.leagueSettings?.draftClassStrength) });
      },

      simWeek: () => {
        const state = get();
        if (state.phase !== 'regular') {
          console.warn('[simWeek] blocked: phase is', state.phase, '(expected regular)');
          return;
        }

        // Week-1 roster gate: free agency lets users sign over 53, but the
        // active roster has to be back at 53 before the regular season
        // starts. Block sims until the user trims down via /roster cuts
        // or PS demotions.
        //
        // Skip the gate in spectator mode — there's no "user team" to manage,
        // and AI teams handle their own cuts. (somedude4759 4/29: spectator
        // start on Brady Era 2007 hit "active roster is at 61 — cut or
        // demote 8 more" because the gate keyed on userTeamId without
        // checking isSpectator.)
        // "Week 1" here means the league's first simmed week — a league that
        // picks up the real season mid-way opens at a later week with no
        // weeks simmed yet (weeklyRecaps resets each season).
        const isOpeningWeek = state.week === 1 || state.weeklyRecaps.length === 0;
        if (isOpeningWeek && state.userTeamId && !state.isSpectator) {
          const userTeam = state.teams.find(t => t.id === state.userTeamId);
          if (userTeam && userTeam.roster.length > 53) {
            const over = userTeam.roster.length - 53;
            // Dedup so callers that loop simWeek() (handleSimSeason → 30x,
            // accidental double-clicks, useEffect re-fires) don't trap the
            // user in an alert → OK → alert cycle. Re-show only after the
            // roster length changes OR 5 seconds elapse — both signal a
            // genuine new attempt by the user. (Tyler 5/4 ~01:30 UTC: "I
            // keep clicking OK and it keeps popping back up" while in Sign
            // Free Agents at start of regular season.)
            if (typeof window !== 'undefined') {
              const now = Date.now();
              const last = __week1RosterGateLastShown;
              const shouldShow =
                !last ||
                last.week !== state.week ||
                last.length !== userTeam.roster.length ||
                now - last.at > 5000;
              if (shouldShow) {
                __week1RosterGateLastShown = { week: state.week, length: userTeam.roster.length, at: now };
                alert(`You can't start the regular season until your active roster is at 53.\n\nCurrent: ${userTeam.roster.length} players (cut or demote ${over} more).\n\nGo to /roster — the "Trim to 53" button next to the roster count does it for you (long-term injured to IR, then the practice squad, releasing only who is left over), or use the Demote-to-PS / Release actions to choose yourself.`);
              }
            }
            console.warn('[simWeek] blocked: user roster over 53 going into Week 1', userTeam.roster.length);
            return;
          }
        }

        // Guard: if ALL of this week's games are already played, nothing to do.
        // (Prevents double-sim on rapid button clicks or re-renders.)
        const weekGamesAll = state.schedule.filter(g => g.week === state.week);
        if (weekGamesAll.length > 0 && weekGamesAll.every(g => g.played)) {
          console.warn('[simWeek] blocked: all', weekGamesAll.length, 'games for week', state.week, 'already played');
          return;
        }

        const result = simulateOneWeek(state);
        if (!result) {
          console.warn('[simWeek] simulateOneWeek returned null. week:', state.week, 'schedule length:', state.schedule.length, 'unplayed this week:', weekGamesAll.filter(g => !g.played).length);
          return;
        }

        // Generate draft class preview when crossing the trade deadline
        const tradeDeadline = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).tradeDeadlineWeek;
        if (state.week === tradeDeadline && (!state.draftClassPreview || state.draftClassPreview.season !== state.season)) {
          set({ draftClassPreview: generateDraftClassPreview(state.season, state.leagueSettings?.draftClassStrength) });
        }

        // Generate weekly recap from this week's games
        const simmedWeek = state.week;
        const weekGames = (result.patch.schedule as GameResult[]).filter(g => g.week === simmedWeek && g.played);
        const recap = generateWeeklyRecap(weekGames, result.patch.teams as Team[], result.patch.players as Player[], state.season, simmedWeek, result.patch.newsItems as import('@/types').NewsItem[], state.userTeamId);
        const weeklyRecaps = [...state.weeklyRecaps, recap];

        // Main-loop telemetry. seasons_completed === 0 && week === 1 is the
        // "first sim" onboarding milestone — no separate event needed.
        trackEvent('week_simmed', {
          mode: 'week',
          season: state.season,
          week: simmedWeek,
          weeks: 1,
          seasons_completed: state.seasonHistory.length,
          spectator: !!state.isSpectator,
        });

        if (result.isSeasonOver) {
          const teams = result.patch.teams as Team[];
          const seeds = computePlayoffSeeds(teams);
          const bracket = buildBracket(seeds, teams);
          // Game plan persists across weeks — community ask (TimNation, others)
          // wanted their slider settings to apply to simmed games too, not just
          // Watch Live. Keep nextGamePlan set so the next sim picks it up.
          set({ ...result.patch, playoffSeeds: seeds, playoffBracket: bracket, weeklyRecaps });
        } else {
          set({ ...result.patch, weeklyRecaps });
        }

        // Update approval for user team based on this week's game
        {
          const st = get();
          const userTeam = st.teams.find(t => t.id === st.userTeamId);
          if (userTeam) {
            const userGame = weekGames.find(g => g.homeTeamId === st.userTeamId || g.awayTeamId === st.userTeamId);
            if (userGame) {
              const won = (userGame.homeTeamId === st.userTeamId && userGame.homeScore > userGame.awayScore) ||
                          (userGame.awayTeamId === st.userTeamId && userGame.awayScore > userGame.homeScore);
              const margin = Math.abs(userGame.homeScore - userGame.awayScore);
              const oppId = userGame.homeTeamId === st.userTeamId ? userGame.awayTeamId : userGame.homeTeamId;
              const isRivalry = (st.rivalries ?? []).some(r => r.intensity >= 30 &&
                ((r.team1Id === st.userTeamId && r.team2Id === oppId) || (r.team2Id === st.userTeamId && r.team1Id === oppId)));
              const approval = userTeam.approval ?? defaultApproval();
              const updated = updateApprovalAfterGame(approval, won, margin, isRivalry);
              set({ teams: st.teams.map(t => t.id === st.userTeamId ? { ...t, approval: updated } : t) });
            }
          }
        }

        // Discipline checks — suspensions, fines, incidents
        {
          const ds = get();
          const suspFreq = (ds.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).suspensionFrequency ?? 1.0;
          // Count down existing suspensions for the week just played FIRST, then
          // roll new ones. Ticking after the roll cleared a 1-game suspension
          // before the player missed anything (and cost N-1 games for N).
          const served = tickSuspensions(ds.players);
          const { events: discEvents, updatedPlayers: discPlayers } = checkDisciplineEvents(
            served, ds.userTeamId, ds.season, ds.week, suspFreq,
          );
          if (discEvents.length > 0) {
            const discNews = disciplineNewsItems(discEvents, ds.userTeamId, ds.season, ds.week);
            set({ players: discPlayers, newsItems: [...ds.newsItems, ...discNews] });
          } else {
            set({ players: served });
          }
        }

        // Check achievements after state update
        const newAchievements = checkAchievements(get());
        if (newAchievements.length > 0) {
          const current = get();
          set({ achievements: [...current.achievements, ...newAchievements] });
        }
      },

      simPreseasonWeek: () => {
        const state = get();
        if (state.phase !== 'preseason') return;
        const preSchedule = state.preseasonSchedule ?? [];
        const preWeek = state.preseasonWeek ?? 1;
        const settings = state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS;
        const numPreGames = settings.preseasonGames ?? 3;

        const weekGames = preSchedule.filter(g => g.week === preWeek && !g.played);
        if (weekGames.length === 0) return;

        // Sim preseason games at ~70% OVR (starters rest, backups play more)
        const simmedGames = weekGames.map(game => {
          const teamOf = (id: string) => state.teams.find(t => t.id === id);
          const homeRoster = atDepthPositions(teamOf(game.homeTeamId), gameDayRoster(teamOf(game.homeTeamId), state.players.filter(p => p.teamId === game.homeTeamId && !p.retired && !isPlayerSuspended(p))));
          const awayRoster = atDepthPositions(teamOf(game.awayTeamId), gameDayRoster(teamOf(game.awayTeamId), state.players.filter(p => p.teamId === game.awayTeamId && !p.retired && !isPlayerSuspended(p))));

          // Reduce OVR by ~30% for preseason (starters play limited snaps)
          const preseasonRoster = (roster: Player[]) => roster.map(p => ({
            ...p,
            ratings: { ...p.ratings, overall: Math.round(p.ratings.overall * 0.7 + Math.random() * 8) },
          }));

          const result = simulateGame(
            game, preseasonRoster(homeRoster), preseasonRoster(awayRoster),
            0, 0, 0, false, false,
          );
          return { ...result, played: true };
        });

        const newPreSchedule = preSchedule.map(g => {
          const simmed = simmedGames.find(s => s.id === g.id);
          return simmed ?? g;
        });

        // Injuries at 40% of normal rate
        const playerIdsInPreseason = new Set<string>();
        for (const g of simmedGames) {
          for (const pid of Object.keys(g.playerStats)) playerIdsInPreseason.add(pid);
        }
        const preInjuries = generateInjuries(state.players, playerIdsInPreseason, state.season);
        // Only apply 40% of injuries
        const filteredInjuries = new Map<string, NewInjury>();
        for (const [pid, inj] of preInjuries) {
          if (Math.random() < 0.4) filteredInjuries.set(pid, inj);
        }
        const injuredPlayers = state.players.map(p => {
          const newInj = filteredInjuries.get(p.id);
          if (newInj && !p.injury) return applyNewInjury(p, newInj, state.season).player;
          return p;
        });

        const nextPreWeek = preWeek + 1;
        const preseasonOver = nextPreWeek > numPreGames;

        // Generate news for user's preseason game
        const userGame = simmedGames.find(g => g.homeTeamId === state.userTeamId || g.awayTeamId === state.userTeamId);
        let newsItems = state.newsItems;
        if (userGame) {
          const isHome = userGame.homeTeamId === state.userTeamId;
          const userScore = isHome ? userGame.homeScore : userGame.awayScore;
          const oppScore = isHome ? userGame.awayScore : userGame.homeScore;
          const oppTeam = state.teams.find(t => t.id === (isHome ? userGame.awayTeamId : userGame.homeTeamId));
          const won = userScore > oppScore;
          newsItems = [...newsItems, makeNews({
            season: state.season, week: 0, type: 'system', teamId: state.userTeamId,
            headline: `Preseason Game ${preWeek}: ${won ? 'Win' : 'Loss'} vs ${oppTeam?.city ?? 'Opponent'} (${userScore}-${oppScore})`,
            body: 'Preseason results do not count toward the regular season record.',
            isUserTeam: true,
          })];
        }

        if (preseasonOver) {
          set({
            preseasonSchedule: newPreSchedule,
            preseasonWeek: nextPreWeek,
            phase: 'regular',
            week: 1,
            players: injuredPlayers,
            newsItems,
          });
        } else {
          set({
            preseasonSchedule: newPreSchedule,
            preseasonWeek: nextPreWeek,
            players: injuredPlayers,
            newsItems,
          });
        }
      },

      skipPreseason: () => {
        const state = get();
        if (state.phase !== 'preseason') return;
        set({ phase: 'regular', week: 1, preseasonWeek: 0 });
      },

      simToWeek: (targetWeek: number) => {
        // Compute all weeks in a single pass to avoid stale get() issues
        const current = get();
        if (current.phase !== 'regular') return;

        let schedule = [...current.schedule];
        let teams = [...current.teams];
        let players = [...current.players];
        let week = current.week;
        let newsItems = [...current.newsItems];
        let tradeProposals = [...current.tradeProposals];
        let tradeRumors = [...(current.tradeRumors ?? [])];
        let rivalries = [...(current.rivalries ?? [])];
        let weeklyRecaps = [...current.weeklyRecaps];
        let freeAgents = current.freeAgents;
        let isSeasonOver = false;

        for (let guard = 0; guard < 200 && week < targetWeek; guard++) {
          const simmedWeek = week;
          const fakeState = { ...current, schedule, teams, players, freeAgents, week, newsItems, tradeProposals, tradeRumors, rivalries, weeklyRecaps, phase: 'regular' as const } as LeagueState;
          const result = simulateOneWeek(fakeState);
          if (!result) break;

          schedule = result.patch.schedule as typeof schedule;
          teams = result.patch.teams as typeof teams;
          players = result.patch.players as typeof players;
          week = result.patch.week as number;
          newsItems = result.patch.newsItems as typeof newsItems;
          tradeProposals = result.patch.tradeProposals as typeof tradeProposals;
          tradeRumors = (result.patch.tradeRumors as typeof tradeRumors) ?? tradeRumors;
          rivalries = (result.patch.rivalries as typeof rivalries) ?? rivalries;
          // AI IR upkeep can release players to free agency.
          freeAgents = (result.patch.freeAgents as typeof freeAgents) ?? freeAgents;

          // Generate recap for the week just simmed
          const weekGames = schedule.filter(g => g.week === simmedWeek && g.played);
          const recap = generateWeeklyRecap(weekGames, teams, players, current.season, simmedWeek, newsItems, current.userTeamId);
          weeklyRecaps = [...weeklyRecaps, recap];

          if (result.isSeasonOver) {
            isSeasonOver = true;
            break;
          }
        }

        if (week > current.week) {
          trackEvent('week_simmed', {
            mode: 'to_week',
            season: current.season,
            week: current.week,
            to_week: week,
            weeks: week - current.week,
            seasons_completed: current.seasonHistory.length,
            spectator: !!current.isSpectator,
          });
        }

        if (isSeasonOver) {
          // Compute playoff bracket here in the same set() call to avoid stale get()
          const seeds = computePlayoffSeeds(teams);
          const bracket = buildBracket(seeds, teams);
          set({ schedule, teams, players, freeAgents, week, newsItems, tradeProposals, tradeRumors, rivalries, weeklyRecaps, phase: 'playoffs', playoffSeeds: seeds, playoffBracket: bracket });
        } else {
          set({ schedule, teams, players, freeAgents, week, newsItems, tradeProposals, tradeRumors, rivalries, weeklyRecaps, phase: 'regular' });
        }
      },

      advanceToPlayoffs: () => {
        const state = get();
        const seeds = computePlayoffSeeds(state.teams);
        const bracket = buildBracket(seeds, state.teams);
        // Decrement injury timers by one week for the bye between the regular
        // season and the wild card round.
        const players = decrementInjuryWeeks(state.players, 1);
        set({ phase: 'playoffs', playoffSeeds: seeds, playoffBracket: bracket, players, playoffInjuryRound: 1 });
      },

      simPlayoffGame: (matchupId: string) => {
        const state = get();
        if (!state.playoffBracket || !state.playoffSeeds) return;

        const matchup = state.playoffBracket.find(m => m.id === matchupId);
        if (!matchup || matchup.winnerId || !matchup.homeTeamId || !matchup.awayTeamId) return;

        // Decrement injuries once per playoff round. The championship sits a
        // week after the conference championship in real life, so round 4 ticks
        // two weeks. We dispatch based on the gap to the last decremented round.
        const lastRound = state.playoffInjuryRound ?? 1;
        const weeksToTick = matchup.round === 4 ? (matchup.round + 1) - lastRound : matchup.round - lastRound;
        const injuryDecPlayers = weeksToTick > 0 ? decrementInjuryWeeks(state.players, weeksToTick) : state.players;

        const homeTeam = state.teams.find(t => t.id === matchup.homeTeamId);
        const awayTeam = state.teams.find(t => t.id === matchup.awayTeamId);
        const homeRosterRaw = injuryDecPlayers.filter(p => p.teamId === matchup.homeTeamId && !isPlayerSuspended(p));
        const awayRosterRaw = injuryDecPlayers.filter(p => p.teamId === matchup.awayTeamId && !isPlayerSuspended(p));
        const homeRoster = gameLineup(homeTeam, homeRosterRaw).roster;
        const awayRoster = gameLineup(awayTeam, awayRosterRaw).roster;

        const tempGame: GameResult = {
          id: matchupId,
          week: 99,
          season: state.season,
          homeTeamId: matchup.homeTeamId,
          awayTeamId: matchup.awayTeamId,
          homeScore: 0,
          awayScore: 0,
          played: false,
          playerStats: {},
        };

        let result = simulateGame(tempGame, homeRoster, awayRoster);

        // Defensive: if the playoff score matches a regular-season game between
        // the same two teams this season, re-simulate once so users don't see
        // an identical score and think it's a bug. (Math.random() should make
        // duplicates near-impossible, but this is cheap insurance.)
        const sameMatchupRegGame = state.schedule.find(g =>
          g.played &&
          ((g.homeTeamId === matchup.homeTeamId && g.awayTeamId === matchup.awayTeamId) ||
           (g.homeTeamId === matchup.awayTeamId && g.awayTeamId === matchup.homeTeamId)) &&
          g.homeScore === result.homeScore && g.awayScore === result.awayScore,
        );
        if (sameMatchupRegGame) {
          result = simulateGame(tempGame, homeRoster, awayRoster);
        }

        const winnerId =
          result.homeScore > result.awayScore ? matchup.homeTeamId : matchup.awayTeamId;

        let updatedBracket = state.playoffBracket.map(m =>
          m.id === matchupId
            ? { ...m, homeScore: result.homeScore, awayScore: result.awayScore, winnerId }
            : m,
        );

        updatedBracket = propagateWinner(updatedBracket, matchupId, winnerId, state.playoffSeeds);

        const superBowl = updatedBracket.find(m => m.id === 'championship');
        const existingChampions = state.champions ?? [];
        const newChampions =
          superBowl?.winnerId && !existingChampions.find(c => c.season === state.season)
            ? [...existingChampions, { season: state.season, teamId: superBowl.winnerId }]
            : existingChampions;

        let newNewsItems = state.newsItems;
        let finalsMvpPlayerId = state.finalsMvpPlayerId;
        if (superBowl?.winnerId && !existingChampions.find(c => c.season === state.season)) {
          const champTeam = state.teams.find(t => t.id === superBowl.winnerId);
          if (champTeam) {
            newNewsItems = [...newNewsItems, makeNews({
              season: state.season,
              week: 99,
              type: 'milestone',
              teamId: champTeam.id,
              headline: `${champTeam.city} ${champTeam.name} win The Championship ${state.season}!`,
              isUserTeam: champTeam.id === state.userTeamId,
            })];
          }
          // Determine Finals MVP: best performer from winning team in the SB game
          if (matchupId === 'championship') {
            const winnerRoster = state.players.filter(p => p.teamId === winnerId);
            const winnerIds = new Set(winnerRoster.map(p => p.id));
            let bestScore = -1;
            let bestId = '';
            for (const [pid, stats] of Object.entries(result.playerStats)) {
              if (!winnerIds.has(pid)) continue;
              const s = stats as Partial<PlayerStats>;
              const score = (s.passYards ?? 0) * 0.04 + (s.passTDs ?? 0) * 6
                + (s.rushYards ?? 0) * 0.1 + (s.rushTDs ?? 0) * 6
                + (s.receivingYards ?? 0) * 0.1 + (s.receivingTDs ?? 0) * 6
                + (s.tackles ?? 0) * 1 + (s.sacks ?? 0) * 3 + (s.defensiveINTs ?? 0) * 5;
              if (score > bestScore) {
                bestScore = score;
                bestId = pid;
              }
            }
            if (bestId) finalsMvpPlayerId = bestId;
          }
        }

        // Store the full game result in the schedule so BoxScoreModal can access it
        const playoffGameResult: GameResult = {
          ...result,
          id: matchupId,
          played: true,
        };
        const updatedSchedule = [...state.schedule.filter(g => g.id !== matchupId), playoffGameResult];

        // Generate playoff recap for this game's round
        const playoffWeek = 100 + matchup.round;
        const singleGameRecap = generateWeeklyRecap([playoffGameResult], state.teams, state.players, state.season, playoffWeek);
        const existingRecap = (state.weeklyRecaps ?? []).find(r => r.season === state.season && r.week === playoffWeek);
        const mergedRecap = existingRecap
          ? { ...existingRecap, segments: [...existingRecap.segments, ...singleGameRecap.segments].sort((a, b) => b.priority - a.priority).slice(0, 10) }
          : singleGameRecap;
        const updatedRecaps = [...(state.weeklyRecaps ?? []).filter(r => !(r.season === state.season && r.week === playoffWeek)), mergedRecap];

        const newInjuryRound = weeksToTick > 0 ? (matchup.round === 4 ? matchup.round + 1 : matchup.round) : lastRound;
        // Roll re-injury for any player who played through an injury
        const homeIds = new Set(homeRosterRaw.map(p => p.id));
        const awayIds = new Set(awayRosterRaw.map(p => p.id));
        const bothIds = new Set([...homeIds, ...awayIds]);
        const homeTeamName = homeTeam ? `${homeTeam.city} ${homeTeam.name}` : 'home team';
        const awayTeamName = awayTeam ? `${awayTeam.city} ${awayTeam.name}` : 'away team';
        const gameLabel = `${awayTeamName} at ${homeTeamName}`;
        const reInj = rollReInjuries(injuryDecPlayers, bothIds, gameLabel, state.season, 100 + matchup.round, state.userTeamId);
        set({ playoffBracket: updatedBracket, champions: newChampions, newsItems: [...newNewsItems, ...reInj.news], finalsMvpPlayerId, schedule: updatedSchedule, weeklyRecaps: updatedRecaps, players: reInj.players, playoffInjuryRound: newInjuryRound });
        // Check achievements after each playoff game (catches Champion, etc.)
        const newAch = checkAchievements(get());
        if (newAch.length > 0) {
          const cur = get();
          set({ achievements: [...cur.achievements, ...newAch] });
        }
      },

      simNextPlayoffGame: () => {
        const state = get();
        if (!state.playoffBracket) return;
        // Block championship until All-Star Game is played
        const next = state.playoffBracket
          .filter(m => !m.winnerId && m.homeTeamId && m.awayTeamId)
          .filter(m => m.id !== 'championship' || state.allStarGame?.played)
          .sort((a, b) => a.round - b.round)[0];
        if (!next) {
          // If blocked on All-Star, auto-sim it
          if (!state.allStarGame?.played) {
            const confsDone = state.playoffBracket.find(m => m.id === 'ac-conf')?.winnerId && state.playoffBracket.find(m => m.id === 'nc-conf')?.winnerId;
            if (confsDone) get().simAllStarGame();
          }
          return;
        }
        get().simPlayoffGame(next.id);
      },

      simAllPlayoffGames: () => {
        const state = get();
        if (!state.playoffBracket || !state.playoffSeeds) return;

        let bracket = [...state.playoffBracket.map(m => ({ ...m }))];
        let champions = state.champions ?? [];
        let newsItems = state.newsItems;
        let finalsMvpPlayerId = state.finalsMvpPlayerId;
        const playoffResults: GameResult[] = [];
        let accumulatedPlayers = state.players;
        let injuryRound = state.playoffInjuryRound ?? 1;

        let allStarDone = !!state.allStarGame?.played;
        for (let guard = 0; guard < 200; guard++) {
          const next = bracket
            .filter(m => !m.winnerId && m.homeTeamId && m.awayTeamId)
            .filter(m => m.id !== 'championship' || allStarDone)
            .sort((a, b) => a.round - b.round)[0];
          if (!next) {
            // Auto-sim All-Star if blocking
            if (!allStarDone) {
              get().simAllStarGame();
              allStarDone = true;
              continue;
            }
            break;
          }

          // Bump injury timers once per round (championship ticks two weeks
          // for the bye between conference champ and championship).
          const nextRoundTarget = next.round === 4 ? next.round + 1 : next.round;
          const weeksToTick = nextRoundTarget - injuryRound;
          if (weeksToTick > 0) {
            accumulatedPlayers = decrementInjuryWeeks(accumulatedPlayers, weeksToTick);
            injuryRound = nextRoundTarget;
          }

          const homeRosterRaw = accumulatedPlayers.filter(p => p.teamId === next.homeTeamId && !isPlayerSuspended(p));
          const awayRosterRaw = accumulatedPlayers.filter(p => p.teamId === next.awayTeamId && !isPlayerSuspended(p));
          const homeTeam = state.teams.find(t => t.id === next.homeTeamId);
          const awayTeam = state.teams.find(t => t.id === next.awayTeamId);
          const homeRoster = gameLineup(homeTeam, homeRosterRaw).roster;
          const awayRoster = gameLineup(awayTeam, awayRosterRaw).roster;

          const tempGame: GameResult = {
            id: next.id, week: 99, season: state.season,
            homeTeamId: next.homeTeamId!, awayTeamId: next.awayTeamId!,
            homeScore: 0, awayScore: 0, played: false, playerStats: {},
          };
          const result = simulateGame(tempGame, homeRoster, awayRoster);
          const winnerId = result.homeScore >= result.awayScore ? next.homeTeamId! : next.awayTeamId!;

          playoffResults.push({ ...result, id: next.id, played: true });

          // Re-injury rolls for any player who played through an injury
          const rosterIds = new Set<string>([...homeRosterRaw, ...awayRosterRaw].map(p => p.id));
          const gameLabel = `${awayTeam?.city ?? 'AWY'} ${awayTeam?.name ?? ''} at ${homeTeam?.city ?? 'HOM'} ${homeTeam?.name ?? ''}`.trim();
          const reInj = rollReInjuries(accumulatedPlayers, rosterIds, gameLabel, state.season, 100 + next.round, state.userTeamId);
          accumulatedPlayers = reInj.players;
          if (reInj.news.length > 0) newsItems = [...newsItems, ...reInj.news];

          // Update bracket in local array
          bracket = bracket.map(m =>
            m.id === next.id ? { ...m, homeScore: result.homeScore, awayScore: result.awayScore, winnerId } : m,
          );
          bracket = propagateWinner(bracket, next.id, winnerId, state.playoffSeeds);

          // Check Championship
          const superBowl = bracket.find(m => m.id === 'championship');
          if (superBowl?.winnerId && !champions.find(c => c.season === state.season)) {
            champions = [...champions, { season: state.season, teamId: superBowl.winnerId }];
            const champTeam = state.teams.find(t => t.id === superBowl.winnerId);
            if (champTeam) {
              newsItems = [...newsItems, makeNews({
                season: state.season, week: 99, type: 'milestone', teamId: champTeam.id,
                headline: `${champTeam.city} ${champTeam.name} win The Championship ${state.season}!`,
                isUserTeam: champTeam.id === state.userTeamId,
              })];
            }
            if (next.id === 'championship') {
              const winnerRoster = state.players.filter(p => p.teamId === winnerId);
              const winnerIds = new Set(winnerRoster.map(p => p.id));
              let bestScore = -1;
              let bestId = '';
              for (const [pid, stats] of Object.entries(result.playerStats)) {
                if (!winnerIds.has(pid)) continue;
                const s = stats as Partial<PlayerStats>;
                const score = (s.passYards ?? 0) * 0.04 + (s.passTDs ?? 0) * 6
                  + (s.rushYards ?? 0) * 0.1 + (s.rushTDs ?? 0) * 6
                  + (s.receivingYards ?? 0) * 0.1 + (s.receivingTDs ?? 0) * 6
                  + (s.tackles ?? 0) * 1 + (s.sacks ?? 0) * 3 + (s.defensiveINTs ?? 0) * 5;
                if (score > bestScore) { bestScore = score; bestId = pid; }
              }
              if (bestId) finalsMvpPlayerId = bestId;
            }
          }
        }

        // Store playoff game results in schedule for BoxScoreModal access
        const existingIds = new Set(playoffResults.map(r => r.id));
        const updatedSchedule = [...state.schedule.filter(g => !existingIds.has(g.id)), ...playoffResults];

        // Generate playoff recaps grouped by round
        const resultsByRound = new Map<number, GameResult[]>();
        for (const r of playoffResults) {
          const m = bracket.find(b => b.id === r.id);
          const round = m?.round ?? 1;
          if (!resultsByRound.has(round)) resultsByRound.set(round, []);
          resultsByRound.get(round)!.push(r);
        }
        let updatedRecaps = [...(state.weeklyRecaps ?? [])];
        for (const [round, results] of resultsByRound) {
          const playoffWeek = 100 + round;
          const recap = generateWeeklyRecap(results, state.teams, state.players, state.season, playoffWeek);
          updatedRecaps = [...updatedRecaps.filter(r => !(r.season === state.season && r.week === playoffWeek)), recap];
        }

        set({ playoffBracket: bracket, champions, newsItems, finalsMvpPlayerId, schedule: updatedSchedule, weeklyRecaps: updatedRecaps, players: accumulatedPlayers, playoffInjuryRound: injuryRound });
        // Check achievements after playoffs
        const newAchievementsP = checkAchievements(get());
        if (newAchievementsP.length > 0) {
          const cur = get();
          set({ achievements: [...cur.achievements, ...newAchievementsP] });
        }
      },

      /** Sim all games in the current playoff round (e.g. all Wild Card games). */
      simPlayoffRound: () => {
        const state = get();
        if (!state.playoffBracket || !state.playoffSeeds) return;
        const unplayed = state.playoffBracket
          .filter(m => !m.winnerId && m.homeTeamId && m.awayTeamId);
        if (unplayed.length === 0) return;
        const currentRound = Math.min(...unplayed.map(m => m.round));
        const allRoundGames = unplayed.filter(m => m.round === currentRound);

        // Always skip the user's matchup so they can watch it live.
        // Previously if the user's game was the only one left in the round,
        // it got auto-simmed and the Watch Live commit would lose to the
        // pre-sim result in a race. Now we always skip, and the playoffs
        // page surfaces a dedicated "Watch Live" button for the user's game.
        const userMatchup = allRoundGames.find(m => m.homeTeamId === state.userTeamId || m.awayTeamId === state.userTeamId);
        const roundGames = userMatchup
          ? allRoundGames.filter(m => m !== userMatchup)
          : allRoundGames;
        if (roundGames.length === 0) return;

        let bracket = [...state.playoffBracket.map(m => ({ ...m }))];
        let champions = state.champions ?? [];
        let newsItems = state.newsItems;
        let finalsMvpPlayerId = state.finalsMvpPlayerId;
        const playoffResults: GameResult[] = [];

        // Decrement injuries once for this round (championship counts as two
        // weeks because of the bye between conference champ and championship).
        const lastRound = state.playoffInjuryRound ?? 1;
        const weeksToTick = currentRound === 4 ? (currentRound + 1) - lastRound : currentRound - lastRound;
        const roundPlayers = weeksToTick > 0 ? decrementInjuryWeeks(state.players, weeksToTick) : state.players;
        const newInjuryRound = weeksToTick > 0 ? (currentRound === 4 ? currentRound + 1 : currentRound) : lastRound;

        for (const game of roundGames) {
          const matchup = bracket.find(m => m.id === game.id);
          if (!matchup || !matchup.homeTeamId || !matchup.awayTeamId) continue;

          const homeRosterRaw = roundPlayers.filter(p => p.teamId === matchup.homeTeamId && !isPlayerSuspended(p));
          const awayRosterRaw = roundPlayers.filter(p => p.teamId === matchup.awayTeamId && !isPlayerSuspended(p));
          const homeTeam = state.teams.find(t => t.id === matchup.homeTeamId);
          const awayTeam = state.teams.find(t => t.id === matchup.awayTeamId);
          const homeRoster = gameLineup(homeTeam, homeRosterRaw).roster;
          const awayRoster = gameLineup(awayTeam, awayRosterRaw).roster;

          const tempGame: GameResult = {
            id: matchup.id, week: 99, season: state.season,
            homeTeamId: matchup.homeTeamId!, awayTeamId: matchup.awayTeamId!,
            homeScore: 0, awayScore: 0, played: false, playerStats: {},
          };
          const result = simulateGame(tempGame, homeRoster, awayRoster);
          const winnerId = result.homeScore >= result.awayScore ? matchup.homeTeamId! : matchup.awayTeamId!;

          playoffResults.push({ ...result, id: matchup.id, played: true });

          bracket = bracket.map(m =>
            m.id === matchup.id ? { ...m, homeScore: result.homeScore, awayScore: result.awayScore, winnerId } : m,
          );
          bracket = propagateWinner(bracket, matchup.id, winnerId, state.playoffSeeds);

          // Check if this was the Championship game
          const superBowl = bracket.find(m => m.id === 'championship');
          if (superBowl?.winnerId && !champions.find(c => c.season === state.season)) {
            champions = [...champions, { season: state.season, teamId: superBowl.winnerId }];
            const champTeam = state.teams.find(t => t.id === superBowl.winnerId);
            if (champTeam) {
              newsItems = [...newsItems, makeNews({
                season: state.season, week: 99, type: 'milestone', teamId: champTeam.id,
                headline: `${champTeam.city} ${champTeam.name} win The Championship ${state.season}!`,
                isUserTeam: champTeam.id === state.userTeamId,
              })];
            }
            if (matchup.id === 'championship') {
              const winnerRoster = state.players.filter(p => p.teamId === winnerId);
              const winnerIds = new Set(winnerRoster.map(p => p.id));
              let bestScore = -1;
              let bestId = '';
              for (const [pid, stats] of Object.entries(result.playerStats)) {
                if (!winnerIds.has(pid)) continue;
                const s = stats as Partial<PlayerStats>;
                const score = (s.passYards ?? 0) * 0.04 + (s.passTDs ?? 0) * 6
                  + (s.rushYards ?? 0) * 0.1 + (s.rushTDs ?? 0) * 6
                  + (s.receivingYards ?? 0) * 0.1 + (s.receivingTDs ?? 0) * 6
                  + (s.tackles ?? 0) * 1 + (s.sacks ?? 0) * 3 + (s.defensiveINTs ?? 0) * 5;
                if (score > bestScore) { bestScore = score; bestId = pid; }
              }
              if (bestId) finalsMvpPlayerId = bestId;
            }
          }
        }

        // Store playoff game results in schedule for BoxScoreModal access
        const existingIds = new Set(playoffResults.map(r => r.id));
        const updatedSchedule = [...state.schedule.filter(g => !existingIds.has(g.id)), ...playoffResults];

        // Generate playoff recap for the round (week = 100 + round to distinguish from regular season)
        const playoffWeek = 100 + currentRound;
        const playoffRecap = generateWeeklyRecap(playoffResults, state.teams, state.players, state.season, playoffWeek);
        const updatedRecaps = [...(state.weeklyRecaps ?? []).filter(r => !(r.season === state.season && r.week === playoffWeek)), playoffRecap];

        // Re-injury rolls for any player who played through in this round
        const playedIds = new Set<string>();
        for (const g of roundGames) {
          if (g.homeTeamId) roundPlayers.filter(p => p.teamId === g.homeTeamId).forEach(p => playedIds.add(p.id));
          if (g.awayTeamId) roundPlayers.filter(p => p.teamId === g.awayTeamId).forEach(p => playedIds.add(p.id));
        }
        const reInjAll = rollReInjuries(roundPlayers, playedIds, `Round ${currentRound}`, state.season, playoffWeek, state.userTeamId);

        set({ playoffBracket: bracket, champions, newsItems: [...newsItems, ...reInjAll.news], finalsMvpPlayerId, schedule: updatedSchedule, weeklyRecaps: updatedRecaps, players: reInjAll.players, playoffInjuryRound: newInjuryRound });
      },

      // PRD-03: Advance from playoffs to re-signing phase
      advanceToResigning: () => {
        const state = get();
        const userTeam = state.teams.find(t => t.id === state.userTeamId);
        if (!userTeam) return;

        // A fired GM can't advance — FiredModal owns the next step (take a
        // new job or start a new league). Before this guard, every press of
        // "Advance to Re-signing" re-ran the firing and logged another
        // gm_fired (up to 63 per device-season in prod).
        if (state.firedState?.fired) return;

        // Owner approval can hit 0 during the season (−1 per loss). That GM
        // is fired too, but only AFTER the season is closed out below
        // (history, retirements, cap growth) — the same order as a firing
        // triggered by the end-of-season review, so a fired GM who takes a
        // new job can enter re-signing without re-running any of it.
        const userApprovalVal = userTeam?.approval?.ownerApproval ?? 50;
        const firedDuringSeason = userApprovalVal <= 0;

        // Process retirements BEFORE re-signing so retired players' cap is freed up
        const retiredIds = new Set<string>();
        const retirementNews: NewsItem[] = [];
        const playersAfterRetirement = state.players.map(p => {
          const posAging = POSITION_AGING[p.position];
          if (p.retired || !p.teamId || p.age < (posAging?.retireAge ?? 35)) return p;
          const retireAge = posAging?.retireAge ?? 35;
          const retireRate = posAging?.retireRate ?? 0.10;
          const retirementChance = Math.min(0.90, retireRate + (p.age - retireAge) * 0.12);
          if (Math.random() < retirementChance) {
            retiredIds.add(p.id);
            if (p.ratings.overall >= 70) {
              retirementNews.push(makeNews({
                season: state.season,
                week: 0,
                type: 'milestone',
                playerIds: [p.id],
                headline: `${p.firstName} ${p.lastName} announces retirement after ${p.experience} season${p.experience !== 1 ? 's' : ''}.`,
                isUserTeam: p.teamId === state.userTeamId,
              }));
            }
            return { ...p, retired: true };
          }
          return p;
        }).map(p =>
          // Stamp the team each player finished the season on, before any
          // offseason move. Rollover credits the season log to this team, so
          // a player who then signs elsewhere (or retires) keeps the season
          // under the team he played it for.
          p.teamId && p.stats.gamesPlayed > 0 && !p.seasonTeamId
            ? { ...p, seasonTeamId: p.teamId }
            : p,
        );

        // Remove retired players from team rosters
        const teamsAfterRetirement = retiredIds.size > 0
          ? state.teams.map(t => {
              const retiredFromTeam = playersAfterRetirement.filter(p => retiredIds.has(p.id) && t.roster.includes(p.id));
              if (retiredFromTeam.length === 0) return t;
              const salaryDrop = retiredFromTeam.reduce((sum, p) => sum + p.contract.salary, 0);
              return {
                ...t,
                roster: t.roster.filter(id => !retiredIds.has(id)),
                depthChart: POSITIONS.reduce<Record<Position, string[]>>((acc, pos) => {
                  acc[pos] = (t.depthChart[pos] ?? []).filter(id => !retiredIds.has(id));
                  return acc;
                }, {} as Record<Position, string[]>),
                totalPayroll: Math.max(0, t.totalPayroll - salaryDrop),
              };
            })
          : state.teams;

        const currentUserTeam = teamsAfterRetirement.find(t => t.id === state.userTeamId) ?? userTeam;
        const { expiringPlayers, resigningPlayers, holdoutDemands, holdoutNews } =
          buildUserResigningSetup(playersAfterRetirement, state.players, currentUserTeam, state.season);

        // Grow salary cap for the upcoming offseason (so cap space is visible during re-signing)
        const settings = state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS;
        const capGrowthMult = 1 + (settings.capGrowthRate / 100);

        // Recalculate all team payrolls from scratch + apply cap growth
        // For user's team: exclude expiring players so cap space shows "committed" payroll
        // Each re-signing will add to payroll, making cap space go down (intuitive UX)
        const expiringIds = new Set(expiringPlayers.map(p => p.id));
        const recalcTeams = teamsAfterRetirement.map(t => ({
          ...t,
          salaryCap: Math.round(t.salaryCap * capGrowthMult * 10) / 10,
          totalPayroll: t.id === state.userTeamId
            ? resigningPhasePayroll(t, playersAfterRetirement, expiringIds)
            : recalculateTeamPayroll(t, playersAfterRetirement),
        }));

        // Build SeasonSummary for the just-completed season so /history shows it immediately
        const alreadyInHistory = state.seasonHistory.some(s => s.season === state.season);
        let updatedSeasonHistory = state.seasonHistory;
        if (!alreadyInHistory) {
          const awards = computeSeasonAwards(state);
          const userTeamObj = state.teams.find(t => t.id === state.userTeamId);

          let userPlayoffResult: import('@/types').SeasonSummary['userPlayoffResult'] = 'missed';
          if (state.playoffBracket && state.playoffSeeds) {
            const userInPlayoffs = Object.values(state.playoffSeeds).flat().includes(state.userTeamId);
            if (userInPlayoffs) {
              const sbGame = state.playoffBracket.find(m => m.id === 'championship');
              const confGames = state.playoffBracket.filter(m => m.round === 3);
              const divGames = state.playoffBracket.filter(m => m.round === 2);

              if (sbGame?.winnerId === state.userTeamId) userPlayoffResult = 'champion';
              else if (sbGame?.homeTeamId === state.userTeamId || sbGame?.awayTeamId === state.userTeamId) userPlayoffResult = 'runnerup';
              else if (confGames.some(m => m.homeTeamId === state.userTeamId || m.awayTeamId === state.userTeamId)) userPlayoffResult = 'conference';
              else if (divGames.some(m => m.homeTeamId === state.userTeamId || m.awayTeamId === state.userTeamId)) userPlayoffResult = 'divisional';
              else userPlayoffResult = 'wildcard';
            }
          }

          const champion = state.champions.find(c => c.season === state.season);

          const acTeams = state.teams.filter(t => t.conference === 'AC');
          const ncTeams = state.teams.filter(t => t.conference === 'NC');
          const bestAc = [...acTeams].sort((a, b) => b.record.wins - a.record.wins || a.record.losses - b.record.losses)[0];
          const bestNc = [...ncTeams].sort((a, b) => b.record.wins - a.record.wins || a.record.losses - b.record.losses)[0];

          const { first: allLeagueFirst, second: allLeagueSecond, allRookie: allRookieTeam } = computeAllLeagueTeams(state, awards);

          const seasonSummary: import('@/types').SeasonSummary = {
            season: state.season,
            championTeamId: champion?.teamId ?? '',
            finalsMvpId: state.finalsMvpPlayerId ?? '',
            finalsMvpGameStats: (() => {
              const sbGame = state.schedule.find(g => g.id === 'championship' && g.played);
              return sbGame && state.finalsMvpPlayerId ? sbGame.playerStats[state.finalsMvpPlayerId] : undefined;
            })(),
            awards,
            bestRecord: {
              ac: { teamId: bestAc?.id ?? '', wins: bestAc?.record.wins ?? 0, losses: bestAc?.record.losses ?? 0 },
              nc: { teamId: bestNc?.id ?? '', wins: bestNc?.record.wins ?? 0, losses: bestNc?.record.losses ?? 0 },
            },
            allLeagueFirst,
            allLeagueSecond,
            allRookieTeam,
            retiredPlayers: playersAfterRetirement
              .filter(p => retiredIds.has(p.id) && (p.ratings.overall >= 65 || p.experience >= 5))
              .sort((a, b) => b.ratings.overall - a.ratings.overall)
              .map(p => ({
                playerId: p.id,
                name: `${p.firstName} ${p.lastName}`,
                position: p.position,
                teamId: p.teamId ?? '',
                age: p.age,
              })),
            statLeaders: {
              passYards: (() => {
                const top = state.players.reduce((best, p) =>
                  p.stats.passYards > (best?.stats.passYards ?? 0) ? p : best, state.players[0]);
                return top ? { playerId: top.id, value: top.stats.passYards } : { playerId: '', value: 0 };
              })(),
              rushYards: (() => {
                const top = state.players.reduce((best, p) =>
                  p.stats.rushYards > (best?.stats.rushYards ?? 0) ? p : best, state.players[0]);
                return top ? { playerId: top.id, value: top.stats.rushYards } : { playerId: '', value: 0 };
              })(),
              sacks: (() => {
                const top = state.players.reduce((best, p) =>
                  p.stats.sacks > (best?.stats.sacks ?? 0) ? p : best, state.players[0]);
                return top ? { playerId: top.id, value: top.stats.sacks } : { playerId: '', value: 0 };
              })(),
            },
            userTeamId: state.userTeamId ?? undefined,
            userRecord: {
              wins: userTeamObj?.record.wins ?? 0,
              losses: userTeamObj?.record.losses ?? 0,
            },
            userPlayoffResult,
          };

          updatedSeasonHistory = [...state.seasonHistory, seasonSummary];
          trackEvent('season_completed', {
            season: state.season,
            seasons_completed: updatedSeasonHistory.length,
            wins: seasonSummary.userRecord.wins,
            losses: seasonSummary.userRecord.losses,
            playoff_result: seasonSummary.userPlayoffResult,
            spectator: !!state.isSpectator,
          });
          // Season-end sign-up test: enrol a guest and, in the modal arm, queue
          // this season's modal for the next non-game page (src/lib/seasonSignup.ts).
          noteSeasonCompletedForSignup(state.season);
        }

        // Process end-of-season approval for user team
        const approvalNews: import('@/types').NewsItem[] = [];
        // Determine user's playoff result for approval
        const userPR = playoffResultFor(state.playoffBracket, state.userTeamId);
        let postUpdateFiredApproval: ApprovalState | null = null;
        const finalTeams = recalcTeams.map(t => {
          if (t.id !== state.userTeamId) return t;
          const approval = t.approval ?? defaultApproval();
          const evaluated = evaluateObjectives(approval.objectives, t, userPR, playersAfterRetirement, state.season);
          // Compute season profit so the owner reacts to financial mismanagement
          // (Tyler 4/27). Same revenue/expense model as the Finances cards.
          const gp = t.record.wins + t.record.losses;
          const seasonsP = state.champions.length;
          const tvRev = 330 + seasonsP * 8;
          const localRev = 80 + t.record.wins * 3;
          const gameDayRev = gp * (3.5 + t.record.wins * 0.15);
          const merchRev = 40 + t.record.wins * 1.5;
          const revenue = tvRev + localRev + gameDayRev + merchRev;
          const coachPay = (t.coaches ?? []).reduce((s, c) => s + (c.salary ?? 0), 0);
          const coachDeadCap = (t.deadCap ?? []).filter(d => d.isCoaching).reduce((s, d) => s + d.amount, 0);
          const luxTax = computeLuxuryTax(t.totalPayroll, t.salaryCap);
          const expenses = t.totalPayroll + coachPay + coachDeadCap + luxTax;
          const seasonProfit = Math.round((revenue - expenses) * 10) / 10;
          const updated = updateApprovalEndOfSeason({ ...approval, objectives: evaluated }, userPR, evaluated, seasonProfit);
          // Generate new objectives for next season
          updated.objectives = generateSeasonObjectives(t, playersAfterRetirement, state.season + 1, userPR);
          // Warning news
          if (updated.warningIssued && !approval.warningIssued) {
            approvalNews.push(makeNews({
              season: state.season, week: 99, type: 'system',
              headline: `Sources say ${t.city} ownership is losing patience with GM. One more bad season could mean changes.`,
              isUserTeam: true,
            }));
          }
          // Capture the post-update approval so we can trigger firing in
          // the SAME season the threshold is crossed (vampkiller 4/27 PM:
          // "I don't get fired even when on the hot seat" — was triggering
          // one season late because the early-return check at the top of
          // this action read pre-update approval).
          if (updated.ownerApproval <= 0) postUpdateFiredApproval = updated;
          return { ...t, approval: updated };
        });

        if (postUpdateFiredApproval || firedDuringSeason) {
          // Once per firing. acceptGmJob re-runs this action for legacy saves
          // that were fired before the season was closed out; it leaves the
          // fired season on firedState (fired: false) so that pass isn't
          // logged as a second firing.
          if (state.firedState?.season !== state.season) {
            trackEvent('gm_fired', {
              season: state.season,
              seasons_completed: updatedSeasonHistory.length,
              tenure_seasons: finalTeams.find(t => t.id === state.userTeamId)?.approval?.tenureSeasons ?? 0,
              // Approval going into the end-of-season review — the review
              // itself zeroes ownerApproval as its firing signal.
              final_approval: userApprovalVal,
            });
          }
          // holdoutNews is left out: those demands belong to the team the
          // user no longer runs (acceptGmJob builds the new team's).
          set({
            firedState: {
              fired: true,
              season: state.season,
              reason: 'Owner lost patience after repeated underperformance.',
            },
            teams: finalTeams,
            players: playersAfterRetirement,
            newsItems: [...state.newsItems, ...retirementNews, ...approvalNews, makeNews({
              season: state.season, week: 99, type: 'system',
              headline: `${state.teams.find(t => t.id === state.userTeamId)?.city ?? 'The franchise'} ownership has fired the GM after a disastrous season. Your time is up.`,
              isUserTeam: true,
            })],
            seasonHistory: updatedSeasonHistory,
          });
          return;
        }

        // Franchise greats who just retired off the user's team get a farewell
        // screen (Player Arcs). Stored so it survives a reload; never allowed
        // to stop the offseason.
        let pendingFarewells: string[] = [];
        try {
          pendingFarewells = farewellsFor(
            state.players,
            { season: state.season, players: playersAfterRetirement, teams: finalTeams, champions: state.champions },
            retiredIds,
            state.userTeamId,
          );
        } catch { /* no farewell is better than no offseason */ }

        set({
          phase: 'resigning',
          resigningPlayers,
          holdoutDemands,
          teams: finalTeams,
          players: playersAfterRetirement,
          newsItems: [...state.newsItems, ...retirementNews, ...holdoutNews, ...approvalNews],
          seasonHistory: updatedSeasonHistory,
          pendingFarewells,
        });

        // Sync GM stats to leaderboard (post-playoffs, no draft data yet)
        const gmPayload = buildGmSyncPayload(get());
        if (gmPayload) syncGmStats(gmPayload);
      },

      // A fired GM takes over another team in the same league. Career record
      // and seasonHistory carry over untouched; the new team starts a fresh
      // owner relationship and the user goes straight into its re-signing.
      acceptGmJob: (teamId: string) => {
        let state = get();
        if (!state.firedState?.fired || teamId === state.userTeamId) return;
        if (!state.teams.some(t => t.id === teamId)) return;

        // Saves fired by the old early-return path never closed out the
        // season (history, retirements, cap growth). Do that now for the team
        // the user actually ran; keeping the fired season on firedState stops
        // advanceToResigning from logging a second gm_fired.
        if (!state.seasonHistory.some(s => s.season === state.season)) {
          set({ firedState: { ...state.firedState, fired: false } });
          get().advanceToResigning();
          state = get();
          if (!state.firedState?.fired) return;
        }

        const fromTeam = state.teams.find(t => t.id === state.userTeamId);
        const newTeam = state.teams.find(t => t.id === teamId)!;
        const { expiringPlayers, resigningPlayers, holdoutDemands, holdoutNews } =
          buildUserResigningSetup(state.players, state.players, newTeam, state.season);
        const expiringIds = new Set(expiringPlayers.map(p => p.id));

        // Closing out the season already grew the cap and recomputed every
        // payroll, leaving the expiring deals out of the old team's so the
        // user's re-sign view showed committed money. Move that view to the
        // new team and give the old team the full payroll CPU teams carry.
        const teams = state.teams.map(t => {
          if (t.id === state.userTeamId) {
            return {
              ...t,
              totalPayroll: Math.round(recalculateTeamPayroll(t, state.players) * 10) / 10,
              approval: undefined,
            };
          }
          if (t.id !== teamId) return t;
          return {
            ...t,
            totalPayroll: resigningPhasePayroll(t, state.players, expiringIds),
            approval: {
              ...defaultApproval(),
              objectives: generateSeasonObjectives(t, state.players, state.season + 1, playoffResultFor(state.playoffBracket, teamId)),
            },
          };
        });

        set({
          userTeamId: teamId,
          firedState: null,
          phase: 'resigning',
          resigningPlayers,
          holdoutDemands,
          teams,
          newsItems: [...state.newsItems, ...holdoutNews, makeNews({
            season: state.season, week: 99, type: 'system', teamId,
            headline: `${newTeam.city} ${newTeam.name} hire a new GM`,
            body: `Fresh off a firing in ${fromTeam?.city ?? 'another city'}, the new GM takes over the ${newTeam.name} for the ${state.season + 1} season.`,
            isUserTeam: true,
          })],
        });
        trackEvent('gm_hired', {
          from_team: fromTeam?.abbreviation ?? null,
          to_team: newTeam.abbreviation,
          seasons_completed: state.seasonHistory.length,
        });

        const gmPayload = buildGmSyncPayload(get());
        if (gmPayload) syncGmStats(gmPayload);
      },

      // PRD-03: User re-signs a player (negotiation handled in UI, this just executes)
      resignPlayer: (playerId: string, salary: number, years: number) => {
        const state = get();
        const entry = state.resigningPlayers.find(e => e.playerId === playerId);
        if (!entry) return false;

        const userTeam = state.teams.find(t => t.id === state.userTeamId);
        if (!userTeam) return false;

        const player = state.players.find(p => p.id === playerId);
        if (!player) return false;

        // bitter__pill 5/16: a stale re-sign entry for a traded-away player
        // was letting the offer write a new contract on someone who no longer
        // played for the user, AND debit the user's cap by the offer amount.
        // The executeTrade prune (above) is the primary fix, but guard here
        // belt-and-suspenders so any future mutation path that leaves a
        // stale entry can't leak the cap. Also drop the dangling queue entry.
        if (player.teamId !== state.userTeamId) {
          set({ resigningPlayers: state.resigningPlayers.filter(e => e.playerId !== playerId) });
          return false;
        }

        const newNewsItems = [...state.newsItems, makeNews({
          season: state.season,
          week: 0,
          type: 'signing',
          teamId: state.userTeamId,
          playerIds: [playerId],
          headline: `You re-signed ${player.firstName} ${player.lastName} to a $${salary}M/yr, ${years}-year extension.`,
          isUserTeam: true,
        })];

        const players = state.players.map(p =>
          p.id === playerId ? { ...p, contract: { salary, yearsLeft: years, guaranteed: generateGuaranteed(salary, years), totalYears: years, offseasonSigned: true } } : p,
        );
        const resigningPlayers = state.resigningPlayers.filter(e => e.playerId !== playerId);
        set({
          players,
          // His new deal now counts toward next season's committed payroll.
          teams: state.teams.map(t =>
            t.id === state.userTeamId
              ? { ...t, totalPayroll: resigningPhasePayroll(t, players, resigningPlayers.map(e => e.playerId)) }
              : t,
          ),
          resigningPlayers,
          newsItems: newNewsItems,
        });
        return true;
      },

      // PRD-03: User passes on re-signing (player will enter FA).
      // His deal ends with the season just played, so he leaves at no cap
      // cost: no dead money, no released-player record.
      passOnResigning: (playerId: string) => {
        const state = get();
        const player = state.players.find(p => p.id === playerId);

        // bitter__pill 5/16 guard: if the player is no longer on the user's
        // team (traded away while still on the queue), just prune the dangling
        // entry — don't double-subtract their salary from totalPayroll
        // (executeTrade already did that delta).
        if (player && player.teamId !== state.userTeamId) {
          set({
            resigningPlayers: state.resigningPlayers.filter(e => e.playerId !== playerId),
          });
          return;
        }

        const players = state.players.map(p =>
          p.id === playerId ? { ...p, teamId: null, onIR: false, contract: { ...p.contract, yearsLeft: 0 } } : p,
        );
        const resigningPlayers = state.resigningPlayers.filter(e => e.playerId !== playerId);
        const pendingIds = resigningPlayers.map(e => e.playerId);
        set({
          players,
          teams: state.teams.map(t => {
            if (t.id !== state.userTeamId) return t;
            const newRoster = t.roster.filter(id => id !== playerId);
            const newDepthChart = POSITIONS.reduce<Record<Position, string[]>>((acc, pos) => {
              acc[pos] = (t.depthChart[pos] ?? []).filter(id => id !== playerId);
              return acc;
            }, {} as Record<Position, string[]>);
            // bige08676 6/21 retest: an expiring practice-squad player (teamId
            // set, yearsLeft 1) enters the re-sign queue but lives in
            // practiceSquad, not roster — so the roster/depthChart prune above
            // misses them and "let walk" leaves an orphan id with teamId=null.
            const newPracticeSquad = (t.practiceSquad ?? []).filter(id => id !== playerId);
            // Same for an expiring player parked on IR.
            const newInjuredReserve = (t.injuredReserve ?? []).filter(id => id !== playerId);
            const updated = { ...t, roster: newRoster, depthChart: newDepthChart, practiceSquad: newPracticeSquad, injuredReserve: newInjuredReserve };
            // Recompute rather than subtract his salary: the re-sign window's
            // payroll already left him out, so subtracting again pushed cap
            // space up by his salary until Free Agency recalculated it and it
            // dropped back down.
            return { ...updated, totalPayroll: resigningPhasePayroll(updated, players, pendingIds) };
          }),
          freeAgents: [...state.freeAgents, playerId],
          resigningPlayers,
        });
      },

      passOnResigningBatch: (playerIds: string[]) => {
        const state = get();
        // bitter__pill 5/16 guard: split into "still on user team" (real
        // releases) and "no longer on user team" (stale queue entries to
        // prune only). Salary delta only applies to the still-on-team set
        // so a traded-away player doesn't double-subtract.
        const onUserTeam = new Set<string>();
        const offTeam = new Set<string>();
        for (const id of playerIds) {
          const p = state.players.find(pl => pl.id === id);
          if (p && p.teamId === state.userTeamId) onUserTeam.add(id);
          else offTeam.add(id);
        }
        const allIds = new Set(playerIds);
        const players = state.players.map(p =>
          onUserTeam.has(p.id) ? { ...p, teamId: null, onIR: false, contract: { ...p.contract, yearsLeft: 0 } } : p,
        );
        // Off-team entries get pruned from the queue too — they're stale.
        const resigningPlayers = state.resigningPlayers.filter(e => !allIds.has(e.playerId));
        const pendingIds = resigningPlayers.map(e => e.playerId);
        set({
          players,
          teams: state.teams.map(t => {
            if (t.id !== state.userTeamId) return t;
            const newRoster = t.roster.filter(id => !onUserTeam.has(id));
            const newDepthChart = POSITIONS.reduce<Record<Position, string[]>>((acc, pos) => {
              acc[pos] = (t.depthChart[pos] ?? []).filter(id => !onUserTeam.has(id));
              return acc;
            }, {} as Record<Position, string[]>);
            // bige08676 6/21 retest: prune walked practice-squad players too —
            // see the single-player passOnResigning above. Same for IR.
            const newPracticeSquad = (t.practiceSquad ?? []).filter(id => !onUserTeam.has(id));
            const newInjuredReserve = (t.injuredReserve ?? []).filter(id => !onUserTeam.has(id));
            const updated = { ...t, roster: newRoster, depthChart: newDepthChart, practiceSquad: newPracticeSquad, injuredReserve: newInjuredReserve };
            // Recompute, don't subtract: see passOnResigning above.
            return { ...updated, totalPayroll: resigningPhasePayroll(updated, players, pendingIds) };
          }),
          freeAgents: [...state.freeAgents, ...Array.from(onUserTeam)],
          resigningPlayers,
        });
        void offTeam; // intentionally unused; resigningPlayers filter covers prune
      },

      franchiseTagPlayer: (playerId: string) => {
        const state = get();
        const player = state.players.find(p => p.id === playerId);
        const userTeam = state.teams.find(t => t.id === state.userTeamId);
        if (!player || !userTeam) return false;
        if (userTeam.franchiseTagUsed) return false;
        if (!state.resigningPlayers.some(e => e.playerId === playerId)) return false;
        // bitter__pill 5/16 guard: refuse to tag a player who's already on
        // another team via trade; the executeTrade prune should have removed
        // them from the queue, but this defends against any future path
        // that leaves a stale entry and would otherwise tag-and-cap-charge
        // a player the user no longer owns.
        if (player.teamId !== state.userTeamId) {
          set({ resigningPlayers: state.resigningPlayers.filter(e => e.playerId !== playerId) });
          return false;
        }

        const tagSalary = computeFranchiseTagSalary(player.position, state.players, player);
        const players = state.players.map(p =>
          p.id === playerId
            ? { ...p, contract: { salary: tagSalary, yearsLeft: 1, guaranteed: tagSalary, totalYears: 1, offseasonSigned: true } }
            : p,
        );
        const resigningPlayers = state.resigningPlayers.filter(e => e.playerId !== playerId);

        // Allow tag even if slightly over cap (franchise tags are mandatory cap hits)
        set({
          players,
          // The full tag counts toward next season. (Adding tag − old salary
          // under-counted it by his old salary, which the re-sign window had
          // already left out.)
          teams: state.teams.map(t =>
            t.id === state.userTeamId
              ? { ...t, totalPayroll: resigningPhasePayroll(t, players, resigningPlayers.map(e => e.playerId)), franchiseTagUsed: true }
              : t,
          ),
          resigningPlayers,
          newsItems: [
            ...state.newsItems,
            {
              id: `news-tag-${playerId}-${state.season}`,
              season: state.season,
              week: state.week,
              type: 'signing' as const,
              headline: `${player.firstName} ${player.lastName} franchise tagged by ${userTeam.city} ${userTeam.name}`,
              body: `${player.position} ${player.firstName} ${player.lastName} has been given the franchise tag, locking him in for 1 year at $${tagSalary}M.`,
              teamId: userTeam.id,
              playerIds: [playerId],
              isUserTeam: true,
            },
          ],
        });
        return true;
      },

      // Resolve a contract holdout demand
      resolveHoldout: (playerId: string, resolution: 'extend' | 'deny') => {
        const state = get();
        const demand = state.holdoutDemands.find(h => h.playerId === playerId);
        if (!demand || demand.resolved) return;

        const player = state.players.find(p => p.id === playerId);
        if (!player) return;

        const updatedDemands = state.holdoutDemands.map(h =>
          h.playerId === playerId ? { ...h, resolved: true } : h,
        );

        if (resolution === 'deny') {
          // Player holds out — performance penalty until season ends
          const denyNews = makeNews({
            season: state.season,
            week: 0,
            type: 'system',
            teamId: state.userTeamId,
            playerIds: [playerId],
            headline: `${player.firstName} ${player.lastName} begins holdout`,
            body: `After being denied a new contract, the ${player.position} will hold out. Expect reduced performance until the situation is resolved.`,
            isUserTeam: true,
          });

          set({
            holdoutDemands: updatedDemands,
            players: state.players.map(p =>
              p.id === playerId ? { ...p, holdout: true, mood: Math.max(0, p.mood - 10) } : p,
            ),
            newsItems: [...state.newsItems, denyNews],
          });
        } else {
          // Extend — mark resolved, clear holdout flag. UI will open negotiation.
          set({
            holdoutDemands: updatedDemands,
            players: state.players.map(p =>
              p.id === playerId ? { ...p, holdout: false } : p,
            ),
          });
        }
      },

      advanceToDraft: () => {
        const state = get();
        // Draft now comes after free agency (Re-signing → Free Agency → Draft)
        let updatedPlayers = [...state.players];
        let updatedTeams = [...state.teams];

        // The draft happening now feeds the upcoming season. If the regular
        // season for state.season was already simulated (champions recorded),
        // this is the post-season draft → state.season + 1. Otherwise (first
        // run of pre-draft variant, before any regular season), the draft is
        // for state.season itself.
        const seasonAlreadyPlayed = state.champions.some(c => c.season === state.season);
        const targetDraftYear = seasonAlreadyPlayed ? state.season + 1 : state.season;

        // Clear draftYear on leftover prospects from already-completed draft
        // years so they no longer surface as "draftable." startNewSeason will
        // sweep them into the regular FA pool.
        const leftoverProspectIds = new Set(
          updatedPlayers
            .filter(
              p =>
                p.teamId === null &&
                p.experience === 0 &&
                p.draftYear !== null &&
                p.draftYear < targetDraftYear &&
                p.contract.yearsLeft === 0,
            )
            .map(p => p.id),
        );
        if (leftoverProspectIds.size > 0) {
          updatedPlayers = updatedPlayers.map(p =>
            leftoverProspectIds.has(p.id) ? { ...p, draftYear: null } : p,
          );
        }

        // Strip orphan picks from years prior to the target draft year
        // (e.g. leftover R2-R7 from imported NFL post-draft variant).
        updatedTeams = updatedTeams.map(t => {
          const filtered = t.draftPicks.filter(pk => pk.year >= targetDraftYear);
          return filtered.length === t.draftPicks.length ? t : { ...t, draftPicks: filtered };
        });

        // Find/generate draft class for the target year
        const allImportedProspects = updatedPlayers
          .filter(
            (p) =>
              p.teamId === null &&
              p.experience === 0 &&
              p.draftYear === targetDraftYear &&
              p.contract.yearsLeft === 0,
          )
          .sort((a, b) => b.ratings.overall - a.ratings.overall);
        const importedDraftClass = allImportedProspects;

        // Detect NFL 2026 roster for hardcoded first-round picks
        const isNfl = state.seasonHistory.length === 0 && isNfl2026Roster(updatedTeams, updatedPlayers);
        const nflMockDraft: { pickNum: number; teamAbbr: string; playerId: string; firstName: string; lastName: string; position: Position; college: string; blurb: string }[] = [];

        // Base draft class: imported or generated
        let baseDraftClass: Player[];
        const draftSettings = state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS;
        if (importedDraftClass.length > 0) {
          // Imported prospects (from FBGM) lack scouting/combine/college/draftProfile fields.
          // Enrich them so scouting, boom/bust, and display work correctly.
          const scoutLabels = ['High motor', 'Raw but explosive', 'Pro-ready', 'Injury history', 'Combine standout', 'Character concerns', 'Sleeper'];
          baseDraftClass = importedDraftClass.map(p => ({
            ...p,
            scoutingLabel: p.scoutingLabel ?? scoutLabels[Math.floor(Math.random() * scoutLabels.length)],
            scoutingSeed: p.scoutingSeed ?? Math.floor(Math.random() * 10000),
            college: p.college ?? '',
            combineStats: p.combineStats ?? generateCombineStats(p.position, p.ratings, Math.floor(Math.random() * 10000)),
            draftProfile: p.draftProfile ?? 'normal' as const,
          }));

          // Apply boom/bust profiles to imported prospects (same logic as generateDraftClass)
          const sortedByOvr = [...baseDraftClass].sort((a, b) => b.ratings.overall - a.ratings.overall);
          const mid = Math.floor(sortedByOvr.length / 2);
          const bustRate = draftSettings.chaosDraft ? 1.0 : 0.08;
          const boomRate = draftSettings.chaosDraft ? 1.0 : 0.06;
          for (let i = 0; i < sortedByOvr.length; i++) {
            const p = sortedByOvr[i];
            if (p.draftProfile !== 'normal') continue; // already assigned
            if (p.position === 'K' || p.position === 'P') continue;
            if (i < mid && Math.random() < bustRate) {
              p.draftProfile = 'bust';
              const potDrop = draftSettings.chaosDraft ? 10 + Math.floor(Math.random() * 8) : 5 + Math.floor(Math.random() * 6);
              p.potential = Math.max(30, Math.min(99, p.ratings.overall - potDrop));
            } else if (i >= mid && p.scoutingLabel !== 'Sleeper' && Math.random() < boomRate) {
              p.draftProfile = 'boom';
              const potBoost = draftSettings.chaosDraft ? 20 + Math.floor(Math.random() * 10) : 15 + Math.floor(Math.random() * 10);
              p.potential = Math.max(30, Math.min(95, p.ratings.overall + potBoost));
            }
          }
        } else {
          baseDraftClass = generateDraftClass(224, { chaosDraft: draftSettings.chaosDraft, strength: draftSettings.draftClassStrength }).map((player) => ({
            ...player,
            draftYear: targetDraftYear,
          }));
        }

        let rawDraftClass: Player[];
        // Skip first-round mock prospects whose real-life counterparts
        // already exist in the source roster — whether drafted onto a team
        // (post-draft variant) or parked in the rookie pool (pre-draft
        // variant). The hardcoded NFL_2026_FIRST_ROUND mock has stale team
        // assignments (e.g. Reese to ARI at 3, Love to TEN at 4) that don't
        // match actual 2026 R1 any more, and without this guard it either
        // fabricates doppelgangers (post-draft) or overwrites the imported
        // player with mock OVR/scouting data keyed to the wrong pick order
        // (pre-draft).
        const existingMockNames = new Set(
          updatedPlayers
            .filter(p => p.draftYear === targetDraftYear)
            .map(p => `${p.firstName.toLowerCase()}|${p.lastName.toLowerCase()}`),
        );
        if (isNfl) {
          // Create hardcoded first-round prospects — reuse existing imported players if same name exists
          const nflProspects: Player[] = [];
          for (const pick of NFL_2026_FIRST_ROUND) {
            if (existingMockNames.has(`${pick.firstName.toLowerCase()}|${pick.lastName.toLowerCase()}`)) continue;
            // Check if this player already exists in the base draft class (from FBGM import)
            const existing = baseDraftClass.find(
              bp => bp.firstName === pick.firstName && bp.lastName === pick.lastName
            );
            let p: Player;
            if (existing) {
              // Reuse the imported player, just update OVR/potential/rank
              p = { ...existing };
              const variance = Math.floor(Math.random() * 7) - 3;
              p.ratings = { ...p.ratings, overall: Math.max(55, Math.min(85, pick.ovrBase + variance)) };
              p.potential = pick.potential;
              p.projectedRank = pick.pick;
              p.scoutingLabel = pick.blurb;
              // Remove from baseDraftClass so it's not duplicated
              const idx = baseDraftClass.findIndex(bp => bp.id === existing.id);
              if (idx >= 0) baseDraftClass.splice(idx, 1);
            } else {
              // Create new player
              const variance = Math.floor(Math.random() * 7) - 3;
              const ovr = Math.max(55, Math.min(85, pick.ovrBase + variance));
              p = generatePlayer(pick.position, ovr, {
                age: 21 + (Math.random() < 0.3 ? 1 : 0),
                experience: 0,
              });
              p.firstName = pick.firstName;
              p.lastName = pick.lastName;
              p.position = pick.position;
              p.college = pick.college;
              p.ratings.overall = Math.max(55, Math.min(85, pick.ovrBase + (Math.floor(Math.random() * 7) - 3)));
              p.potential = pick.potential;
              p.contract = { salary: 0, yearsLeft: 0, guaranteed: 0, totalYears: 0 };
              p.draftYear = targetDraftYear;
            }
            p.projectedRank = pick.pick;
            p.scoutingLabel = pick.blurb;
            p.scoutingSeed = p.scoutingSeed ?? Math.floor(Math.random() * 10000);
            p.combineStats = p.combineStats ?? generateCombineStats(p.position, p.ratings, pick.pick);
            // Hardcoded NFL mock prospects (the `else` / newly-generated branch
            // above) don't inherit college stats from generateDraftClass, so
            // seed them here. Without this, top mock prospects like Bryce
            // Underwood show no college-stats block on the draft card.
            p.collegeStats = p.collegeStats ?? generateCollegeStats(p.position, p.ratings.overall, p.scoutingSeed);
            nflProspects.push(p);

            nflMockDraft.push({
              pickNum: pick.pick,
              teamAbbr: pick.teamAbbr,
              playerId: p.id,
              firstName: pick.firstName,
              lastName: pick.lastName,
              position: pick.position,
              college: pick.college,
              blurb: pick.blurb,
            });
          }

          // Replace top prospects in the base class with our hardcoded ones
          const baseSorted = baseDraftClass.sort((a, b) => b.ratings.overall - a.ratings.overall);
          const remaining = baseSorted.slice(nflProspects.length); // drop the top N
          rawDraftClass = [...nflProspects, ...remaining];
        } else {
          rawDraftClass = baseDraftClass;
        }

        // Ensure all prospects have projectedRank (imported prospects won't have it)
        const needsRanking = rawDraftClass.some(p => p.projectedRank == null);
        if (needsRanking) {
          const sorted = [...rawDraftClass].sort((a, b) => {
            const aOvr = (a.position === 'K' || a.position === 'P') ? a.ratings.overall - 40 : a.ratings.overall;
            const bOvr = (b.position === 'K' || b.position === 'P') ? b.ratings.overall - 40 : b.ratings.overall;
            return bOvr - aOvr;
          });
          for (let i = 0; i < sorted.length; i++) {
            if (sorted[i].projectedRank == null) sorted[i].projectedRank = i + 1;
          }
        }
        const draftClass = rawDraftClass;

        // --- NFL-correct draft order: group by playoff exit round ---
        // Helper: sort teams by record (worst first)
        const byRecordWorstFirst = (a: Team, b: Team) => {
          const aGames = a.record.wins + a.record.losses + a.record.ties;
          const bGames = b.record.wins + b.record.losses + b.record.ties;
          const aWinPct = aGames > 0 ? (a.record.wins + a.record.ties * 0.5) / aGames : 0;
          const bWinPct = bGames > 0 ? (b.record.wins + b.record.ties * 0.5) / bGames : 0;
          if (aWinPct !== bWinPct) return aWinPct - bWinPct;
          return a.record.pointsFor - b.record.pointsFor;
        };

        // Determine each team's playoff exit round from the bracket
        // 0 = missed playoffs, 1 = lost wild card, 2 = lost divisional,
        // 3 = lost conference championship, 4 = lost super bowl, 5 = won super bowl
        const playoffExitRound = new Map<string, number>();
        const bracket = state.playoffBracket ?? [];
        const playoffTeamIdsSet = new Set<string>();

        if (bracket.length > 0) {
          // Collect all teams that appeared in the playoff bracket
          for (const m of bracket) {
            if (m.homeTeamId) playoffTeamIdsSet.add(m.homeTeamId);
            if (m.awayTeamId) playoffTeamIdsSet.add(m.awayTeamId);
          }

          // Find Super Bowl (round 4) winner
          const superBowl = bracket.find(m => m.round === 4 && m.winnerId);
          const sbWinnerId = superBowl?.winnerId ?? null;
          const sbLoserId = superBowl
            ? (superBowl.homeTeamId === sbWinnerId ? superBowl.awayTeamId : superBowl.homeTeamId)
            : null;

          if (sbWinnerId) playoffExitRound.set(sbWinnerId, 5); // SB winner = last pick
          if (sbLoserId) playoffExitRound.set(sbLoserId, 4);   // SB loser = pick 31

          // Conference championship losers (round 3)
          for (const m of bracket.filter(m => m.round === 3 && m.winnerId)) {
            const loserId = m.homeTeamId === m.winnerId ? m.awayTeamId : m.homeTeamId;
            if (loserId && !playoffExitRound.has(loserId)) {
              playoffExitRound.set(loserId, 3);
            }
          }

          // Divisional round losers (round 2)
          for (const m of bracket.filter(m => m.round === 2 && m.winnerId)) {
            const loserId = m.homeTeamId === m.winnerId ? m.awayTeamId : m.homeTeamId;
            if (loserId && !playoffExitRound.has(loserId)) {
              playoffExitRound.set(loserId, 2);
            }
          }

          // Wild card losers (round 1)
          for (const m of bracket.filter(m => m.round === 1 && m.winnerId)) {
            const loserId = m.homeTeamId === m.winnerId ? m.awayTeamId : m.homeTeamId;
            if (loserId && !playoffExitRound.has(loserId)) {
              playoffExitRound.set(loserId, 1);
            }
          }

          // Any playoff team not yet assigned (e.g. bye-week teams who lost in divisional
          // should already be covered, but just in case)
          for (const tid of playoffTeamIdsSet) {
            if (!playoffExitRound.has(tid)) {
              playoffExitRound.set(tid, 1);
            }
          }
        }

        // Build sorted draft order: non-playoff by record, then each playoff exit group by record
        const nonPlayoffTeams = updatedTeams
          .filter(t => !playoffTeamIdsSet.has(t.id))
          .sort(byRecordWorstFirst);

        const wcLosers = updatedTeams
          .filter(t => playoffExitRound.get(t.id) === 1)
          .sort(byRecordWorstFirst);

        const divLosers = updatedTeams
          .filter(t => playoffExitRound.get(t.id) === 2)
          .sort(byRecordWorstFirst);

        const confLosers = updatedTeams
          .filter(t => playoffExitRound.get(t.id) === 3)
          .sort(byRecordWorstFirst);

        const sbLoser = updatedTeams
          .filter(t => playoffExitRound.get(t.id) === 4);

        const sbWinner = updatedTeams
          .filter(t => playoffExitRound.get(t.id) === 5);

        const sortedTeams = [
          ...nonPlayoffTeams,
          ...wcLosers,
          ...divLosers,
          ...confLosers,
          ...sbLoser,
          ...sbWinner,
        ] as Team[];

        // BS Mode: Anti-Tanking Draft Lottery for bottom 6 non-playoff teams
        const bsMode = state.leagueSettings?.bsMode ?? false;
        const lotteryNews: NewsItem[] = [];
        let lotteryResults: { teamId: string; abbr: string; originalRank: number; lotteryPick: number }[] = [];
        if (bsMode) {
          // If no playoffs happened yet (first season), treat all teams as non-playoff
          const playoffTeamIds = new Set(
            state.playoffSeeds ? [...(state.playoffSeeds.AC ?? []), ...(state.playoffSeeds.NC ?? [])] : []
          );
          const nonPlayoff = playoffTeamIds.size > 0
            ? sortedTeams.filter(t => !playoffTeamIds.has(t.id))
            : sortedTeams; // first season: all teams eligible
          const lotteryPool = nonPlayoff.slice(0, 6);
          if (lotteryPool.length >= 6) {
            const weights = [25, 20, 17, 15, 13, 10];
            const lotteryResult: typeof lotteryPool = [];
            const remaining = [...lotteryPool];
            const remWeights = [...weights];
            for (let pick = 0; pick < lotteryPool.length; pick++) {
              const total = remWeights.reduce((a, b) => a + b, 0);
              let roll = Math.random() * total;
              let winner = 0;
              for (let i = 0; i < remWeights.length; i++) {
                roll -= remWeights[i];
                if (roll <= 0) { winner = i; break; }
              }
              lotteryResult.push(remaining[winner]);
              remaining.splice(winner, 1);
              remWeights.splice(winner, 1);
            }
            const restNonPlayoff = nonPlayoff.slice(6);
            const playoffSorted = sortedTeams.filter(t => playoffTeamIds.has(t.id));
            // Reassign sortedTeams order (used for draft pick ordering)
            const newOrder = [...lotteryResult, ...restNonPlayoff, ...playoffSorted];
            // Rebuild the teamWinPctMap based on lottery order
            for (let i = 0; i < sortedTeams.length; i++) {
              (sortedTeams as typeof newOrder)[i] = newOrder[i];
            }
            // Store lottery results for UI display
            lotteryResults = lotteryResult.map((t, i) => ({
              teamId: t.id,
              abbr: t.abbreviation,
              originalRank: nonPlayoff.indexOf(t) + 1,
              lotteryPick: i + 1,
            }));
            lotteryNews.push(makeNews({
              season: state.season, week: 0, type: 'system',
              headline: `DRAFT LOTTERY: ${lotteryResult[0].city} ${lotteryResult[0].name} win the #1 overall pick!`,
              body: `Lottery order: ${lotteryResult.map((t, i) => `${i + 1}. ${t.abbreviation}`).join(', ')}`,
              isUserTeam: lotteryResult.some(t => t.id === state.userTeamId),
            }));
          }
        }

        // Build draft order from draftPicks (respects trades — ownerTeamId may differ from originalTeamId)
        // Collect all picks for this draft year from all teams
        const allDraftYearPicks = updatedTeams.flatMap(t =>
          t.draftPicks.filter(pk => pk.year === targetDraftYear && !pk.playerId),
        );
        // Sort by round, then within each round by original team's win pct (worst first)
        const teamWinPctMap = new Map(sortedTeams.map((t, i) => [t.id, i])); // lower index = worse record
        allDraftYearPicks.sort((a, b) => {
          if (a.round !== b.round) return a.round - b.round;
          return (teamWinPctMap.get(a.originalTeamId) ?? 16) - (teamWinPctMap.get(b.originalTeamId) ?? 16);
        });
        // Draft order = the OWNER of each pick drafts. draftPickOrder is the
        // canonical pick.id sequence — stays constant across trades, used to
        // re-derive draftOrder when ownership changes.
        let draftOrder = allDraftYearPicks.map(pk => pk.ownerTeamId);
        let draftPickOrder = allDraftYearPicks.map(pk => pk.id);

        // NFL 2026: override first-round order to match the real mock draft,
        // but respect any traded picks (ownerTeamId may differ from originalTeamId).
        //
        // League import generates exactly one round-1 pick per team per year (keyed
        // by originalTeamId). The NFL mock may list a team in multiple slots because
        // they acquired a pick via a real-life trade. For each extra slot, we
        // consume a "donor" pick from a team that's missing from the mock (their
        // real pick was traded away) — moving it to the acquiring team's
        // draftPicks so every slot in draftPickOrder has a unique pick.id.
        if (isNfl && nflMockDraft.length > 0) {
          const round1Picks = allDraftYearPicks.filter(pk => pk.round === 1);
          const pickByOriginalTeam = new Map<string, typeof round1Picks[number]>();
          for (const pk of round1Picks) {
            pickByOriginalTeam.set(pk.originalTeamId, pk);
          }

          // Teams that appear in the mock own at least one round-1 slot; teams that
          // don't appear are "donors" whose original pick was traded away.
          const mockTeamIds = new Set<string>();
          for (const mock of nflMockDraft) {
            const t = updatedTeams.find(t => t.abbreviation === mock.teamAbbr);
            if (t) mockTeamIds.add(t.id);
          }
          const donorPicks: typeof round1Picks = [];
          for (const [origId, pk] of pickByOriginalTeam) {
            if (!mockTeamIds.has(origId)) donorPicks.push(pk);
          }

          const consumedPickIds = new Set<string>();
          // Records pick reassignments: pickId → new owning team id (moves the
          // pick from the donor team's draftPicks to this team's draftPicks).
          const pickReassignments = new Map<string, string>();

          const round1OrderTeams: string[] = [];
          const round1OrderPicks: string[] = [];
          for (const mock of nflMockDraft) {
            const originalTeam = updatedTeams.find(t => t.abbreviation === mock.teamAbbr);
            if (!originalTeam) continue;
            const ownPick = pickByOriginalTeam.get(originalTeam.id);
            let pk: typeof round1Picks[number] | undefined;
            if (ownPick && !consumedPickIds.has(ownPick.id)) {
              pk = ownPick;
            } else {
              pk = donorPicks.shift();
              if (pk) pickReassignments.set(pk.id, originalTeam.id);
            }
            if (!pk) continue;
            consumedPickIds.add(pk.id);
            round1OrderTeams.push(pickReassignments.get(pk.id) ?? pk.ownerTeamId);
            round1OrderPicks.push(pk.id);
          }

          if (pickReassignments.size > 0) {
            // Move each reassigned pick out of its old team's draftPicks and into
            // the new owner's, with ownerTeamId updated.
            const movedPicks = new Map<string, DraftPick>();
            updatedTeams = updatedTeams.map(t => {
              const kept: DraftPick[] = [];
              for (const pk of t.draftPicks) {
                const newOwner = pickReassignments.get(pk.id);
                if (newOwner && newOwner !== t.id) {
                  movedPicks.set(pk.id, { ...pk, ownerTeamId: newOwner });
                } else {
                  kept.push(pk);
                }
              }
              return { ...t, draftPicks: kept };
            });
            updatedTeams = updatedTeams.map(t => {
              const incoming: DraftPick[] = [];
              for (const [pid, newOwner] of pickReassignments) {
                if (newOwner === t.id) {
                  const moved = movedPicks.get(pid);
                  if (moved) incoming.push(moved);
                }
              }
              return incoming.length > 0 ? { ...t, draftPicks: [...t.draftPicks, ...incoming] } : t;
            });
          }

          if (round1OrderTeams.length > 0) {
            draftOrder = [...round1OrderTeams, ...draftOrder.slice(round1OrderTeams.length)];
            draftPickOrder = [...round1OrderPicks, ...draftPickOrder.slice(round1OrderPicks.length)];
          }
        }

        // Ensure EVERY draft class player is in the players array
        // AND update any existing players whose ratings were modified by NFL mock draft
        const draftClassById = new Map(draftClass.map(p => [p.id, p]));
        const existingIds = new Set(updatedPlayers.map(p => p.id));
        const missingFromPlayers = draftClass.filter(p => !existingIds.has(p.id));
        const finalPlayers = [
          ...updatedPlayers.map(p => draftClassById.get(p.id) ?? p), // overlay modified draft prospects
          ...missingFromPlayers,
        ];

        // Generate dynamic mock draft for non-NFL years (or if NFL mock wasn't created)
        if (nflMockDraft.length === 0) {
          const teamsPerRound = updatedTeams.length;
          const r1Order = draftOrder.slice(0, teamsPerRound);
          const mockFreeAgents = new Set(draftClass.map(p => p.id));
          for (let pi = 0; pi < Math.min(r1Order.length, 32); pi++) {
            const pickTeamId = r1Order[pi];
            const pickTeam = updatedTeams.find(t => t.id === pickTeamId);
            if (!pickTeam) continue;
            // Use BPA to project the pick
            const mockState = {
              ...state,
              draftOrder: r1Order.slice(pi),
              freeAgents: [...mockFreeAgents],
              players: finalPlayers,
              teams: updatedTeams,
              nflMockDraft: undefined, // don't use hardcoded mock for projection
            } as LeagueState;
            const projectedId = autoDraftPlayerId(mockState, pickTeamId);
            if (!projectedId) continue;
            const prospect = finalPlayers.find(p => p.id === projectedId);
            if (!prospect) continue;
            mockFreeAgents.delete(projectedId);

            const blurbs: Record<string, string[]> = {
              QB: ['Strong-armed passer with excellent pocket presence.', 'Dual-threat playmaker who can beat you with his arm and legs.', 'Accurate passer with high football IQ and quick release.'],
              RB: ['Dynamic runner with breakaway speed and vision.', 'Physical back who excels between the tackles.', 'Versatile three-down back with soft hands.'],
              WR: ['Route-running technician with reliable hands.', 'Big-play threat with elite speed and separation.', 'Physical receiver who wins contested catches.'],
              TE: ['Matchup nightmare with size and athleticism.', 'Complete tight end who blocks and receives at a high level.', 'Red zone weapon with reliable hands.'],
              OL: ['Powerful lineman with excellent technique.', 'Versatile blocker who can play multiple positions.', 'Anchor in pass protection with strong run blocking.'],
              DL: ['Disruptive force with a quick first step.', 'Interior presence who collapses the pocket.', 'Relentless pass rusher with a deep move arsenal.'],
              LB: ['Sideline-to-sideline defender with range.', 'Hard-hitting linebacker with blitz ability.', 'Instinctive player who reads and reacts quickly.'],
              CB: ['Lockdown corner with fluid hips and ball skills.', 'Physical press corner who disrupts at the line.', 'Rangy defender with elite recovery speed.'],
              S: ['Ball-hawk safety with range and football IQ.', 'Hard-hitting safety who excels in run support.', 'Versatile defender who can play deep or in the box.'],
              K: ['Accurate kicker with strong leg.'], P: ['Booming punter with excellent hangtime.'],
            };
            const posBlurbs = blurbs[prospect.position] ?? ['Solid prospect with upside.'];
            nflMockDraft.push({
              pickNum: pi + 1,
              teamAbbr: pickTeam.abbreviation,
              playerId: projectedId,
              firstName: prospect.firstName,
              lastName: prospect.lastName,
              position: prospect.position,
              college: prospect.college ?? '',
              blurb: posBlurbs[pi % posBlurbs.length],
            });
          }
        }

        // PRD-07: Compute scouting data for draft prospects. scoutingLevel
        // is deprecated post-binary-tier refactor; pass the legacy field
        // when present, default to 2 (Elite — premium-equivalent) otherwise.
        const scoutingData = computeScoutingData(draftClass, state.scoutingLevel ?? 2);

        // Verify all draft class and mock draft players are in finalPlayers
        if (nflMockDraft.length > 0) {
          const fpIds = new Set(finalPlayers.map(p => p.id));
          for (const mock of nflMockDraft) {
            if (!fpIds.has(mock.playerId)) {
              console.error(`[advanceToDraft] Mock draft player ${mock.firstName} ${mock.lastName} (${mock.playerId}) NOT in finalPlayers! Adding now.`);
              const fix = generatePlayer(mock.position as Position, 70, { age: 21, experience: 0 });
              fix.id = mock.playerId;
              fix.firstName = mock.firstName;
              fix.lastName = mock.lastName;
              fix.position = mock.position as Position;
              fix.college = mock.college;
              fix.contract = { salary: 0, yearsLeft: 0, guaranteed: 0, totalYears: 0 };
              finalPlayers.push(fix);
            }
          }
        }

        // Recalculate all team payrolls from scratch to prevent drift
        const recalcTeams = updatedTeams.map(t => ({
          ...t,
          totalPayroll: recalculateTeamPayroll(t, finalPlayers),
        }));

        set({
          phase: 'draft',
          players: finalPlayers,
          teams: recalcTeams,
          freeAgents: draftClass.map(p => p.id),
          draftOrder,
          draftPickOrder,
          currentDraftYear: targetDraftYear,
          draftResults: [],
          resigningPlayers: [],
          // holdoutDemands deliberately kept: an unanswered demand becomes a
          // regular-season holdout (sitOuts.ts). The next re-signing phase replaces them.
          draftScoutingData: scoutingData,
          nflMockDraft: nflMockDraft.length > 0 ? nflMockDraft : undefined,
          // Per-tier allocation: free=10, premium=30, founder/admin=unlimited.
          // Pulled from the subscriptionState module since the engine is
          // decoupled from the React provider.
          scoutingState: (() => {
            const alloc = getCurrentSubscriptionAllocations();
            return {
              scoutPoints: alloc.scoutPoints,
              maxScoutPoints: alloc.scoutPoints,
              filmReviews: {},
              inPersonEvals: {},
              inPersonEvalCount: 0,
              fullEvals: {},
              fullEvalCount: 0,
            };
          })(),
        });

        // Draft class preview news
        const draftClassByPos: Record<string, number> = {};
        for (const p of draftClass) {
          draftClassByPos[p.position] = (draftClassByPos[p.position] ?? 0) + 1;
        }
        const deepestPos = Object.entries(draftClassByPos).sort((a, b) => b[1] - a[1])[0];
        const thinnestPos = Object.entries(draftClassByPos).sort((a, b) => a[1] - b[1])[0];
        const eliteCount = draftClass.filter(p => p.ratings.overall >= 75).length;
        const topQBs = draftClass.filter(p => p.position === 'QB' && p.ratings.overall >= 65).length;

        const previewHeadline = eliteCount >= 8
          ? `Loaded draft class features ${eliteCount} first-round caliber prospects`
          : eliteCount >= 4
          ? `Solid draft class headlined by ${deepestPos?.[0] ?? 'varied'} depth`
          : `Thin draft class — teams may look to trade down`;

        const previewBody = [
          `Deepest position: ${deepestPos?.[0] ?? '?'} (${deepestPos?.[1] ?? 0} prospects).`,
          `Thinnest position: ${thinnestPos?.[0] ?? '?'} (${thinnestPos?.[1] ?? 0} prospects).`,
          topQBs >= 3 ? `QB-needy teams rejoice — ${topQBs} quarterbacks project as Day 1 starters.` :
          topQBs >= 1 ? `Only ${topQBs} QB${topQBs > 1 ? 's' : ''} project as a first-round talent.` :
          'No elite QBs in this class — expect a run on signal callers in the middle rounds.',
          `${eliteCount} prospects grade out as first-round caliber talent.`,
        ].join(' ');

        const draftPreviewNews = makeNews({
          season: state.season, week: 0, type: 'system',
          headline: previewHeadline,
          body: previewBody,
          isUserTeam: false,
        });

        // Add lottery news, draft preview, and results
        {
          const s = get();
          const extraNews: NewsItem[] = [draftPreviewNews, ...lotteryNews];
          set({
            newsItems: [...s.newsItems, ...extraNews],
            ...(lotteryResults.length > 0 ? { draftLotteryResults: lotteryResults } : {}),
          });
        }

        // Generate offseason trade rumors + AI proposals entering the draft
        const draftState = get();
        const draftRumors = generateTradeRumors(draftState);
        const draftProposals = generateAITradeProposals(draftState);
        if (draftRumors.length > 0 || draftProposals.length > 0) {
          const rumorNews: NewsItem[] = draftRumors.map(r => makeNews({
            season: draftState.season, week: 0, type: 'rumor',
            headline: r.headline, body: r.detail,
            teamId: r.teamId, isUserTeam: r.teamId === draftState.userTeamId,
          }));
          set({
            tradeRumors: [...(draftState.tradeRumors ?? []), ...draftRumors],
            tradeProposals: [...draftState.tradeProposals, ...draftProposals],
            newsItems: [...draftState.newsItems, ...rumorNews],
          });
        }
      },

      draftPlayer: (playerId: string) => {
        const state = get();
        if (state.phase !== 'draft') return;
        let player = state.players.find(p => p.id === playerId);
        if (!player) {
          // Last resort: create the player from mock draft data if available
          const mock = state.nflMockDraft?.find(m => m.playerId === playerId);
          if (mock) {
            const created = generatePlayer(mock.position as Position, 75, { age: 21, experience: 0 });
            created.id = playerId;
            created.firstName = mock.firstName;
            created.lastName = mock.lastName;
            created.position = mock.position as Position;
            created.college = mock.college;
            created.contract = { salary: 0, yearsLeft: 0, guaranteed: 0, totalYears: 0 };
            player = created;
            // Inject into state in the same set() call below
          } else {
            return;
          }
        }

        const currentPickTeamId = state.draftOrder[0];
        if (!currentPickTeamId) return;
        const totalPicks = state.draftPickOrder?.length || state.teams.length * 7;
        // Clamp to >=1: historical-era saves can carry a draftOrder longer than draftPickOrder (stale totalPicks), which made this go <=0 and surface a phantom "pick #0". (football-draft-pick-zero)
        const overallPick = Math.max(1, totalPicks - state.draftOrder.length + 1);
        const pickInRound = ((overallPick - 1) % state.teams.length) + 1;
        const round = Math.ceil(overallPick / state.teams.length);

        // Rookie salary scale based on draft position (league-style exponential decay)
        // Pick 1: ~$10M, Pick 32: ~$2.8M, Pick 64: ~$1.3M, Pick 128+: ~$0.8M
        // Scale with cap growth so rookie deals keep pace with an inflating cap (floor $0.8M kept).
        const rookieCapFactor = capInflationFactor(state.teams.find(t => t.id === currentPickTeamId)?.salaryCap ?? DEFAULT_LEAGUE_SETTINGS.salaryCap);
        const finalSalary = Math.max(0.8, Math.round((0.7 + 9.3 * Math.exp(-0.04 * (overallPick - 1))) * rookieCapFactor * 10) / 10);

        const pickingTeam = state.teams.find(t => t.id === currentPickTeamId);
        if (pickingTeam && currentPickTeamId === state.userTeamId) {
          if (pickingTeam.totalPayroll + finalSalary > pickingTeam.salaryCap) {
            console.warn('Cap space exceeded when drafting player');
          }
        }

        let newNewsItems = state.newsItems;
        if (overallPick <= 10 || currentPickTeamId === state.userTeamId) {
          const pickingTeamObj = state.teams.find(t => t.id === currentPickTeamId);
          newNewsItems = [...newNewsItems, makeNews({
            season: state.season,
            week: 0,
            type: 'signing',
            teamId: currentPickTeamId,
            playerIds: [playerId],
            headline: `${pickingTeamObj?.abbreviation ?? '???'} selects ${player.firstName} ${player.lastName} (${player.position}) with pick #${overallPick} in Round ${round}.`,
            isUserTeam: currentPickTeamId === state.userTeamId,
          })];
        }

        // PRD-13: Update depth chart for drafting team + mark the DraftPick as used.
        // The slot on the clock names the exact pick (draftPickOrder is pick ids
        // in slot order). Guessing by "first unused pick in this round" stamped
        // the wrong pick when a team held two in a round and left the other
        // unstamped for good, so a pick could be traded again after it was used.
        const draftYear = state.currentDraftYear ?? state.season;
        const pickOnClockId = resolvePickOnClock(state.teams, {
          draftPickOrder: state.draftPickOrder,
          slotIndex: (state.draftPickOrder?.length ?? 0) - state.draftOrder.length,
          draftYear,
          teamId: currentPickTeamId,
          round,
        });
        const updatedTeams = state.teams.map(t => {
          const updatedPicks = pickOnClockId
            ? t.draftPicks.map(pk => (pk.id === pickOnClockId ? { ...pk, playerId, pick: overallPick } : pk))
            : t.draftPicks;
          if (t.id !== currentPickTeamId) return { ...t, draftPicks: updatedPicks };
          const chart = insertIntoDepthChart(t.depthChart, player.position, playerId, state.players);
          return { ...t, roster: [...t.roster, playerId], totalPayroll: t.totalPayroll + finalSalary, depthChart: chart, draftPicks: updatedPicks };
        });

        const newFreeAgents = state.freeAgents.filter(id => id !== playerId);
        // The draft ends when the class runs out, even with picks left (a
        // league with more picks than prospects): leave nobody on the clock.
        const newDraftOrder = hasDraftableProspect(newFreeAgents, state.players) ? state.draftOrder.slice(1) : [];

        // Build updated players array — include created player if it wasn't in the original array
        const playerInArray = state.players.some(p => p.id === playerId);
        const draftedPlayer = {
          ...player,
          teamId: currentPickTeamId,
          draftYear: state.currentDraftYear ?? state.season,
          draftPick: overallPick,
          acquiredVia: 'draft' as const, acquiredSeason: state.currentDraftYear ?? state.season,
          contract: { salary: finalSalary, yearsLeft: 4, guaranteed: generateGuaranteed(finalSalary, 4), totalYears: 4, offseasonSigned: true },
          jerseyNumber: pickJerseyFor(player.position, currentPickTeamId, state.players, state.teams),
        };
        const updatedPlayers2 = playerInArray
          ? state.players.map(p => p.id === playerId ? draftedPlayer : p)
          : [...state.players, draftedPlayer];

        set({
          players: updatedPlayers2,
          teams: updatedTeams,
          freeAgents: newFreeAgents,
          draftOrder: newDraftOrder,
          draftResults: [
            ...state.draftResults,
            { overallPick, round, pickInRound, teamId: currentPickTeamId, playerId },
          ],
          newsItems: newNewsItems,
        });

        // If this was the last pick of the draft, sync GM stats with draft data
        if (newDraftOrder.length === 0) {
          const gmDraftPayload = buildGmSyncPayload(get());
          if (gmDraftPayload) syncGmStats(gmDraftPayload);
        }

        // Draft complete — no auto-advance; user clicks "Start New Season"
      },

      setQueuedDraftClass: (queue) => {
        set({ queuedDraftClass: queue ?? undefined });
      },

      simDraftPick: () => {
        const state = get();
        if (state.phase !== 'draft') return;
        const currentPickTeamId = state.draftOrder[0];
        if (!currentPickTeamId) return;
        // No prospect left: the draft is over (not one empty slot per click
        // for the rest of the order, and not a released veteran "drafted"
        // out of the same pool).
        if (!hasDraftableProspect(state.freeAgents, state.players)) {
          set({ draftOrder: [] });
          return;
        }
        const playerId = autoDraftPlayerId(state, currentPickTeamId);
        if (playerId) {
          get().draftPlayer(playerId);
        } else {
          set({ draftOrder: state.draftOrder.slice(1) });
        }
      },

      simToUserDraftPick: () => {
        const state = get();
        if (state.phase !== 'draft') return;
        // If it's already the user's pick, do nothing — they need to pick first
        if (state.draftOrder[0] === state.userTeamId) return;

        // Compute all picks in a single pass, then call set() ONCE
        let draftOrder = [...state.draftOrder];
        let freeAgentIds = [...state.freeAgents];
        let players = [...state.players];
        let teams = [...state.teams];
        let draftResults = [...state.draftResults];
        let newsItems = [...state.newsItems];
        const totalPicks = state.draftPickOrder?.length || state.teams.length * 7;
        const draftYear = state.currentDraftYear ?? state.season;

        for (let guard = 0; guard < 5000 && draftOrder.length > 0 && hasDraftableProspect(freeAgentIds, players); guard++) {
          const pickTeam = draftOrder[0];
          if (pickTeam === state.userTeamId) break; // Stop at user's pick

          const fakeState = { ...state, draftOrder, freeAgents: freeAgentIds, players, teams } as LeagueState;
          const pid = autoDraftPlayerId(fakeState, pickTeam);
          if (!pid) {
            draftOrder = draftOrder.slice(1);
            continue;
          }

          let player = players.find(p => p.id === pid);
          if (!player) {
            // Player ID returned by autoDraftPlayerId but not in players array
            // Create from nflMockDraft data if available, otherwise generate a
            // fresh prospect at this draft slot (never leave a ghost result).
            const mock = state.nflMockDraft?.find(m => m.playerId === pid);
            if (mock) {
              const created = generatePlayer(mock.position as Position, 70, { age: 21, experience: 0 });
              created.id = pid;
              created.firstName = mock.firstName;
              created.lastName = mock.lastName;
              created.position = mock.position as Position;
              created.college = mock.college;
              created.contract = { salary: 0, yearsLeft: 0, guaranteed: 0, totalYears: 0 };
              players = [...players, created];
              player = created;
            } else {
              // No mock fallback — generate a generic prospect with this id
              const fresh = generatePlayer('OL', 65, { age: 21, experience: 0 });
              fresh.id = pid;
              fresh.contract = { salary: 0, yearsLeft: 0, guaranteed: 0, totalYears: 0 };
              players = [...players, fresh];
              player = fresh;
            }
          }

          // Clamp to >=1: guard the same phantom "pick #0" on this draft path for historical-era saves. (football-draft-pick-zero)
          const overallPick = Math.max(1, totalPicks - draftOrder.length + 1);
          const pickInRound = ((overallPick - 1) % state.teams.length) + 1;
          const round = Math.ceil(overallPick / state.teams.length);
          // Rookie salary scale based on draft position (league-style exponential decay)
          // Pick 1: ~$10M, Pick 32: ~$2.8M, Pick 64: ~$1.3M, Pick 128+: ~$0.8M
          // Scale with cap growth so rookie deals keep pace with an inflating cap (floor $0.8M kept).
          const rookieCapFactor = capInflationFactor(teams.find(t => t.id === pickTeam)?.salaryCap ?? DEFAULT_LEAGUE_SETTINGS.salaryCap);
          const rookieSalary = Math.max(0.8, Math.round((0.7 + 9.3 * Math.exp(-0.04 * (overallPick - 1))) * rookieCapFactor * 10) / 10);

          players = players.map(p =>
            p.id === pid
              ? { ...p, teamId: pickTeam, draftYear: draftYear, draftPick: overallPick, acquiredVia: 'draft' as const, acquiredSeason: draftYear, contract: { salary: rookieSalary, yearsLeft: 4, guaranteed: generateGuaranteed(rookieSalary, 4), totalYears: 4, offseasonSigned: true } }
              : p,
          );
          const pickOnClockId = resolvePickOnClock(teams, {
            draftPickOrder: state.draftPickOrder,
            slotIndex: (state.draftPickOrder?.length ?? 0) - draftOrder.length,
            draftYear,
            teamId: pickTeam,
            round,
          });
          teams = teams.map(t => {
            const updPicks = pickOnClockId
              ? t.draftPicks.map(pk => (pk.id === pickOnClockId ? { ...pk, playerId: pid, pick: overallPick } : pk))
              : t.draftPicks;
            if (t.id !== pickTeam) return { ...t, draftPicks: updPicks };
            const chart = insertIntoDepthChart(t.depthChart, player.position, pid, players);
            return { ...t, roster: [...t.roster, pid], totalPayroll: t.totalPayroll + rookieSalary, depthChart: chart, draftPicks: updPicks };
          });
          freeAgentIds = freeAgentIds.filter(id => id !== pid);
          draftOrder = draftOrder.slice(1);
          draftResults = [...draftResults, { overallPick, round, pickInRound, teamId: pickTeam, playerId: pid }];

          if (overallPick <= 10 || pickTeam === state.userTeamId) {
            const pickTeamObj = teams.find(t => t.id === pickTeam);
            newsItems = [...newsItems, makeNews({
              season: state.season, week: 0, type: 'signing', teamId: pickTeam, playerIds: [pid],
              headline: `${pickTeamObj?.abbreviation ?? '???'} selects ${player.firstName} ${player.lastName} (${player.position}) with pick #${overallPick} in Round ${round}.`,
              isUserTeam: pickTeam === state.userTeamId,
            })];
          }
        }

        // Class exhausted with picks left over: the draft is over. Leaving the
        // rest of the order in place kept the top bar on its draft buttons,
        // with no way to "Start New Season" (player report 2026-11-16).
        if (!hasDraftableProspect(freeAgentIds, players)) draftOrder = [];

        set({ players, teams, freeAgents: freeAgentIds, draftOrder, draftResults, newsItems });
      },

      simToEndDraft: (options?: { skipAdvance?: boolean }) => {
        const state = get();
        if (state.phase !== 'draft') return;

        // Compute ALL remaining picks in a single pass, then call set() ONCE
        let draftOrder = [...state.draftOrder];
        let freeAgentIds = [...state.freeAgents];
        let players = [...state.players];
        let teams = [...state.teams];
        let draftResults = [...state.draftResults];
        let newsItems = [...state.newsItems];
        const totalPicks = state.draftPickOrder?.length || state.teams.length * 7;
        const draftYear = state.currentDraftYear ?? state.season;

        for (let guard = 0; guard < 5000 && draftOrder.length > 0 && hasDraftableProspect(freeAgentIds, players); guard++) {
          const pickTeam = draftOrder[0];
          const fakeState = { ...state, draftOrder, freeAgents: freeAgentIds, players, teams } as LeagueState;
          const pid = autoDraftPlayerId(fakeState, pickTeam);
          if (!pid) {
            // Skip this pick — advance draft order and continue
            draftOrder = draftOrder.slice(1);
            continue;
          }

          let player = players.find(p => p.id === pid);
          if (!player) {
            // Player ID returned by autoDraftPlayerId but not in players array
            // Create from nflMockDraft data if available, otherwise generate a
            // fresh prospect at this draft slot (never leave a ghost result).
            const mock = state.nflMockDraft?.find(m => m.playerId === pid);
            if (mock) {
              const created = generatePlayer(mock.position as Position, 70, { age: 21, experience: 0 });
              created.id = pid;
              created.firstName = mock.firstName;
              created.lastName = mock.lastName;
              created.position = mock.position as Position;
              created.college = mock.college;
              created.contract = { salary: 0, yearsLeft: 0, guaranteed: 0, totalYears: 0 };
              players = [...players, created];
              player = created;
            } else {
              // No mock fallback — generate a generic prospect with this id
              const fresh = generatePlayer('OL', 65, { age: 21, experience: 0 });
              fresh.id = pid;
              fresh.contract = { salary: 0, yearsLeft: 0, guaranteed: 0, totalYears: 0 };
              players = [...players, fresh];
              player = fresh;
            }
          }

          // Clamp to >=1: guard the same phantom "pick #0" on this draft path for historical-era saves. (football-draft-pick-zero)
          const overallPick = Math.max(1, totalPicks - draftOrder.length + 1);
          const pickInRound = ((overallPick - 1) % state.teams.length) + 1;
          const round = Math.ceil(overallPick / state.teams.length);
          // Rookie salary scale based on draft position (league-style exponential decay)
          // Pick 1: ~$10M, Pick 32: ~$2.8M, Pick 64: ~$1.3M, Pick 128+: ~$0.8M
          // Scale with cap growth so rookie deals keep pace with an inflating cap (floor $0.8M kept).
          const rookieCapFactor = capInflationFactor(teams.find(t => t.id === pickTeam)?.salaryCap ?? DEFAULT_LEAGUE_SETTINGS.salaryCap);
          const rookieSalary = Math.max(0.8, Math.round((0.7 + 9.3 * Math.exp(-0.04 * (overallPick - 1))) * rookieCapFactor * 10) / 10);

          players = players.map(p =>
            p.id === pid
              ? { ...p, teamId: pickTeam, draftYear: draftYear, draftPick: overallPick, acquiredVia: 'draft' as const, acquiredSeason: draftYear, contract: { salary: rookieSalary, yearsLeft: 4, guaranteed: generateGuaranteed(rookieSalary, 4), totalYears: 4, offseasonSigned: true } }
              : p,
          );
          const pickOnClockId = resolvePickOnClock(teams, {
            draftPickOrder: state.draftPickOrder,
            slotIndex: (state.draftPickOrder?.length ?? 0) - draftOrder.length,
            draftYear,
            teamId: pickTeam,
            round,
          });
          teams = teams.map(t => {
            const updPicks = pickOnClockId
              ? t.draftPicks.map(pk => (pk.id === pickOnClockId ? { ...pk, playerId: pid, pick: overallPick } : pk))
              : t.draftPicks;
            if (t.id !== pickTeam) return { ...t, draftPicks: updPicks };
            const chart = insertIntoDepthChart(t.depthChart, player.position, pid, players);
            return { ...t, roster: [...t.roster, pid], totalPayroll: t.totalPayroll + rookieSalary, depthChart: chart, draftPicks: updPicks };
          });
          freeAgentIds = freeAgentIds.filter(id => id !== pid);
          draftOrder = draftOrder.slice(1);
          draftResults = [...draftResults, { overallPick, round, pickInRound, teamId: pickTeam, playerId: pid }];

          if (overallPick <= 10 || pickTeam === state.userTeamId) {
            const pickTeamObj = teams.find(t => t.id === pickTeam);
            newsItems = [...newsItems, makeNews({
              season: state.season, week: 0, type: 'signing', teamId: pickTeam, playerIds: [pid],
              headline: `${pickTeamObj?.abbreviation ?? '???'} selects ${player.firstName} ${player.lastName} (${player.position}) with pick #${overallPick} in Round ${round}.`,
              isUserTeam: pickTeam === state.userTeamId,
            })];
          }
        }

        // Class exhausted with picks left over: the draft is over. Leaving the
        // rest of the order in place kept the top bar on its draft buttons,
        // with no way to "Start New Season" (player report 2026-11-16).
        if (!hasDraftableProspect(freeAgentIds, players)) draftOrder = [];

        set({ players, teams, freeAgents: freeAgentIds, draftOrder, draftResults, newsItems });

        // Sync GM stats with draft data — fire as soon as the draft completes
        const gmEndDraftPayload = buildGmSyncPayload(get());
        if (gmEndDraftPayload) syncGmStats(gmEndDraftPayload);

        // Draft complete — no auto-advance; user clicks "Start New Season"
      },

      /**
       * Recover from orphan draftResults — entries whose playerId doesn't resolve
       * to a real player. This shouldn't happen, but if state corruption sneaks in
       * (e.g., from a buggy older version), the affected pick slots end up showing
       * as "—" in the table and the user can never use them.
       *
       * Strategy: drop orphan results, also clear the matching team.draftPick.playerId,
       * and prepend the orphan slots back onto draftOrder so they get re-picked.
       * Idempotent — safe to call multiple times; no-op if no orphans.
       */
      recoverOrphanDraftPicks: () => {
        const state = get();
        if (state.phase !== 'draft') return;
        const playerIds = new Set(state.players.map(p => p.id));
        const orphans = state.draftResults.filter(r => !playerIds.has(r.playerId));
        if (orphans.length === 0) return;

        const orphanKey = (r: { teamId: string; round: number }) => `${r.teamId}|${r.round}`;
        const orphanKeys = new Set(orphans.map(orphanKey));
        const orphanResultIds = new Set(orphans.map(o => `${o.overallPick}`));

        // Drop orphans from draftResults
        const cleanResults = state.draftResults.filter(r => !orphanResultIds.has(`${r.overallPick}`));

        // Restore the pick slots to the front of draftOrder, sorted by overallPick
        const slotsToRestore = orphans
          .slice()
          .sort((a, b) => a.overallPick - b.overallPick)
          .map(r => r.teamId);
        const restoredDraftOrder = [...slotsToRestore, ...state.draftOrder];

        // Clear the matching team.draftPicks playerId so they're available again.
        // Match by (ownerTeamId, round) — only the first match per orphan key.
        const consumedKeys = new Set<string>();
        const restoredTeams = state.teams.map(t => ({
          ...t,
          draftPicks: t.draftPicks.map(pk => {
            const key = `${pk.ownerTeamId}|${pk.round}`;
            if (
              orphanKeys.has(key) &&
              !consumedKeys.has(`${pk.id}`) &&
              pk.playerId &&
              !playerIds.has(pk.playerId)
            ) {
              consumedKeys.add(`${pk.id}`);
              return { ...pk, playerId: undefined, pick: undefined };
            }
            return pk;
          }),
        }));

        // Note: do NOT touch draftPickOrder — the same pick.ids still correspond
        // to the same slots; we're just clearing their playerId fields.
        console.warn(
          `[recoverOrphanDraftPicks] Restored ${orphans.length} orphan pick(s):`,
          orphans.map(o => `#${o.overallPick} ${o.teamId}`).join(', '),
        );
        set({
          draftResults: cleanResults,
          draftOrder: restoredDraftOrder,
          teams: restoredTeams,
        });
      },

      advanceToFreeAgency: () => {
        const state = get();

        // When coming from resigning phase, handle unsigned players and AI re-signings first
        let prePlayers = [...state.players];
        let preTeams = [...state.teams];

        if (state.phase === 'resigning') {
          // Handle remaining unsigned user players — remove from team
          const unhandledUserExpiring = new Set(state.resigningPlayers.map(e => e.playerId));
          const unhandledSalary = prePlayers
            .filter(p => unhandledUserExpiring.has(p.id))
            .reduce((sum, p) => sum + p.contract.salary, 0);
          prePlayers = prePlayers.map(p =>
            unhandledUserExpiring.has(p.id) ? { ...p, teamId: null, contract: { ...p.contract, yearsLeft: 0 } } : p,
          );
          preTeams = preTeams.map(t => {
            if (t.id !== state.userTeamId) return t;
            const newRoster = t.roster.filter(id => !unhandledUserExpiring.has(id));
            const newDepthChart = POSITIONS.reduce<Record<Position, string[]>>((acc, pos) => {
              acc[pos] = (t.depthChart[pos] ?? []).filter(id => !unhandledUserExpiring.has(id));
              return acc;
            }, {} as Record<Position, string[]>);
            return { ...t, roster: newRoster, depthChart: newDepthChart, totalPayroll: Math.max(0, t.totalPayroll - unhandledSalary) };
          });

          // AI teams use franchise tag on their best expiring player (OVR >= 70)
          const aiTeamsForTag = preTeams.filter(t => (state.isSpectator || t.id !== state.userTeamId) && !t.franchiseTagUsed);
          for (const aiTeam of aiTeamsForTag) {
            const expiring = prePlayers
              .filter(p => p.teamId === aiTeam.id && p.contract.yearsLeft === 1 && !p.retired)
              .sort((a, b) => b.ratings.overall - a.ratings.overall);
            const bestPlayer = expiring[0];
            if (bestPlayer && bestPlayer.ratings.overall >= 70) {
              const tagSalary = computeFranchiseTagSalary(bestPlayer.position, prePlayers, bestPlayer);
              const oldSalary = bestPlayer.contract.salary;
              const aiTeamData = preTeams.find(t => t.id === aiTeam.id);
              const canAffordTag = aiTeamData ? (aiTeamData.totalPayroll + tagSalary - oldSalary) <= aiTeamData.salaryCap : false;
              if (canAffordTag) {
                prePlayers = prePlayers.map(p =>
                  p.id === bestPlayer.id ? { ...p, contract: { salary: tagSalary, yearsLeft: 1, guaranteed: tagSalary, totalYears: 1, offseasonSigned: true } } : p,
                );
                preTeams = preTeams.map(t =>
                  t.id === aiTeam.id ? { ...t, totalPayroll: Math.max(0, t.totalPayroll + (tagSalary - oldSalary)), franchiseTagUsed: true } : t,
                );
              }
            }
          }

          // AI teams auto-resign their own expiring players.
          // Re-sign probability scales with player quality — elite players almost never walk.
          const aiTeams = preTeams.filter(t => state.isSpectator || t.id !== state.userTeamId);
          for (const aiTeam of aiTeams) {
            const expiringFromAI = prePlayers.filter(
              p => p.teamId === aiTeam.id && p.contract.yearsLeft === 1 && !p.retired,
            ).sort((a, b) => b.ratings.overall - a.ratings.overall);
            let aiTeamPayroll = aiTeam.totalPayroll;
            // Track position counts to enforce roster limits during re-signing
            const aiPosCount: Record<string, number> = {};
            for (const p of prePlayers.filter(pp => pp.teamId === aiTeam.id && !pp.retired && pp.contract.yearsLeft > 1)) {
              aiPosCount[p.position] = (aiPosCount[p.position] || 0) + 1;
            }
            for (const player of expiringFromAI) {
              // Skip if already at position max
              const currentCount = aiPosCount[player.position] || 0;
              if (currentCount >= ROSTER_LIMITS[player.position].max) {
                prePlayers = prePlayers.map(p =>
                  p.id === player.id ? { ...p, contract: { ...p.contract, yearsLeft: 0 } } : p,
                );
                continue;
              }
              const ci = capInflationFactor(aiTeam.salaryCap);
              const marketSalary = estimateSalary(player.ratings.overall, player.position, player.age, player.potential, ci);
              const capSpace = aiTeam.salaryCap - aiTeamPayroll;
              // Base re-sign probability scales with player quality — elite players almost never walk.
              let resignProb = player.ratings.overall >= 85 ? 0.98
                : player.ratings.overall >= 75 ? 0.90
                : player.ratings.overall >= 65 ? 0.75
                : 0.55;
              // Need- and cap-aware retention: a team that can comfortably afford a
              // starter-caliber expiring player should keep him rather than dump him into FA.
              // Good starters only reach free agency when the team is genuinely capped out
              // or already has a surplus at the position (>= roster min).
              const posMin = ROSTER_LIMITS[player.position]?.min ?? 1;
              const isPositionOfNeed = currentCount < posMin;
              const isStarterCaliber = player.ratings.overall >= 65;
              const comfortablyAffordable = capSpace >= marketSalary;
              if (comfortablyAffordable && isStarterCaliber) {
                resignProb = isPositionOfNeed ? 0.99 : Math.max(resignProb, 0.95);
              }
              // Teams will stretch to keep elite players (up to 15% over cap, like a restructure)
              const canAfford = capSpace >= marketSalary || (player.ratings.overall >= 80 && capSpace >= marketSalary * -0.15);
              if (canAfford && Math.random() < resignProb) {
                const salary = Math.max(marketSalary, capSpace > 0 ? marketSalary : capSpace + marketSalary); // reduce if over cap
                const newYears = player.age >= 33 ? 1 + Math.floor(Math.random() * 2) : 2 + Math.floor(Math.random() * 3);
                const salaryDiff = salary - player.contract.salary;
                prePlayers = prePlayers.map(p =>
                  p.id === player.id ? { ...p, contract: { salary, yearsLeft: newYears, guaranteed: generateGuaranteed(salary, newYears), totalYears: newYears, offseasonSigned: true } } : p,
                );
                aiTeamPayroll += salaryDiff;
                aiPosCount[player.position] = (aiPosCount[player.position] || 0) + 1;
                preTeams = preTeams.map(t =>
                  t.id === aiTeam.id ? { ...t, totalPayroll: Math.max(0, aiTeamPayroll) } : t,
                );
              } else {
                prePlayers = prePlayers.map(p =>
                  p.id === player.id ? { ...p, contract: { ...p.contract, yearsLeft: 0 } } : p,
                );
              }
            }
          }

          // Persist the pre-processed state before FA setup
          set({ players: prePlayers, teams: preTeams });
        }

        // Now set up free agency using current state (which includes resigning cleanup if applicable)
        const faState = get();
        const expiredPlayers = faState.players.filter(
          p => p.teamId && p.contract.yearsLeft <= 0,
        );

        const releaseNews: NewsItem[] = expiredPlayers
          .filter(p => p.ratings.overall >= 75)
          .map(p => {
            const t = faState.teams.find(t => t.id === p.teamId);
            return makeNews({
              season: faState.season,
              week: 0,
              type: 'release',
              teamId: p.teamId!,
              playerIds: [p.id],
              headline: `${p.firstName} ${p.lastName} (${p.position}, ${t?.abbreviation ?? '?'}) enters free agency.`,
              isUserTeam: p.teamId === faState.userTeamId,
            });
          });

        // Include any existing free agents (from prior phases)
        const existingFAIds = (faState.freeAgents ?? []).filter(id => {
          const p = faState.players.find(pl => pl.id === id);
          return p && !p.teamId;
        });

        // Generate supplemental free agents to ensure a healthy market
        // Target: at least 150 FAs available (real pro FA class is 200-400+)
        const baseFACount = expiredPlayers.length + existingFAIds.length;
        const supplementalCount = Math.max(0, 150 - baseFACount);
        const supplementalPlayers: Player[] = [];
        if (supplementalCount > 0) {
          // Mix of camp bodies (38-55 OVR), depth (55-65), and a few mid-tier
          // (65-72). Skewed toward depth so the user can always find cheap
          // signings, not just expensive mid-tier vets.
          for (let i = 0; i < supplementalCount; i++) {
            const pos = POSITIONS[Math.floor(Math.random() * POSITIONS.length)];
            const tierRoll = Math.random();
            const talentMean =
              tierRoll < 0.55 ? 38 + Math.random() * 17 : // 55% camp bodies (38-55)
              tierRoll < 0.90 ? 55 + Math.random() * 10 : // 35% depth (55-65)
              65 + Math.random() * 7;                     // 10% mid-tier (65-72)
            const p = generatePlayer(pos, talentMean, {
              age: 24 + Math.floor(Math.random() * 8),
              experience: 1 + Math.floor(Math.random() * 6),
              teamId: null,
            });
            supplementalPlayers.push(p);
          }
        }

        // Build free agent ID set for faPriority assignment
        const faIdSet = new Set([...expiredPlayers.map(p => p.id), ...existingFAIds, ...supplementalPlayers.map(p => p.id)]);

        const allPlayers = [
          ...faState.players.map(p => {
            const base = p.contract.yearsLeft <= 0 ? { ...p, teamId: null } : p;
            // Assign faPriority for all free agents that don't already have one
            if (faIdSet.has(base.id) && !base.faPriority) {
              return { ...base, faPriority: assignFAPriority(base) };
            }
            return base;
          }),
          ...supplementalPlayers.map(p => p.faPriority ? p : { ...p, faPriority: assignFAPriority(p) }),
        ];

        const faTeams = faState.teams.map(t => {
          const newRoster = t.roster.filter(pid => !expiredPlayers.find(ep => ep.id === pid));
          // Remove expired players from depth chart
          const newDepthChart = POSITIONS.reduce<Record<Position, string[]>>((acc, pos) => {
            acc[pos] = (t.depthChart[pos] ?? []).filter(
              pid => !expiredPlayers.find(ep => ep.id === pid),
            );
            return acc;
          }, {} as Record<Position, string[]>);
          const updatedTeam = { ...t, roster: newRoster, depthChart: newDepthChart };
          // Recalculate payroll from scratch to prevent drift
          return { ...updatedTeam, totalPayroll: recalculateTeamPayroll(updatedTeam, allPlayers) };
        });

        set({
          phase: 'freeAgency',
          players: allPlayers,
          teams: faTeams,
          // Use the deduped Set built above (line 5283) for the persisted
          // freeAgents list. Spreading the raw arrays here let a player ID
          // appear multiple times when sources overlapped — testers saw
          // Dumas-Johnson ×5, Swinson ×2, Pryor ×2, Bangura ×2 in season-2
          // FA pool. Set.values guarantees each ID appears exactly once.
          freeAgents: Array.from(faIdSet),
          faDay: 1,
          newsItems: [...faState.newsItems, ...releaseNews],
          pursuitState: (() => {
            const alloc = getCurrentSubscriptionAllocations();
            return {
              pursuitPoints: alloc.intelReports,
              maxPursuitPoints: alloc.intelReports,
              intelReports: {},
            };
          })(),
        });

        // Compute initial refusals
        const newState = get();
        const userTeamData = newState.teams.find(t => t.id === newState.userTeamId);
        if (userTeamData) {
          set({ faRefusals: computeFARefusals(newState.freeAgents, newState.players, userTeamData, 1) });
        }

        // Generate offseason trade rumors + AI proposals entering free agency
        const rumorState = get();
        const faRumors = generateTradeRumors(rumorState);
        const faProposals = generateAITradeProposals(rumorState);
        if (faRumors.length > 0 || faProposals.length > 0) {
          const rumorNews: NewsItem[] = faRumors.map(r => makeNews({
            season: rumorState.season, week: 0, type: 'rumor',
            headline: r.headline, body: r.detail,
            teamId: r.teamId, isUserTeam: r.teamId === rumorState.userTeamId,
          }));
          set({
            tradeRumors: [...(rumorState.tradeRumors ?? []), ...faRumors],
            tradeProposals: [...rumorState.tradeProposals, ...faProposals],
            newsItems: [...rumorState.newsItems, ...rumorNews],
          });
        }

        // Re-sync GM stats now that the draft is complete (includes draft score)
        const gmFaPayload = buildGmSyncPayload(get());
        if (gmFaPayload) syncGmStats(gmFaPayload);
      },

      advanceFADay: () => {
        const state = get();
        if (state.phase !== 'freeAgency' || state.faDay >= 30) return;

        const nextDay = state.faDay + 1;
        const decay = faPriceDecay(nextDay);

        // --- AI signings for this day ---
        let currentPlayers = state.players;
        let currentTeams = state.teams;
        let currentFreeAgents = [...state.freeAgents];
        const allNews: NewsItem[] = [];

        // Signing pace: Early(1-5): 18-28, Mid-Early(6-10): 12-18, Mid(11-20): 8-12, Late(21-30): 4-8
        const signingsThisDay =
          nextDay <= 5 ? 18 + Math.floor(Math.random() * 11) :
          nextDay <= 10 ? 12 + Math.floor(Math.random() * 7) :
          nextDay <= 20 ? 8 + Math.floor(Math.random() * 5) :
          4 + Math.floor(Math.random() * 5);

        // Score AI teams by need — check roster needs AND upgrade opportunities
        const teamNeedScores: { teamId: string; score: number; needPositions: Position[]; wantPositions: Position[] }[] = [];
        const rosterLimitEnabled = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).rosterLimitEnabled !== false;
        const rosterCap = rosterLimitEnabled ? 53 : 56;
        for (const t of currentTeams) {
          if (t.id === state.userTeamId) continue;
          const rosterPlayers = currentPlayers.filter(p => p.teamId === t.id && !p.retired);
          if (rosterPlayers.length >= rosterCap) continue;
          const capSpace = t.salaryCap - t.totalPayroll;
          if (capSpace < LEAGUE_MINIMUM_SALARY) continue; // Can't afford anyone
          const needPositions: Position[] = [];
          const wantPositions: Position[] = [];
          for (const pos of POSITIONS) {
            const posPlayers = rosterPlayers.filter(p => p.position === pos);
            const count = posPlayers.length;
            const starterOvr = posPlayers.sort((a, b) => b.ratings.overall - a.ratings.overall)[0]?.ratings.overall ?? 0;
            if (count < ROSTER_LIMITS[pos].min) needPositions.push(pos);
            else if (count < ROSTER_LIMITS[pos].max && starterOvr < 78) wantPositions.push(pos);
            // Upgrade-seeking: positions with many starters (OL=5, WR=3, DL=4) check weakest starter
            else if (count >= ROSTER_LIMITS[pos].min && ROSTER_LIMITS[pos].min >= 3) {
              const weakestStarter = posPlayers.sort((a, b) => a.ratings.overall - b.ratings.overall)[0];
              if (weakestStarter && weakestStarter.ratings.overall < 65) wantPositions.push(pos);
            }
          }
          // Even teams without specific position needs still participate (BPA signings)
          const score = needPositions.length * 10 + wantPositions.length * 3 + (capSpace > 20 ? 5 : 0) + Math.random() * 5;
          // All teams with cap space participate — BPA, depth, upgrades
          if (needPositions.length > 0 || wantPositions.length > 0 || rosterPlayers.length < 53 || Math.random() < 0.7) {
            teamNeedScores.push({ teamId: t.id, score, needPositions, wantPositions });
          }
        }
        teamNeedScores.sort((a, b) => b.score - a.score);
        const teamsActing = teamNeedScores.slice(0, signingsThisDay);

        for (const { teamId: aiTeamId, needPositions, wantPositions } of teamsActing) {
          if (currentFreeAgents.length === 0) break;
          const teamData = currentTeams.find(t => t.id === aiTeamId);
          if (!teamData) continue;
          const capSpace = teamData.salaryCap - teamData.totalPayroll;

          // Compute position counts for this team to enforce roster limits
          const aiRoster = currentPlayers.filter(p => p.teamId === aiTeamId && !p.retired);
          const aiPosCounts: Record<string, number> = {};
          for (const p of aiRoster) aiPosCounts[p.position] = (aiPosCounts[p.position] || 0) + 1;

          // AI teams can stretch ~15% over cap for elite FAs (simulating restructures/backloading)
          const effectiveCap = capSpace + teamData.salaryCap * 0.15;
          const availableFAs = currentFreeAgents
            .map(id => currentPlayers.find(p => p.id === id))
            .filter((p): p is Player => !!p && !p.retired)
            .filter(p => {
              // Skip positions already at or above max
              const posCount = aiPosCounts[p.position] || 0;
              if (posCount >= ROSTER_LIMITS[p.position].max) return false;
              const sal = estimateSalary(p.ratings.overall, p.position, p.age, p.potential) * decay;
              return sal <= effectiveCap || (capSpace >= LEAGUE_MINIMUM_SALARY && sal <= LEAGUE_MINIMUM_SALARY * 2);
            })
            .sort((a, b) => {
              const aBonus = needPositions.includes(a.position) ? 200 : wantPositions.includes(a.position) ? 80 : 0;
              const bBonus = needPositions.includes(b.position) ? 200 : wantPositions.includes(b.position) ? 80 : 0;
              return (bBonus + b.ratings.overall) - (aBonus + a.ratings.overall);
            });

          const target = availableFAs[0];
          if (!target) continue;

          const marketSalary = estimateSalary(target.ratings.overall, target.position, target.age, target.potential) * decay;
          // AI willing to slightly exceed current cap space for elite players (restructure assumption)
          const maxAffordable = Math.max(capSpace, capSpace + teamData.salaryCap * 0.10);
          const aiSalary = Math.round(Math.max(LEAGUE_MINIMUM_SALARY, Math.min(marketSalary, maxAffordable)) * 10) / 10;
          const aiYears = target.age >= 32 ? 1 : target.age >= 28 ? 2 : 3;

          currentPlayers = currentPlayers.map(p =>
            p.id === target.id
              ? { ...p, teamId: aiTeamId, contract: { salary: aiSalary, yearsLeft: aiYears, guaranteed: generateGuaranteed(aiSalary, aiYears), totalYears: aiYears, offseasonSigned: true }, jerseyNumber: pickJerseyFor(p.position, aiTeamId, currentPlayers, currentTeams, p.jerseyNumber) }
              : p,
          );
          currentFreeAgents = currentFreeAgents.filter(id => id !== target.id);
          currentTeams = currentTeams.map(t => {
            if (t.id !== aiTeamId) return t;
            const chart = insertIntoDepthChart(t.depthChart, target.position, target.id, currentPlayers);
            return { ...t, roster: [...t.roster, target.id], totalPayroll: t.totalPayroll + aiSalary, depthChart: chart };
          });

          allNews.push(makeNews({
            season: state.season, week: state.week, type: 'signing',
            teamId: aiTeamId, playerIds: [target.id],
            headline: `${teamData.city} ${teamData.name} signed ${target.firstName} ${target.lastName} (${target.position}, ${target.ratings.overall} OVR) to a $${aiSalary}M/yr, ${aiYears}-year deal.`,
            isUserTeam: false,
          }));
        }

        // Recalculate all team payrolls from scratch to prevent drift from incremental tracking
        currentTeams = currentTeams.map(t => ({
          ...t,
          totalPayroll: recalculateTeamPayroll(t, currentPlayers),
        }));

        // Recompute refusals for the new day
        const userTeamData = currentTeams.find(t => t.id === state.userTeamId);
        const newRefusals = userTeamData ? computeFARefusals(currentFreeAgents, currentPlayers, userTeamData, nextDay) : [];

        set({
          faDay: nextDay,
          players: currentPlayers,
          teams: currentTeams,
          freeAgents: currentFreeAgents,
          faRefusals: newRefusals,
          newsItems: [...state.newsItems, ...allNews],
        });
      },

      advanceFAWeek: () => {
        // Advance up to 7 days in a SINGLE state update (one set() call) to avoid
        // persist middleware overhead (serialization + IndexedDB write per call)
        const initialState = get();
        if (initialState.phase !== 'freeAgency' || initialState.faDay >= 30) return;

        let currentDay = initialState.faDay;
        let currentPlayers = initialState.players;
        let currentTeams = initialState.teams;
        let currentFreeAgents = [...initialState.freeAgents];
        const allNews: NewsItem[] = [];

        for (let i = 0; i < 7; i++) {
          if (currentDay >= 30) break;

          const nextDay = currentDay + 1;
          const decay = faPriceDecay(nextDay);

          const signingsThisDay =
            nextDay <= 5 ? 18 + Math.floor(Math.random() * 11) :
            nextDay <= 10 ? 12 + Math.floor(Math.random() * 7) :
            nextDay <= 20 ? 8 + Math.floor(Math.random() * 5) :
            4 + Math.floor(Math.random() * 5);

          const teamNeedScores: { teamId: string; score: number; needPositions: Position[]; wantPositions: Position[] }[] = [];
          const rosterLimitEnabled2 = (initialState.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).rosterLimitEnabled !== false;
          const rosterCap2 = rosterLimitEnabled2 ? 53 : 56;
          for (const t of currentTeams) {
            if (t.id === initialState.userTeamId) continue;
            const rosterPlayers = currentPlayers.filter(p => p.teamId === t.id && !p.retired);
            if (rosterPlayers.length >= rosterCap2) continue;
            const capSpace = t.salaryCap - t.totalPayroll;
            if (capSpace < LEAGUE_MINIMUM_SALARY) continue;
            const needPositions: Position[] = [];
            const wantPositions: Position[] = [];
            for (const pos of POSITIONS) {
              const posPlayers = rosterPlayers.filter(p => p.position === pos);
              const count = posPlayers.length;
              const starterOvr = posPlayers.sort((a, b) => b.ratings.overall - a.ratings.overall)[0]?.ratings.overall ?? 0;
              if (count < ROSTER_LIMITS[pos].min) needPositions.push(pos);
              else if (count < ROSTER_LIMITS[pos].max && starterOvr < 78) wantPositions.push(pos);
              else if (count >= ROSTER_LIMITS[pos].min && ROSTER_LIMITS[pos].min >= 3) {
                const weakestStarter = posPlayers.sort((a, b) => a.ratings.overall - b.ratings.overall)[0];
                if (weakestStarter && weakestStarter.ratings.overall < 65) wantPositions.push(pos);
              }
            }
            const score = needPositions.length * 10 + wantPositions.length * 3 + (capSpace > 20 ? 5 : 0) + Math.random() * 5;
            if (needPositions.length > 0 || wantPositions.length > 0 || rosterPlayers.length < 53 || Math.random() < 0.7) {
              teamNeedScores.push({ teamId: t.id, score, needPositions, wantPositions });
            }
          }
          teamNeedScores.sort((a, b) => b.score - a.score);
          const teamsActing = teamNeedScores.slice(0, signingsThisDay);

          for (const { teamId: aiTeamId, needPositions, wantPositions } of teamsActing) {
            if (currentFreeAgents.length === 0) break;
            const teamData = currentTeams.find(t => t.id === aiTeamId);
            if (!teamData) continue;
            const capSpace = teamData.salaryCap - teamData.totalPayroll;

            const effectiveCap = capSpace + teamData.salaryCap * 0.15;
            const availableFAs = currentFreeAgents
              .map(id => currentPlayers.find(p => p.id === id))
              .filter((p): p is Player => !!p && !p.retired)
              .filter(p => {
                const sal = estimateSalary(p.ratings.overall, p.position, p.age, p.potential) * decay;
                return sal <= effectiveCap || (capSpace >= LEAGUE_MINIMUM_SALARY && sal <= LEAGUE_MINIMUM_SALARY * 2);
              })
              .sort((a, b) => {
                const aBonus = needPositions.includes(a.position) ? 200 : wantPositions.includes(a.position) ? 80 : 0;
                const bBonus = needPositions.includes(b.position) ? 200 : wantPositions.includes(b.position) ? 80 : 0;
                return (bBonus + b.ratings.overall) - (aBonus + a.ratings.overall);
              });

            const target = availableFAs[0];
            if (!target) continue;

            const marketSalary = estimateSalary(target.ratings.overall, target.position, target.age, target.potential) * decay;
            const maxAffordable = Math.max(capSpace, capSpace + teamData.salaryCap * 0.10);
            const aiSalary = Math.round(Math.max(LEAGUE_MINIMUM_SALARY, Math.min(marketSalary, maxAffordable)) * 10) / 10;
            const aiYears = target.age >= 32 ? 1 : target.age >= 28 ? 2 : 3;

            currentPlayers = currentPlayers.map(p =>
              p.id === target.id
                ? { ...p, teamId: aiTeamId, contract: { salary: aiSalary, yearsLeft: aiYears, guaranteed: generateGuaranteed(aiSalary, aiYears), totalYears: aiYears, offseasonSigned: true } }
                : p,
            );
            currentFreeAgents = currentFreeAgents.filter(id => id !== target.id);
            currentTeams = currentTeams.map(t => {
              if (t.id !== aiTeamId) return t;
              const chart = insertIntoDepthChart(t.depthChart, target.position, target.id, currentPlayers);
              return { ...t, roster: [...t.roster, target.id], totalPayroll: t.totalPayroll + aiSalary, depthChart: chart };
            });

            allNews.push(makeNews({
              season: initialState.season, week: initialState.week, type: 'signing',
              teamId: aiTeamId, playerIds: [target.id],
              headline: `${teamData.city} ${teamData.name} signed ${target.firstName} ${target.lastName} (${target.position}, ${target.ratings.overall} OVR) to a $${aiSalary}M/yr, ${aiYears}-year deal.`,
              isUserTeam: false,
            }));
          }

          currentDay = nextDay;
        }

        // Recalculate all team payrolls from scratch to prevent drift
        currentTeams = currentTeams.map(t => ({
          ...t,
          totalPayroll: recalculateTeamPayroll(t, currentPlayers),
        }));

        const userTeamData = currentTeams.find(t => t.id === initialState.userTeamId);
        const newRefusals = userTeamData ? computeFARefusals(currentFreeAgents, currentPlayers, userTeamData, currentDay) : [];

        set({
          faDay: currentDay,
          players: currentPlayers,
          teams: currentTeams,
          freeAgents: currentFreeAgents,
          faRefusals: newRefusals,
          newsItems: [...initialState.newsItems, ...allNews],
        });
      },

      signFreeAgent: (playerId: string, salary: number, years: number) => {
        const state = get();
        const userTeam = state.teams.find(t => t.id === state.userTeamId);
        const isMinimumSalary = salary <= LEAGUE_MINIMUM_SALARY;
        const capSpace = userTeam ? Math.round((userTeam.salaryCap - userTeam.totalPayroll) * 10) / 10 : 0;
        // Allow minimum salary signings even when over cap
        if (!isMinimumSalary && userTeam && userTeam.totalPayroll + salary > userTeam.salaryCap) {
          return `Offer $${Math.round(salary * 10) / 10}M/yr exceeds your $${capSpace}M cap space. Drop salary or cut a player.`;
        }
        // Contract-floor guard: cap AAV by OVR so a 30 OVR scrub can't be
        // signed to $500M. (BmoreOriole report.) 2x multiplier so users have
        // plenty of "overpay headroom" — a 30 OVR scrub maxes at ~$4M, which
        // is still absurd but kills the $500M exploit.
        const prospect = state.players.find(p => p.id === playerId);
        if (prospect && userTeam) {
          const ci = capInflationFactor(userTeam.salaryCap);
          const maxForOvr = maxReasonableAAV(prospect.ratings.overall, prospect.position, ci, prospect.subPosition);
          if (salary > maxForOvr * 2) {
            const posLabel = prospect.subPosition && prospect.subPosition !== prospect.position
              ? `${prospect.subPosition}`
              : prospect.position;
            return `Offer $${Math.round(salary * 10) / 10}M/yr is too high for a ${prospect.ratings.overall} OVR ${posLabel}. Max: ~$${Math.round(maxForOvr * 2 * 10) / 10}M/yr.`;
          }
        }
        // No hard 53-man cap during free agency / draft. Previously this
        // path rejected the signing AND the negotiation UI moved the player
        // to the user's "walked away" set, so a FA who said YES disappeared
        // from the pool entirely. NFL teams routinely carry 80+ players
        // through the offseason and trim down for the regular season — we
        // mirror that. The Week-1 sim guard below blocks regular-season
        // play until the user is back at 53.

        const player = state.players.find(p => p.id === playerId);

        // --- Step 1: Apply user signing to local variables ---
        const isOffseason = state.phase === 'freeAgency' || state.phase === 'resigning' || state.phase === 'draft';
        let currentPlayers = state.players.map(p =>
          p.id === playerId
            ? { ...p, teamId: state.userTeamId, acquiredVia: 'free-agency' as const, acquiredSeason: state.season, contract: { salary, yearsLeft: years, guaranteed: generateGuaranteed(salary, years), totalYears: years, ...(isOffseason ? { offseasonSigned: true } : {}) }, jerseyNumber: pickJerseyFor(p.position, state.userTeamId, state.players, state.teams, p.jerseyNumber) }
            : p,
        );
        let currentTeams = state.teams.map(t => {
          if (t.id !== state.userTeamId) return t;
          const chart = player ? insertIntoDepthChart(t.depthChart, player.position, playerId, currentPlayers) : t.depthChart;
          return { ...t, roster: [...t.roster, playerId], totalPayroll: t.totalPayroll + salary, depthChart: chart };
        });
        let currentFreeAgents = state.freeAgents.filter(id => id !== playerId);
        const allNews: NewsItem[] = [];

        if (player) {
          allNews.push(makeNews({
            season: state.season, week: state.week, type: 'signing',
            teamId: state.userTeamId, playerIds: [playerId],
            headline: `You signed ${player.firstName} ${player.lastName} (${player.position}) to a $${salary}M/yr deal.`,
            isUserTeam: true,
          }));
        }

        // --- Step 2: AI signings ---
        // During freeAgency phase, AI signings happen via advanceFADay (called below).
        // During regular season, do inline AI signings as before.
        if (state.phase !== 'freeAgency') {
          const aiTeamIds = currentTeams.filter(t => t.id !== state.userTeamId).map(t => t.id);
          const teamNeedScores: { teamId: string; score: number; needPositions: Position[]; wantPositions: Position[] }[] = [];
          for (const aiTeamId of aiTeamIds) {
            const teamData = currentTeams.find(t => t.id === aiTeamId);
            if (!teamData) continue;
            const rosterPlayers = currentPlayers.filter(p => p.teamId === aiTeamId && !p.retired);
            if (rosterPlayers.length >= 53) continue;
            const needPositions: Position[] = [];
            const wantPositions: Position[] = [];
            for (const pos of POSITIONS) {
              const count = rosterPlayers.filter(p => p.position === pos).length;
              const starterOvr = rosterPlayers.filter(p => p.position === pos).sort((a, b) => b.ratings.overall - a.ratings.overall)[0]?.ratings.overall ?? 0;
              if (count < ROSTER_LIMITS[pos].min) needPositions.push(pos);
              else if (count < ROSTER_LIMITS[pos].max && starterOvr < 70) wantPositions.push(pos);
            }
            const score = needPositions.length * 10 + wantPositions.length * 3 + Math.random() * 5;
            teamNeedScores.push({ teamId: aiTeamId, score, needPositions, wantPositions });
          }
          teamNeedScores.sort((a, b) => b.score - a.score);
          const teamsActingThisRound = teamNeedScores.slice(0, 5 + Math.floor(Math.random() * 4));
          for (const { teamId: aiTeamId, needPositions, wantPositions } of teamsActingThisRound) {
            if (currentFreeAgents.length === 0) break;
            const teamData = currentTeams.find(t => t.id === aiTeamId);
            if (!teamData) continue;
            const capSpace = teamData.salaryCap - teamData.totalPayroll;
            // Compute position counts for this team to enforce roster limits
            const aiRosterRS = currentPlayers.filter(p => p.teamId === aiTeamId && !p.retired);
            const aiPosCountsRS: Record<string, number> = {};
            for (const p of aiRosterRS) aiPosCountsRS[p.position] = (aiPosCountsRS[p.position] || 0) + 1;
            const availableFAs = currentFreeAgents
              .map(id => currentPlayers.find(p => p.id === id))
              .filter((p): p is Player => !!p && !p.retired)
              .filter(p => {
                // Skip positions already at or above max
                const posCount = aiPosCountsRS[p.position] || 0;
                if (posCount >= ROSTER_LIMITS[p.position].max) return false;
                const sal = estimateSalary(p.ratings.overall, p.position, p.age, p.potential);
                return sal <= capSpace || (capSpace >= LEAGUE_MINIMUM_SALARY && sal <= LEAGUE_MINIMUM_SALARY * 2);
              })
              .sort((a, b) => {
                const aBonus = needPositions.includes(a.position) ? 200 : wantPositions.includes(a.position) ? 80 : 0;
                const bBonus = needPositions.includes(b.position) ? 200 : wantPositions.includes(b.position) ? 80 : 0;
                return (bBonus + b.ratings.overall) - (aBonus + a.ratings.overall);
              });
            const target = availableFAs[0];
            if (!target) continue;
            const marketSalary = estimateSalary(target.ratings.overall, target.position, target.age, target.potential);
            const aiSalary = marketSalary <= capSpace ? marketSalary : LEAGUE_MINIMUM_SALARY;
            const aiYears = target.age >= 32 ? 1 : target.age >= 28 ? 2 : 3;
            // Regular season AI signing — no offseasonSigned flag (season is already in progress)
            currentPlayers = currentPlayers.map(p =>
              p.id === target.id
                ? { ...p, teamId: aiTeamId, contract: { salary: aiSalary, yearsLeft: aiYears, guaranteed: generateGuaranteed(aiSalary, aiYears), totalYears: aiYears } }
                : p,
            );
            currentFreeAgents = currentFreeAgents.filter(id => id !== target.id);
            currentTeams = currentTeams.map(t => {
              if (t.id !== aiTeamId) return t;
              const chart = insertIntoDepthChart(t.depthChart, target.position, target.id, currentPlayers);
              return { ...t, roster: [...t.roster, target.id], totalPayroll: t.totalPayroll + aiSalary, depthChart: chart };
            });
            allNews.push(makeNews({
              season: state.season, week: state.week, type: 'signing',
              teamId: aiTeamId, playerIds: [target.id],
              headline: `${teamData.city} ${teamData.name} signed ${target.firstName} ${target.lastName} (${target.position}, ${target.ratings.overall} OVR) to a $${aiSalary}M/yr, ${aiYears}-year deal.`,
              isUserTeam: false,
            }));
          }
        }

        // Approval impact for signing star players
        if (player && player.ratings.overall >= 70) {
          currentTeams = currentTeams.map(t => {
            if (t.id !== state.userTeamId) return t;
            const approval = t.approval ?? defaultApproval();
            return { ...t, approval: updateApprovalForMove(approval, 'sign_star') };
          });
        }

        // --- Single set() call with user signing (+ AI signings if regular season) ---
        set({
          players: currentPlayers,
          teams: currentTeams,
          freeAgents: currentFreeAgents,
          newsItems: [...state.newsItems, ...allNews],
        });

        // During freeAgency, advance one day (triggers AI signings via advanceFADay)
        if (state.phase === 'freeAgency') {
          get().advanceFADay();
        }

        return ''; // success
      },

      /** Bring a retired player back onto the user's roster (feature: un-retire
       *  a player, 3 votes on the football feature board). Retired players have
       *  retired: true and teamId: null and are invisible in free agency. This
       *  signs one back on a 1-year minimum deal. Capped at 1 per season. */
      unretirePlayer: (playerId: string) => {
        const state = get();
        const userTeam = state.teams.find(t => t.id === state.userTeamId);
        if (!userTeam) return 'No active team.';

        if ((state.retiredSigningsThisSeason ?? 0) >= 1) {
          return 'You can only un-retire one player per season. Try again next season.';
        }

        const player = state.players.find(p => p.id === playerId);
        if (!player) return 'Player not found.';
        if (!player.retired) return `${player.firstName} ${player.lastName} is not retired.`;

        // Roster-space guard: don't let a position blow past its max.
        const posCount = state.players.filter(
          p => p.teamId === state.userTeamId && !p.retired && p.position === player.position,
        ).length;
        if (posCount >= ROSTER_LIMITS[player.position].max) {
          return `Your roster is full at ${player.position} (${posCount}/${ROSTER_LIMITS[player.position].max}). Cut someone first.`;
        }

        const salary = LEAGUE_MINIMUM_SALARY;
        const years = 1;
        const isOffseason = state.phase === 'freeAgency' || state.phase === 'resigning' || state.phase === 'draft';

        const currentPlayers = state.players.map(p =>
          p.id === playerId
            ? {
                ...p,
                retired: false,
                teamId: state.userTeamId,
                acquiredVia: 'free-agency' as const,
                acquiredSeason: state.season,
                contract: {
                  salary,
                  yearsLeft: years,
                  guaranteed: generateGuaranteed(salary, years),
                  totalYears: years,
                  ...(isOffseason ? { offseasonSigned: true } : {}),
                },
                jerseyNumber: pickJerseyFor(p.position, state.userTeamId, state.players, state.teams, p.jerseyNumber),
              }
            : p,
        );

        const currentTeams = state.teams.map(t => {
          if (t.id !== state.userTeamId) return t;
          const chart = insertIntoDepthChart(t.depthChart, player.position, playerId, currentPlayers);
          return { ...t, roster: [...t.roster, playerId], totalPayroll: t.totalPayroll + salary, depthChart: chart };
        });

        const news = makeNews({
          season: state.season, week: state.week, type: 'signing',
          teamId: state.userTeamId, playerIds: [playerId],
          headline: `You brought ${player.firstName} ${player.lastName} (${player.position}, ${player.ratings.overall} OVR) out of retirement on a 1-year, $${salary}M deal.`,
          isUserTeam: true,
        });

        set({
          players: currentPlayers,
          teams: currentTeams,
          newsItems: [...state.newsItems, news],
          retiredSigningsThisSeason: (state.retiredSigningsThisSeason ?? 0) + 1,
        });

        return ''; // success
      },

      /** AI teams sign free agents — standalone version for non-user-triggered signings */
      aiSignFreeAgents: () => {
        // This is now primarily handled inline in signFreeAgent.
        // Kept as a no-op for backward compatibility.
      },

      releasePlayer: (playerId: string) => {
        const state = get();
        const player = state.players.find(p => p.id === playerId);
        if (!player || player.teamId !== state.userTeamId) return;

        // During re-signing, a player still in the re-sign queue is on a deal
        // that ended with the season just played. Releasing him (from his
        // player card, Finances, ...) is the same as "Let Walk": nothing is
        // left to owe, so it must not create dead money on next season's cap.
        if (isPendingResign(state, playerId)) {
          get().passOnResigning(playerId);
          return;
        }

        const ownTeam = state.teams.find(t => t.id === state.userTeamId);
        // Practice-squad players carry no dead cap and no payroll, whichever
        // screen the cut comes from.
        if (ownTeam?.practiceSquad?.includes(playerId)) {
          get().cutFromPracticeSquad(playerId);
          return;
        }
        // Going on injured reserve already took his salary off the payroll.
        const onBooks = !!ownTeam?.roster.includes(playerId);

        // Ensure guaranteed is set (handles old saves where it might be missing)
        const contract = { ...player.contract };
        if (contract.guaranteed === undefined || contract.guaranteed === null) {
          contract.guaranteed = generateGuaranteed(contract.salary, contract.yearsLeft);
        }

        // Use V2 functions that handle restructured contracts (accelerated prorated bonus)
        const deadCap = calculateDeadCapV2(contract);
        const capHit = getCapHit(contract);
        const capSavings = onBooks ? capHit - deadCap : 0;

        const unamortizedBonus = getUnamortizedBonus(contract);
        const bonusNote = unamortizedBonus > 0
          ? ` (includes $${Math.round(unamortizedBonus * 10) / 10}M accelerated bonus)`
          : '';
        const deadCapNote = deadCap > 0
          ? ` Dead cap hit: $${Math.round(deadCap * 10) / 10}M${bonusNote}. Cap savings: $${capSavings > 0 ? Math.round(capSavings * 10) / 10 : 0}M.`
          : onBooks ? ` Saves $${capHit}M/yr cap space.` : ' His salary was already off your cap on injured reserve.';

        const releaseNews = makeNews({
          season: state.season,
          week: state.week,
          type: 'release',
          teamId: state.userTeamId,
          playerIds: [playerId],
          headline: `You released ${player.firstName} ${player.lastName} (${player.position}).${deadCapNote}`,
          isUserTeam: true,
        });

        const updatedTeams = state.teams.map(t => {
          if (t.id !== state.userTeamId) return t;
          // Every list: he may be lined up away from his listed position.
          const chart = removeFromDepthChart(t.depthChart, [playerId]);

          // Dead cap: remove full salary but add dead cap charge. From IR there
          // is no salary left to remove, only the charge to add.
          const payrollChange = onBooks ? -Math.max(0, capSavings) : Math.round(deadCap * 10) / 10;
          const existingDeadCap = t.deadCap ?? [];
          const newDeadCap: DeadCapEntry[] = deadCap > 0
            ? [...existingDeadCap, {
                playerName: `${player.firstName} ${player.lastName}`,
                amount: Math.round(deadCap * 10) / 10,
                yearsLeft: 1,
                source: 'release' as const,
                season: state.season,
              }]
            : existingDeadCap;

          return {
            ...t,
            roster: t.roster.filter(id => id !== playerId),
            // A released player must also leave the practice squad — otherwise
            // a cut PS player lingers as a ghost (can't be cut, blocks a PS
            // slot, ghost-promotes). Mirrors the roster/depthChart prune above
            // and the PS filters already used elsewhere in this store.
            practiceSquad: (t.practiceSquad ?? []).filter(id => id !== playerId),
            injuredReserve: (t.injuredReserve ?? []).filter(id => id !== playerId),
            totalPayroll: Math.max(0, t.totalPayroll + payrollChange),
            depthChart: chart,
            deadCap: newDeadCap,
          };
        });

        // Approval impact for releasing star players
        let finalRelTeams = updatedTeams;
        if (player.ratings.overall >= 70) {
          finalRelTeams = finalRelTeams.map(t => {
            if (t.id !== state.userTeamId) return t;
            const approval = t.approval ?? defaultApproval();
            return { ...t, approval: updateApprovalForMove(approval, 'trade_away_star') };
          });
        }

        set({
          players: state.players.map(p =>
            p.id === playerId
              ? { ...p, teamId: null, onIR: false, contract: { salary: contract.salary, yearsLeft: contract.yearsLeft, guaranteed: contract.guaranteed, totalYears: contract.totalYears } }
              : p,
          ),
          teams: finalRelTeams,
          freeAgents: [...state.freeAgents, playerId],
          newsItems: [...state.newsItems, releaseNews],
        });
      },

      autoCutToRosterLimit: (teamId?: string) => {
        const state = get();
        const rosterLimitOn = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).rosterLimitEnabled !== false;
        if (!rosterLimitOn) return;
        const ROSTER_CAP = 53;

        const targetTeams = teamId ? state.teams.filter(t => t.id === teamId) : state.teams;
        const cutsByTeam = new Map<string, string[]>();

        // Sub-op breadcrumbs for the single-team rollover call path (the path
        // bige08676's sliding tail-team hang lives on — see
        // rolloverTickTimings.ts). No-op outside an active rollover and in the
        // bulk fresh-league path (teamId undefined), so it only fires where we
        // need the granularity.
        const markSubop = teamId
          ? (abbr: string, op: string) => setAutocutSubstep(`commit:autocut:subop:${abbr}:${op}`)
          : () => {};

        for (const t of targetTeams) {
          const subAbbr = t.abbreviation ?? t.id;
          markSubop(subAbbr, 'read-roster');
          // Only the active 53 counts toward the cap. PS players live on
          // team.practiceSquad and must not be cut by auto-cut.
          const activeIds = new Set(t.roster);
          const teamPlayers = state.players.filter(p => activeIds.has(p.id) && !p.retired);
          if (teamPlayers.length <= ROSTER_CAP) continue;
          // Sort by OVR ascending but PROTECT position minimums — never cut a
          // player if their position would drop below ROSTER_LIMITS.min.
          // Without this, backup RBs get cut and RB1 ends up with 100% of
          // carries, producing 2k+ rushing yard seasons.
          markSubop(subAbbr, 'sort');
          const posCount: Record<string, number> = {};
          for (const p of teamPlayers) posCount[p.position] = (posCount[p.position] ?? 0) + 1;
          const sorted = [...teamPlayers].sort((a, b) => a.ratings.overall - b.ratings.overall);
          markSubop(subAbbr, 'select');
          const cuts: string[] = [];
          const needToCut = teamPlayers.length - ROSTER_CAP;
          for (const p of sorted) {
            if (cuts.length >= needToCut) break;
            const posMin = ROSTER_LIMITS[p.position]?.min ?? 1;
            if ((posCount[p.position] ?? 0) <= posMin) continue; // protect position minimum
            cuts.push(p.id);
            posCount[p.position] = (posCount[p.position] ?? 1) - 1;
          }
          if (cuts.length > 0) cutsByTeam.set(t.id, cuts);
        }
        if (cutsByTeam.size === 0) return;

        // write-back rebuilds the whole-league players[] + teams[] (O(all
        // players) per call) — the suspected cumulative cost of the rollover
        // loop. Mark it so a tail-team hang names this sub-op specifically.
        if (teamId) markSubop(targetTeams[0]?.abbreviation ?? teamId, 'write-back');

        const allCutIds = new Set<string>();
        for (const ids of cutsByTeam.values()) ids.forEach(id => allCutIds.add(id));

        const updatedPlayers = state.players.map(p => {
          if (!allCutIds.has(p.id)) return p;
          return {
            ...p,
            teamId: null,
            onIR: false,
            contract: {
              salary: p.contract.salary,
              yearsLeft: p.contract.yearsLeft,
              guaranteed: p.contract.guaranteed,
              totalYears: p.contract.totalYears,
            },
          };
        });

        const updatedTeams = state.teams.map(t => {
          const cuts = cutsByTeam.get(t.id);
          if (!cuts || cuts.length === 0) return t;
          const cutSet = new Set(cuts);
          const cutPlayers = state.players.filter(p => cutSet.has(p.id));
          const salaryFreed = cutPlayers.reduce((s, p) => s + (p.contract.salary ?? 0), 0);
          const chart = POSITIONS.reduce<Record<Position, string[]>>((acc, pos) => {
            acc[pos] = (t.depthChart[pos] ?? []).filter(id => !cutSet.has(id));
            return acc;
          }, {} as Record<Position, string[]>);
          return {
            ...t,
            roster: t.roster.filter(id => !cutSet.has(id)),
            totalPayroll: Math.max(0, t.totalPayroll - salaryFreed),
            depthChart: chart,
          };
        });

        set({
          players: updatedPlayers,
          teams: updatedTeams,
          freeAgents: [...state.freeAgents, ...allCutIds],
        });

        if (teamId) markSubop(targetTeams[0]?.abbreviation ?? teamId, 'end');
      },

      autoSettleUserRoster: () => {
        const state = get();
        if (!state.userTeamId || state.isSpectator) return null;
        if ((state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).rosterLimitEnabled === false) return null;
        const team = state.teams.find(t => t.id === state.userTeamId);
        if (!team) return null;
        const result = settleRosterTiers(team, state.players, { week: state.week, release: true });
        const moved = result.toIR.length + result.toPracticeSquad.length + result.released.length;
        if (moved === 0) return null;
        const nameOf = (id: string) => {
          const p = state.players.find(pl => pl.id === id);
          return p ? `${p.firstName} ${p.lastName}` : '';
        };
        set({
          teams: state.teams.map(t => (t.id === team.id ? result.team : t)),
          players: state.players.map(p => {
            const patch = result.playerPatches.get(p.id);
            return patch ? { ...p, ...patch } : p;
          }),
          freeAgents: [...state.freeAgents, ...result.released.filter(id => !state.freeAgents.includes(id))],
          newsItems: [...state.newsItems, makeNews({
            season: state.season,
            week: state.week,
            type: 'release',
            teamId: team.id,
            playerIds: [...result.toIR, ...result.toPracticeSquad, ...result.released],
            headline: `You trimmed the roster to ${result.team.roster.length}: ${describeRosterSettle(result)}.`,
            body: result.released.length > 0 ? `Released: ${result.released.map(nameOf).filter(Boolean).join(', ')}.` : undefined,
            isUserTeam: true,
          })],
        });
        return { toIR: result.toIR, toPracticeSquad: result.toPracticeSquad, released: result.released };
      },

      initializeFreshLeagueRosters: () => {
        // .akrav 5/10 22:27 UTC: Spectator + Play mode fresh leagues had every
        // AI team carrying ~90 players and ~$50M over cap, with the live-sim
        // play-caller rotating through 8 RBs in a single game. Root cause:
        // the season-rollover autoCutToRosterLimit (called inside
        // startNewSeason) is the ONLY place where AI teams get trimmed to 53,
        // but fresh-league imports land users directly in Week 1 of phase
        // 'regular' without ever passing through startNewSeason. Spectator
        // mode is the worst case since phase is always 'regular' on import
        // and there's no human-side cut workflow. This action is called once
        // at the tail of both fresh-league-init paths (imported FBGM JSON +
        // synthetic generation) to retrofit the cut + cap-compliance passes.
        //
        // Phase 1: trim every AI team to <=53. User team is preserved in
        // play mode (managed via /roster page or post-draft-cuts flow). In
        // spectator mode trim every team since there's no human in the loop.
        const initialState = get();
        const isSpectator = !!initialState.isSpectator;
        const userTid = initialState.userTeamId;

        const rosterLimitOn =
          (initialState.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).rosterLimitEnabled !== false;
        if (rosterLimitOn) {
          for (const t of initialState.teams) {
            if (!isSpectator && t.id === userTid) continue;
            get().autoCutToRosterLimit(t.id);
          }
        }

        // Phase 2: cap-compliance pass. autoCutToRosterLimit freed some
        // payroll but FBGM imports often leave teams $20-50M over cap even
        // after the 90->53 trim. Release lowest-OVR players in OVR-ascending
        // order until each team's totalPayroll <= salaryCap. Floors:
        //   1) ROSTER_LIMITS[pos].min — never drop a position below its
        //      minimum (avoids 0-RB rosters that pin RB1 to 100% carries).
        //   2) 53-man floor — never drop below the active roster limit.
        // User team is skipped in play mode for the same reason as Phase 1.
        // Spectator mode trims every team.
        const stateAfterCuts = get();
        const releasedPlayerIds = new Set<string>();
        const teamPayrollUpdates = new Map<string, number>();
        const teamRosterUpdates = new Map<string, string[]>();
        const teamDepthChartUpdates = new Map<string, Record<Position, string[]>>();

        for (const team of stateAfterCuts.teams) {
          if (!isSpectator && team.id === userTid) continue;
          if (team.totalPayroll <= team.salaryCap) continue;

          const activeIds = new Set(team.roster);
          const teamPlayers = stateAfterCuts.players
            .filter(p => activeIds.has(p.id) && !p.retired)
            .sort((a, b) => a.ratings.overall - b.ratings.overall);

          if (teamPlayers.length === 0) continue;

          const posCount: Record<string, number> = {};
          for (const p of teamPlayers) {
            posCount[p.position] = (posCount[p.position] ?? 0) + 1;
          }

          let currentPayroll = team.totalPayroll;
          const cap = team.salaryCap;
          const localCuts: string[] = [];

          for (const p of teamPlayers) {
            if (currentPayroll <= cap) break;
            // 53-man floor: never drop below the active roster limit. If
            // we hit this we'll log and move on — team is structurally
            // over cap on its cheapest 53 and there's nothing salary-cap
            // ev to release. Realistic for the FBGM data so guard it.
            if (teamPlayers.length - localCuts.length <= 53) break;
            const posMin = ROSTER_LIMITS[p.position]?.min ?? 1;
            if ((posCount[p.position] ?? 0) <= posMin) continue;
            localCuts.push(p.id);
            currentPayroll -= p.contract.salary ?? 0;
            posCount[p.position] = (posCount[p.position] ?? 1) - 1;
          }

          if (localCuts.length === 0) {
            // Team is structurally over cap on its cheapest 53. Log so we
            // can find this in the news feed / console if it ever happens
            // post-fix on fresh imports; the cap restructure pass that fires
            // later in the season should pull payroll back into line.
            console.warn(
              '[initializeFreshLeagueRosters] team',
              team.abbreviation,
              'over cap with no releasable players above the position-min / 53-floor — leaving as-is for in-season restructure pass to handle',
            );
            continue;
          }

          const cutSet = new Set(localCuts);
          for (const id of localCuts) releasedPlayerIds.add(id);
          teamPayrollUpdates.set(team.id, Math.max(0, currentPayroll));
          teamRosterUpdates.set(team.id, team.roster.filter(id => !cutSet.has(id)));
          const newDepthChart = POSITIONS.reduce<Record<Position, string[]>>((acc, pos) => {
            acc[pos] = (team.depthChart[pos] ?? []).filter(id => !cutSet.has(id));
            return acc;
          }, {} as Record<Position, string[]>);
          teamDepthChartUpdates.set(team.id, newDepthChart);
        }

        if (releasedPlayerIds.size === 0) return;

        const finalState = get();
        set({
          players: finalState.players.map(p => {
            if (!releasedPlayerIds.has(p.id)) return p;
            return {
              ...p,
              teamId: null,
              onIR: false,
            };
          }),
          teams: finalState.teams.map(t => {
            if (!teamRosterUpdates.has(t.id)) return t;
            return {
              ...t,
              roster: teamRosterUpdates.get(t.id) ?? t.roster,
              totalPayroll: teamPayrollUpdates.get(t.id) ?? t.totalPayroll,
              depthChart: teamDepthChartUpdates.get(t.id) ?? t.depthChart,
            };
          }),
          freeAgents: [...finalState.freeAgents, ...Array.from(releasedPlayerIds)],
        });
      },

      restructureContract: (playerId: string, conversionAmount: number, voidYearsToAdd: number) => {
        const state = get();
        const player = state.players.find(p => p.id === playerId);
        if (!player || player.teamId !== state.userTeamId) return false;
        // Prevent restructuring the same player more than once per season
        if (player.lastRestructuredSeason === state.season) return false;

        const contract = { ...player.contract };
        const leagueMin = state.leagueSettings?.leagueMinSalary ?? LEAGUE_MINIMUM_SALARY;

        // Must have 2+ real years remaining (excluding existing void years)
        const realYears = contract.contractYears
          ? contract.contractYears.filter(y => !y.isVoidYear).length
          : contract.yearsLeft;
        if (realYears < 2) return false;

        // Cannot exceed 3 total void years on a contract
        const existingVoidYears = contract.voidYears ?? 0;
        if (existingVoidYears + voidYearsToAdd > 3) return false;

        // Materialize contractYears from flat model if needed
        const years: ContractYear[] = contract.contractYears
          ? contract.contractYears.map(y => ({ ...y }))
          : materializeContractYears(contract);

        // Validate conversion amount
        const currentBase = years[0].baseSalary;
        const maxConversion = Math.max(0, currentBase - leagueMin);
        if (conversionAmount < 1 || conversionAmount > maxConversion) return false;

        // Add void years to the end
        for (let i = 0; i < voidYearsToAdd; i++) {
          years.push({ baseSalary: 0, proratedBonus: 0, isVoidYear: true });
        }

        // Calculate prorated amount per year (spread across ALL remaining years including void)
        const totalYearsForProration = years.length;
        const proratedPerYear = Math.round((conversionAmount / totalYearsForProration) * 100) / 100;

        // Reduce current year base salary and add prorated bonus to all years
        years[0] = { ...years[0], baseSalary: years[0].baseSalary - conversionAmount };
        for (let i = 0; i < years.length; i++) {
          years[i] = { ...years[i], proratedBonus: years[i].proratedBonus + proratedPerYear };
        }

        const oldCapHit = getCapHit(player.contract);
        const newCapHit = Math.round((years[0].baseSalary + years[0].proratedBonus) * 100) / 100;
        // Negative = savings. Off the payroll (IR, practice squad) there is no hit to lower.
        const onBooks = !!state.teams.find(t => t.id === state.userTeamId)?.roster.includes(playerId);
        const capDelta = onBooks ? newCapHit - oldCapHit : 0;

        const newContract = {
          ...contract,
          salary: newCapHit, // Keep salary in sync for backward compat
          yearsLeft: years.length,
          contractYears: years,
          voidYears: existingVoidYears + voidYearsToAdd,
          restructureHistory: [
            ...(contract.restructureHistory ?? []),
            {
              season: state.season,
              amountConverted: conversionAmount,
              voidYearsAdded: voidYearsToAdd,
              proratedPerYear,
            } as ContractRestructure,
          ],
        };

        const capSaved = Math.round(Math.abs(capDelta) * 10) / 10;
        const voidNote = voidYearsToAdd > 0 ? ` Added ${voidYearsToAdd} void year${voidYearsToAdd > 1 ? 's' : ''}.` : '';

        set({
          players: state.players.map(p =>
            p.id === playerId
              ? { ...p, lastRestructuredSeason: state.season, contract: newContract }
              : p,
          ),
          teams: state.teams.map(t =>
            t.id === state.userTeamId
              ? { ...t, totalPayroll: Math.max(0, t.totalPayroll + capDelta) }
              : t,
          ),
          newsItems: [...state.newsItems, makeNews({
            season: state.season, week: state.week, type: 'signing',
            teamId: state.userTeamId, playerIds: [playerId],
            headline: `You restructured ${player.firstName} ${player.lastName}'s contract, converting $${conversionAmount}M to signing bonus. Saves $${capSaved}M this year.${voidNote}`,
            isUserTeam: true,
          })],
        });

        return true;
      },

      placeOnIR: (playerId: string) => {
        const state = get();
        const player = state.players.find(p => p.id === playerId);
        if (!player || player.teamId !== state.userTeamId) return;
        if (!player.injury || player.injury.weeksLeft < 4) return;
        // Move out of the active 53 into team.injuredReserve so the roster
        // slot frees up for a signing. Strip the player from the depth chart
        // in the same update so they don't fill a starter slot.
        set({
          players: state.players.map(p =>
            p.id === playerId
              ? { ...p, onIR: true, irPlacedWeek: state.week }
              : p,
          ),
          teams: state.teams.map(t => {
            if (t.id !== state.userTeamId) return t;
            const chart: typeof t.depthChart = { ...t.depthChart };
            for (const pos of POSITIONS) {
              chart[pos] = (chart[pos] ?? []).filter(id => id !== playerId);
            }
            return {
              ...t,
              roster: t.roster.filter(id => id !== playerId),
              injuredReserve: [...(t.injuredReserve ?? []), playerId],
              depthChart: chart,
              totalPayroll: Math.max(0, t.totalPayroll - player.contract.salary),
            };
          }),
        });
      },

      activateFromIR: (playerId: string) => {
        const state = get();
        const player = state.players.find(p => p.id === playerId);
        if (!player || !player.onIR) return;
        if (player.injury && player.injury.weeksLeft > 2) return;
        const team = state.teams.find(t => t.id === state.userTeamId);
        if (!team) return;
        // 3-week designated-to-return rule — gate activation on weeks elapsed
        // rather than on the injury clock alone, so a miracle recovery still
        // needs the stash time before returning.
        const placedWeek = player.irPlacedWeek ?? 0;
        const weeksOnIR = state.week - placedWeek;
        if (weeksOnIR < 3) {
          alert(`${player.firstName} ${player.lastName} must spend at least 3 weeks on IR before activation (${weeksOnIR} so far).`);
          return;
        }
        if (team.roster.length >= 53) {
          alert('Active roster is full (53). Cut or demote someone before activating.');
          return;
        }
        set({
          players: state.players.map(p =>
            p.id === playerId ? { ...p, onIR: false, irPlacedWeek: undefined } : p,
          ),
          teams: state.teams.map(t =>
            t.id === state.userTeamId
              ? {
                  ...t,
                  roster: [...t.roster, playerId],
                  injuredReserve: (t.injuredReserve ?? []).filter(id => id !== playerId),
                  depthChart: insertIntoDepthChart(t.depthChart, player.position, playerId, state.players),
                  totalPayroll: t.totalPayroll + player.contract.salary,
                }
              : t,
          ),
        });
      },

      setBaseFormation: (formation: '3-4' | '4-3' | 'Nickel') => {
        const state = get();
        if (!state.userTeamId) return;
        set({
          teams: state.teams.map(t =>
            t.id === state.userTeamId ? { ...t, baseFormation: formation } : t,
          ),
        });
      },

      demoteToPracticeSquad: (playerId: string): string => {
        const state = get();
        if (!state.userTeamId) return 'No user team.';
        const player = state.players.find(p => p.id === playerId);
        if (!player || player.teamId !== state.userTeamId) return 'Player not on your team.';
        const team = state.teams.find(t => t.id === state.userTeamId);
        if (!team) return 'Team not found.';
        // Ghost ids (player retired / gone / on another team) don't hold a slot.
        const currentPs = livePracticeSquad(team, state.players);
        if (currentPs.includes(playerId)) return 'Already on the practice squad.';
        if (currentPs.length >= PRACTICE_SQUAD_LIMIT) {
          return `Practice squad is full (${PRACTICE_SQUAD_LIMIT} max).`;
        }
        const psPlayers = state.players.filter(p => currentPs.includes(p.id));
        const { eligible, reason } = isPracticeSquadEligible(player, psPlayers);
        if (!eligible) return reason;
        set({
          // A demotion stings — the player takes a mood hit (value-only change;
          // the mood field already exists on the persisted shape, no schema bump).
          players: state.players.map(p =>
            p.id === playerId ? { ...p, mood: Math.max(0, (p.mood ?? 70) - 15) } : p,
          ),
          teams: state.teams.map(t => {
            if (t.id !== state.userTeamId) return t;
            // Remove from active roster + depth chart, add to PS.
            const chart = removeFromDepthChart(t.depthChart, [playerId]);
            return {
              ...t,
              roster: t.roster.filter(id => id !== playerId),
              depthChart: chart,
              practiceSquad: [...currentPs, playerId],
              totalPayroll: Math.max(0, t.totalPayroll - player.contract.salary),
            };
          }),
        });
        return '';
      },

      promoteFromPracticeSquad: (playerId: string): string => {
        const state = get();
        if (!state.userTeamId) return 'No user team.';
        const player = state.players.find(p => p.id === playerId);
        if (!player) return 'Player not found.';
        const team = state.teams.find(t => t.id === state.userTeamId);
        if (!team) return 'Team not found.';
        const currentPs = (team.practiceSquad ?? []);
        if (!currentPs.includes(playerId)) return 'Player is not on your practice squad.';
        if (player.retired || player.teamId !== state.userTeamId) {
          // Stale entry: he is no longer on this team, so there is nobody to
          // promote. Clear the slot instead of adding a non-member to the 53.
          set({
            teams: state.teams.map(t =>
              t.id === state.userTeamId ? { ...t, practiceSquad: currentPs.filter(id => id !== playerId) } : t,
            ),
          });
          return `${player.firstName} ${player.lastName} is no longer on your team. Removed from the practice squad.`;
        }
        if (team.roster.length >= 53) {
          return 'Active roster is full (53). Cut a player first.';
        }
        set({
          teams: state.teams.map(t => {
            if (t.id !== state.userTeamId) return t;
            const chart = insertIntoDepthChart(t.depthChart, player.position, playerId, state.players);
            return {
              ...t,
              roster: [...t.roster, playerId],
              depthChart: chart,
              practiceSquad: currentPs.filter(id => id !== playerId),
              totalPayroll: t.totalPayroll + player.contract.salary,
            };
          }),
        });
        return '';
      },

      cutFromPracticeSquad: (playerId: string): string => {
        const state = get();
        if (!state.userTeamId) return 'No user team.';
        const player = state.players.find(p => p.id === playerId);
        const team = state.teams.find(t => t.id === state.userTeamId);
        if (!team) return 'Team not found.';
        const currentPs = team.practiceSquad ?? [];
        if (!currentPs.includes(playerId)) {
          return player && player.teamId === state.userTeamId ? 'Player is not on your practice squad.' : 'Player not on your team.';
        }
        if (!player || player.retired || player.teamId !== state.userTeamId) {
          // Stuck entry (in-game report 12/10: older players on the practice
          // squad that could not be cut). The id is on the PS but the player
          // is gone, retired or no longer on this team, so the old guard
          // refused with "Player not on your team" and the slot could never be
          // freed. Clear the slot; an unsigned, unretired player who is in no
          // pool goes to free agency so he is not lost.
          const orphan = !!player && !player.retired && player.teamId === null
            && !(player.draftYear !== null && player.draftYear > state.season)
            && !state.freeAgents.includes(playerId);
          set({
            teams: state.teams.map(t =>
              t.id === state.userTeamId ? { ...t, practiceSquad: currentPs.filter(id => id !== playerId) } : t,
            ),
            ...(orphan ? { freeAgents: [...state.freeAgents, playerId] } : {}),
          });
          return '';
        }

        // PS players are week-to-week and already off the cap ledger (demote/sign
        // never added their salary to totalPayroll), so a cut carries no dead cap —
        // they simply return to free agency. Distinct from releasePlayer, which
        // only filters the active 53 and would leave a PS ghost + charge dead cap.
        const cutNews = makeNews({
          season: state.season,
          week: state.week,
          type: 'release',
          teamId: state.userTeamId,
          playerIds: [playerId],
          headline: `You cut ${player.firstName} ${player.lastName} (${player.position}) from the practice squad.`,
          isUserTeam: true,
        });

        set({
          players: state.players.map(p =>
            p.id === playerId ? { ...p, teamId: null, onIR: false } : p,
          ),
          teams: state.teams.map(t =>
            t.id === state.userTeamId
              ? { ...t, practiceSquad: currentPs.filter(id => id !== playerId) }
              : t,
          ),
          freeAgents: [...state.freeAgents, playerId],
          newsItems: [...state.newsItems, cutNews],
        });
        return '';
      },

      signToPracticeSquad: (playerId: string): string => {
        const state = get();
        if (!state.userTeamId) return 'No user team.';
        const player = state.players.find(p => p.id === playerId);
        if (!player) return 'Player not found.';
        if (player.teamId) return 'Player is under contract elsewhere.';
        const team = state.teams.find(t => t.id === state.userTeamId);
        if (!team) return 'Team not found.';
        const currentPs = livePracticeSquad(team, state.players);
        if (currentPs.length >= PRACTICE_SQUAD_LIMIT) {
          return `Practice squad is full (${PRACTICE_SQUAD_LIMIT} max).`;
        }
        const psPlayers = state.players.filter(p => currentPs.includes(p.id));
        const { eligible, reason } = isPracticeSquadEligible(player, psPlayers);
        if (!eligible) return reason;

        const psSalary = LEAGUE_MINIMUM_SALARY;
        set({
          players: state.players.map(p =>
            p.id === playerId
              ? {
                  ...p,
                  teamId: state.userTeamId,
                  acquiredVia: 'free-agency' as const,
                  acquiredSeason: state.season,
                  contract: {
                    salary: psSalary,
                    yearsLeft: 1,
                    guaranteed: 0,
                    totalYears: 1,
                  },
                  jerseyNumber: pickJerseyFor(p.position, state.userTeamId!, state.players, state.teams, p.jerseyNumber),
                }
              : p,
          ),
          teams: state.teams.map(t =>
            t.id === state.userTeamId
              ? { ...t, practiceSquad: [...currentPs, playerId] }
              : t,
          ),
          freeAgents: state.freeAgents.filter(id => id !== playerId),
        });
        return '';
      },

      // bryangrove/tofftanaut 5/30, launcher_18 6/21: let users re-label a
      // lineman's detailed sub-position (OT<->OG). subPosition is normally
      // ratings-derived and re-backfilled on every load, so the pin lives in
      // the persisted subPositionOverride field, which classify/backfill honor.
      setSubPositionOverride: (playerId: string, sub: SubPosition | null): boolean => {
        const state = get();
        const player = state.players.find(p => p.id === playerId);
        if (!player) return false;
        if (sub !== null && !isValidSubPositionForPosition(player.position, sub)) return false;

        const teamId = player.teamId;
        // Clone only the players we touch: the whole team roster (so an OL
        // re-balance is reflected) or just this player when he's a free agent.
        const affected = new Set<string>(
          teamId ? state.players.filter(p => p.teamId === teamId).map(p => p.id) : [playerId],
        );
        const newPlayers = state.players.map(p => {
          if (!affected.has(p.id)) return p;
          if (p.id === playerId) return { ...p, subPositionOverride: sub ?? undefined };
          return { ...p };
        });

        // Stopgap (OL center protection): re-classifying the line after any OL
        // pin can sweep an UNPINNED center into a tackle slot when the user pins a
        // *different* lineman to OT/OG. Auto-pin the team's current center to 'C'
        // so a manual reorder locks him in place. Skipped when the user is
        // explicitly setting THIS player's spot (sub is OT/OG only). A future OL
        // pass should make classifyTeamSubPositions sticky and drop this.
        if (teamId && player.position === 'OL' && (sub === 'OT' || sub === 'OG')) {
          const currentCenter = newPlayers.find(
            p => p.teamId === teamId && p.position === 'OL' && p.id !== playerId
              && p.subPosition === 'C' && !p.subPositionOverride,
          );
          if (currentCenter) currentCenter.subPositionOverride = 'C';
        }

        if (teamId) {
          // Re-derive the team's sub-positions; backfill applies the pin and
          // re-balances the rest of the line around it.
          backfillTeamSubPositions(newPlayers.filter(p => affected.has(p.id)), true);
        } else {
          const np = newPlayers.find(p => p.id === playerId)!;
          np.subPosition = sub ?? deriveSubPosition(np);
        }
        set({ players: newPlayers });
        return true;
      },

      customizeHeadCoach: (input): string => {
        const state = get();
        if (!state.userTeamId) return 'No user team.';
        const team = state.teams.find(t => t.id === state.userTeamId);
        if (!team || !team.coaches) return 'Team not found.';
        const hasHC = team.coaches.some(c => c.role === 'HC');
        if (!hasHC) return 'Head coach slot is empty.';
        const fn = input.firstName.trim();
        const ln = input.lastName.trim();
        if (!fn || !ln) return 'First and last name are required.';
        set({
          teams: state.teams.map(t =>
            t.id === state.userTeamId && t.coaches
              ? {
                  ...t,
                  coaches: t.coaches.map(c =>
                    c.role === 'HC'
                      ? {
                          ...c,
                          firstName: fn,
                          lastName: ln,
                          age: input.age,
                          ovr: input.ovr,
                          offensiveScheme: input.offensiveScheme,
                          defensiveScheme: input.defensiveScheme,
                          bio: `${fn} ${ln} is your custom-created head coach.`,
                          yearsWithTeam: 0,
                          careerWins: 0,
                          careerLosses: 0,
                          history: [],
                          ratingHistory: [{ season: state.season, ovr: input.ovr }],
                        }
                      : c,
                  ),
                }
              : t,
          ),
        });
        return '';
      },

      retireJerseyNumber: (playerId: string): string => {
        const state = get();
        if (!state.userTeamId) return 'No user team.';
        const player = state.players.find(p => p.id === playerId);
        if (!player) return 'Player not found.';
        if (player.jerseyNumber == null) return 'Player has no jersey number to retire.';
        // Guardrail: retire only for a player who actually played for this team,
        // either currently or historically (captured by acquiredVia / retired).
        // currently, as its draft pick, or in a season the save has stats for
        // (a retired free-agent signing has neither of the first two).
        if (!playedForTeam(player, state.userTeamId, state.season)) return 'Only players who played for your team can be honored.';
        const team = state.teams.find(t => t.id === state.userTeamId);
        if (!team) return 'Team not found.';
        const already = (team.retiredNumbers ?? []).some(r => r.number === player.jerseyNumber);
        if (already) return `#${player.jerseyNumber} is already retired.`;
        const entry = {
          number: player.jerseyNumber,
          playerId: player.id,
          playerName: `${player.firstName} ${player.lastName}`,
          season: state.season,
        };
        set({
          teams: state.teams.map(t =>
            t.id === state.userTeamId
              ? { ...t, retiredNumbers: [...(t.retiredNumbers ?? []), entry] }
              : t,
          ),
        });
        return '';
      },

      logDraftCalls: (calls) => {
        const { draftCallLog = [], currentDraftYear, season } = get();
        const draftYear = currentDraftYear ?? season;
        const fresh = calls.filter(c => !draftCallLog.some(e => e.id === c.id));
        if (fresh.length === 0) return;
        set({
          draftCallLog: [
            ...fresh.map(c => ({ id: c.id, teamId: c.fromTeamId, playerId: c.targetProspectId, draftYear })),
            ...draftCallLog.filter(e => e.draftYear === draftYear),
          ],
        });
      },

      declineDraftCall: (callId) => {
        set({ draftCallLog: (get().draftCallLog ?? []).map(e => (e.id === callId ? { ...e, declined: true } : e)) });
      },

      acceptDraftCall: (call, terms) => {
        const before = get();
        const slotPickId = call.take.pickIds[0];
        const slot = (before.draftPickOrder?.length ?? 0) - before.draftOrder.length;
        if (before.phase !== 'draft' || before.draftOrder[0] !== before.userTeamId || before.draftPickOrder?.[slot] !== slotPickId) {
          return { success: false, reason: 'That pick is no longer on the clock' };
        }
        const offer = terms ?? draftCallOffer(call);
        const result = before.executeTrade(
          offer.sendPlayerIds, offer.sendPickIds, offer.receivePlayerIds, offer.receivePickIds,
          offer.counterpartTeamId, withinCallersOffer(call, offer),
        );
        if (!result.success || !offer.sendPickIds.includes(slotPickId)) return result;
        const after = get();
        const caller = after.teams.find(t => t.id === offer.counterpartTeamId);
        const user = after.teams.find(t => t.id === after.userTeamId);
        set({
          newsItems: [...after.newsItems, makeNews({
            season: after.season, week: after.week, type: 'trade', teamId: offer.counterpartTeamId,
            headline: `${caller?.city} ${caller?.name} trade up to #${slot + 1} with ${user?.city} ${user?.name}.`,
            isUserTeam: true,
          })],
        });
        // The caller is now on the clock, and this is who they came up for.
        if (after.draftOrder[0] === offer.counterpartTeamId && after.freeAgents.includes(call.targetProspectId)) {
          get().draftPlayer(call.targetProspectId);
        }
        return result;
      },

      dismissHofClass: () => {
        if (get().pendingHofClass != null) set({ pendingHofClass: null });
      },

      dismissFarewell: (playerId: string) => {
        const pending = get().pendingFarewells ?? [];
        if (pending.includes(playerId)) set({ pendingFarewells: pending.filter(id => id !== playerId) });
      },

      setPlayerJerseyNumber: (playerId: string, jerseyNumber: number): string => {
        if (!Number.isInteger(jerseyNumber) || jerseyNumber < 0 || jerseyNumber > 99) {
          return 'Jersey number must be a whole number between 0 and 99.';
        }
        const state = get();
        const player = state.players.find(p => p.id === playerId);
        if (!player) return 'Player not found.';
        // Honor team-level jersey retirements when present — block if the
        // number is retired on the player's current team.
        if (player.teamId) {
          const team = state.teams.find(t => t.id === player.teamId);
          const retired = (team?.retiredNumbers ?? []).some(r => r.number === jerseyNumber);
          if (retired) return `#${jerseyNumber} is retired by the ${team?.city ?? ''} ${team?.name ?? ''}.`;
        }
        // Collision check (same team, different player). Warn but allow:
        // jersey collisions are real-world rare events; this surface lets
        // the user override consciously. UI surfaces the warning text.
        let warn = '';
        if (player.teamId) {
          const collision = state.players.find(p =>
            p.id !== playerId && p.teamId === player.teamId && p.jerseyNumber === jerseyNumber);
          if (collision) {
            warn = `warn:#${jerseyNumber} is also worn by ${collision.firstName} ${collision.lastName}.`;
          }
        }
        set({
          players: state.players.map(p =>
            p.id === playerId ? { ...p, jerseyNumber } : p),
        });
        return warn;
      },

      togglePlayingThroughInjury: (playerId: string) => {
        const state = get();
        const player = state.players.find(p => p.id === playerId);
        if (!player || player.teamId !== state.userTeamId) return;
        // Only allowed on user's team, for injured players with ≤3 weeks left,
        // and not on IR (IR and play-through are mutually exclusive).
        if (player.onIR) return;
        const currentlyOn = !!player.playingThroughInjury;
        if (!currentlyOn) {
          if (!player.injury || player.injury.weeksLeft <= 0 || player.injury.weeksLeft > 3) return;
        }
        set({
          players: state.players.map(p =>
            p.id === playerId ? { ...p, playingThroughInjury: !currentlyOn } : p,
          ),
        });
      },

      extendPlayer: (playerId: string, salary: number, years: number) => {
        const state = get();
        const player = state.players.find(p => p.id === playerId);
        // milkytoad 5/15: each early-return now carries a reason string so
        // the UI can surface why the Extend button "did nothing". The 3-per-
        // season cap (CONTRACT_EXTENSIONS.md §Limits) is intentional —
        // prevents extending the entire roster in one offseason — but the
        // prior silent-false return left the user staring at a no-op button.
        if (!player) return { success: false, reason: 'Player not found.' };
        if (player.teamId !== state.userTeamId) return { success: false, reason: 'Cannot extend players on other teams.' };

        // Eligibility checks
        if (player.contract.yearsLeft < 1) return { success: false, reason: 'Contract expires this season — use the re-signing window instead.' };
        if (player.holdout) return { success: false, reason: 'Player is holding out. Resolve the holdout before extending.' };
        if (player.onIR) return { success: false, reason: 'Player is on IR. Activate from IR before extending.' };
        if ((state.extensionsUsedThisSeason ?? 0) >= 3) return { success: false, reason: 'You have used all 3 extensions this offseason. Cap resets next offseason.' };
        if (player.lastRestructuredSeason === state.season) return { success: false, reason: 'Player was already extended or restructured this season.' };

        const userTeam = state.teams.find(t => t.id === state.userTeamId);
        if (!userTeam) return { success: false, reason: 'User team not found.' };
        // He signs for about his asking price — never the 70%-of-market the old dialog allowed. The floor sits 10%
        // under the ask so a deal the player card's negotiation agreed to (it accepts at 95% of an ask that a happy
        // player shades 5% lower) still goes through; the roster dialog starts at the full ask.
        const ask = computeExtensionAskingSalary(player, userTeam, capInflationFactor(userTeam.salaryCap), state.season);
        const floor = Math.round(ask.salary * 0.90 * 10) / 10;
        if (salary < floor) {
          return { success: false, reason: `${player.firstName} ${player.lastName} won't extend for less than $${floor}M/yr.` };
        }

        const oldContract = player.contract;
        const oldCapHit = getCapHit(oldContract);

        // Calculate unamortized bonus from any prior restructures (becomes dead cap)
        const unamortizedBonus = getUnamortizedBonus(oldContract);
        const deadCapAmount = Math.round(unamortizedBonus * 10) / 10;

        // Splice the extension onto the tail of the existing contract instead
        // of overwriting it. A player with 2 yrs / $10M left who extends for
        // 3 yrs / $15M should end up at 5 yrs (2 at $10M, then 3 at $15M),
        // not be rewound to a fresh 3-year deal.
        const oldYearsLeft = oldContract.yearsLeft;
        const totalYears = oldYearsLeft + years;
        const extensionGuaranteed = generateGuaranteed(salary, years);
        const combinedGuaranteed = Math.round(((oldContract.guaranteed ?? 0) + extensionGuaranteed) * 10) / 10;

        // Build per-year breakdown. If the existing contract already has a
        // contractYears array (restructured before), preserve those exact
        // years; otherwise materialize them from oldContract.salary.
        const existingYears: import('@/types').ContractYear[] = (oldContract.contractYears ?? [])
          .filter(y => !y.isVoidYear)
          .slice(0, oldYearsLeft);
        const materializedOldYears: import('@/types').ContractYear[] = existingYears.length === oldYearsLeft
          ? existingYears
          : Array.from({ length: oldYearsLeft }, () => ({
              baseSalary: oldContract.salary,
              proratedBonus: 0,
              isVoidYear: false,
            }));
        const extensionYears: import('@/types').ContractYear[] = Array.from({ length: years }, () => ({
          baseSalary: salary,
          proratedBonus: 0,
          isVoidYear: false,
        }));
        const newContract: import('@/types').Contract = {
          salary: oldContract.salary, // current-year cap hit stays the same
          yearsLeft: totalYears,
          guaranteed: combinedGuaranteed,
          totalYears,
          contractYears: [...materializedOldYears, ...extensionYears],
        };

        // Dead cap entries from unamortized bonus
        const newDeadCap: DeadCapEntry[] = deadCapAmount > 0
          ? [{
              playerName: `${player.firstName} ${player.lastName}`,
              amount: deadCapAmount,
              yearsLeft: 1,
              source: 'extension' as const,
              season: state.season,
            }]
          : [];

        // Current-year cap hit is unchanged (same year-1 salary), so only
        // dead cap adds to today's payroll. Future-year cap hits are captured
        // in contractYears and will surface on season rollover.
        const payrollDelta = deadCapAmount;
        // oldCapHit kept for audit clarity but not subtracted — old hit is year 1 of the new contract too.
        void oldCapHit;

        const extensionsUsed = state.extensionsUsedThisSeason ?? 0;

        set({
          players: state.players.map(p =>
            p.id === playerId
              ? {
                  ...p,
                  contract: newContract,
                  lastRestructuredSeason: state.season,
                  mood: Math.min(100, (p.mood ?? 70) + 15),
                }
              : p,
          ),
          teams: state.teams.map(t =>
            t.id === state.userTeamId
              ? {
                  ...t,
                  totalPayroll: Math.max(0, t.totalPayroll + payrollDelta),
                  deadCap: [...(t.deadCap ?? []), ...newDeadCap],
                }
              : t,
          ),
          extensionsUsedThisSeason: extensionsUsed + 1,
          newsItems: [...state.newsItems, makeNews({
            season: state.season, week: state.week, type: 'signing',
            teamId: state.userTeamId, playerIds: [playerId],
            headline: `${player.firstName} ${player.lastName} added a ${years}-year, $${salary}M/yr extension on top of ${oldYearsLeft} remaining year${oldYearsLeft !== 1 ? 's' : ''} with the ${userTeam.city} ${userTeam.name}.${deadCapAmount > 0 ? ` ($${deadCapAmount}M dead cap from prior restructure)` : ''}`,
            isUserTeam: true,
          })],
        });

        return { success: true };
      },

      // PRD-04: Execute a trade
      executeTrade: (
        offeredPlayerIds,
        offeredPickIds,
        receivedPlayerIds,
        receivedPickIds,
        counterpartTeamId,
        skipValueCheck,
        forceGodMode,
      ) => {
        const state = get();
        // The checks (deadline, playoffs, teams, used picks, value, cap, roster
        // integrity) live in evaluateTradeOffer so a GM call can judge an offer
        // without making it. Same order, same reasons as before the move.
        const verdict = evaluateTradeOffer(
          state,
          {
            counterpartTeamId,
            sendPlayerIds: offeredPlayerIds,
            sendPickIds: offeredPickIds,
            receivePlayerIds: receivedPlayerIds,
            receivePickIds: receivedPickIds,
          },
          { skipValueCheck, forceGodMode },
        );
        if (!verdict.ok) return { success: false, reason: verdict.reason };

        const userTeam = state.teams.find(t => t.id === state.userTeamId)!;
        const aiTeam = state.teams.find(t => t.id === counterpartTeamId)!;

        // Big Moments: grade the trade from the user's side, before anything moves.
        const gradeReveal = buildTradeGradeReveal(state, {
          sendPlayerIds: offeredPlayerIds,
          sendPickIds: offeredPickIds,
          receivePlayerIds: receivedPlayerIds,
          receivePickIds: receivedPickIds,
          counterpartTeamId,
        });

        // Execute the trade
        const offeredPlayerIdsSet = new Set(offeredPlayerIds);
        const receivedPlayerIdsSet = new Set(receivedPlayerIds);
        const offeredPickIdsSet = new Set(offeredPickIds);
        const receivedPickIdsSet = new Set(receivedPickIds);

        // Calculate dead money from restructured players being traded away
        // When trading a restructured player, the sending team eats the unamortized bonus as dead cap
        const userDeadCapEntries: DeadCapEntry[] = [];
        const aiDeadCapEntries: DeadCapEntry[] = [];

        // Dead cap for players user is sending out
        for (const id of offeredPlayerIds) {
          const p = state.players.find(pl => pl.id === id);
          if (p && p.contract.contractYears) {
            const bonus = getUnamortizedBonus(p.contract);
            if (bonus > 0) {
              userDeadCapEntries.push({
                playerName: `${p.firstName} ${p.lastName}`,
                amount: Math.round(bonus * 10) / 10,
                yearsLeft: 1,
                source: 'trade',
                season: state.season,
              });
            }
          }
        }

        // Dead cap for players AI is sending out
        for (const id of receivedPlayerIds) {
          const p = state.players.find(pl => pl.id === id);
          if (p && p.contract.contractYears) {
            const bonus = getUnamortizedBonus(p.contract);
            if (bonus > 0) {
              aiDeadCapEntries.push({
                playerName: `${p.firstName} ${p.lastName}`,
                amount: Math.round(bonus * 10) / 10,
                yearsLeft: 1,
                source: 'trade',
                season: state.season,
              });
            }
          }
        }

        // He joins the new team's active roster, so the old team's IR stint ends
        // (his injury does not). Left set, it would keep him out all season.
        const offIR = { onIR: false, irPlacedWeek: undefined };
        // Strip prorated bonus from traded players (receiving team gets base salary only)
        const updatedPlayers = state.players.map(p => {
          if (offeredPlayerIdsSet.has(p.id)) {
            const cleanContract = p.contract.contractYears
              ? {
                  ...p.contract,
                  salary: p.contract.contractYears[0].baseSalary,
                  contractYears: p.contract.contractYears.filter(y => !y.isVoidYear).map(y => ({
                    ...y, proratedBonus: 0,
                  })),
                  yearsLeft: p.contract.contractYears.filter(y => !y.isVoidYear).length,
                  voidYears: 0,
                  restructureHistory: undefined,
                }
              : p.contract;
            return { ...p, teamId: counterpartTeamId, ...offIR, acquiredVia: 'trade' as const, acquiredSeason: state.season, contract: cleanContract, jerseyNumber: pickJerseyFor(p.position, counterpartTeamId, state.players, state.teams, p.jerseyNumber) };
          }
          if (receivedPlayerIdsSet.has(p.id)) {
            const cleanContract = p.contract.contractYears
              ? {
                  ...p.contract,
                  salary: p.contract.contractYears[0].baseSalary,
                  contractYears: p.contract.contractYears.filter(y => !y.isVoidYear).map(y => ({
                    ...y, proratedBonus: 0,
                  })),
                  yearsLeft: p.contract.contractYears.filter(y => !y.isVoidYear).length,
                  voidYears: 0,
                  restructureHistory: undefined,
                }
              : p.contract;
            return { ...p, teamId: state.userTeamId, ...offIR, acquiredVia: 'trade' as const, acquiredSeason: state.season, contract: cleanContract, jerseyNumber: pickJerseyFor(p.position, state.userTeamId, state.players, state.teams, p.jerseyNumber) };
          }
          return p;
        });

        const offeredSalary = offeredPlayerIds.reduce((sum, id) => {
          const p = state.players.find(pl => pl.id === id);
          return sum + (p?.contract.salary ?? 0);
        }, 0);
        const receivedSalary = receivedPlayerIds.reduce((sum, id) => {
          const p = state.players.find(pl => pl.id === id);
          return sum + (p?.contract.salary ?? 0);
        }, 0);

        // What each side sheds: nothing for practice-squad and IR players, who
        // were never on its payroll. They do count for the team that gets them.
        const userSheds = salaryOnBooks(userTeam, state.players, offeredPlayerIds);
        const aiSheds = salaryOnBooks(aiTeam, state.players, receivedPlayerIds);

        // Calculate dead money impact on payroll
        const userDeadCapTotal = userDeadCapEntries.reduce((s, e) => s + e.amount, 0);
        const aiDeadCapTotal = aiDeadCapEntries.reduce((s, e) => s + e.amount, 0);

        const updatedTeams = state.teams.map(t => {
          if (t.id === state.userTeamId) {
            const newRoster = [
              ...t.roster.filter(id => !offeredPlayerIdsSet.has(id)),
              ...receivedPlayerIds,
            ];
            const newPicks = [
              ...t.draftPicks.filter(pk => !offeredPickIdsSet.has(pk.id)),
              ...aiTeam.draftPicks.filter(pk => receivedPickIdsSet.has(pk.id)).map(pk => ({
                ...pk, ownerTeamId: state.userTeamId,
              })),
            ];
            // Rebuild depth chart for user team
            const allPlayers = updatedPlayers.filter(p => newRoster.includes(p.id));
            return {
              ...t,
              roster: newRoster,
              // A traded-away player must also leave this team's practice squad,
              // or they linger as a ghost PS entry that can't be cut (mirrors the
              // releasePlayer prune). Harmless no-op for active-roster players.
              practiceSquad: (t.practiceSquad ?? []).filter(id => !offeredPlayerIdsSet.has(id)),
              injuredReserve: (t.injuredReserve ?? []).filter(id => !offeredPlayerIdsSet.has(id)),
              draftPicks: newPicks,
              totalPayroll: t.totalPayroll - userSheds + receivedSalary + userDeadCapTotal,
              // Rebuilt by overall, keeping anyone lined up away from his listed position there.
              depthChart: carryDepthMoves(t.depthChart, buildDefaultDepthChart(allPlayers), allPlayers),
              deadCap: [...(t.deadCap ?? []), ...userDeadCapEntries],
            };
          }
          if (t.id === counterpartTeamId) {
            const newRoster = [
              ...t.roster.filter(id => !receivedPlayerIdsSet.has(id)),
              ...offeredPlayerIds,
            ];
            const newPicks = [
              ...t.draftPicks.filter(pk => !receivedPickIdsSet.has(pk.id)),
              ...userTeam.draftPicks.filter(pk => offeredPickIdsSet.has(pk.id)).map(pk => ({
                ...pk, ownerTeamId: counterpartTeamId,
              })),
            ];
            return {
              ...t,
              roster: newRoster,
              // Same prune on the counterpart side for players it sends away.
              practiceSquad: (t.practiceSquad ?? []).filter(id => !receivedPlayerIdsSet.has(id)),
              injuredReserve: (t.injuredReserve ?? []).filter(id => !receivedPlayerIdsSet.has(id)),
              draftPicks: newPicks,
              totalPayroll: t.totalPayroll - aiSheds + offeredSalary + aiDeadCapTotal,
              deadCap: [...(t.deadCap ?? []), ...aiDeadCapEntries],
            };
          }
          return t;
        });

        const tradeNews = makeNews({
          season: state.season,
          week: state.week,
          type: 'trade',
          teamId: state.userTeamId,
          playerIds: [...offeredPlayerIds, ...receivedPlayerIds],
          headline: `Trade: You send ${offeredPlayerIds.length > 0 ? offeredPlayerIds.map(id => state.players.find(p => p.id === id)?.lastName ?? '?').join(', ') : 'picks'} to ${aiTeam.abbreviation} for ${receivedPlayerIds.length > 0 ? receivedPlayerIds.map(id => state.players.find(p => p.id === id)?.lastName ?? '?').join(', ') : 'picks'}.`,
          isUserTeam: true,
        });

        // During draft phase, re-derive draftOrder from the canonical draftPickOrder.
        // The pick.id sequence stays constant — we just look up each pick's
        // current owner from updatedTeams. This preserves the original NFL mock
        // draft order (or any custom slotting) without re-sorting by win-pct.
        let updatedDraftOrder = state.draftOrder;
        if (state.phase === 'draft' && (offeredPickIds.length > 0 || receivedPickIds.length > 0)) {
          if (state.draftPickOrder) {
            const pickOwnerById = new Map<string, string>();
            for (const t of updatedTeams) {
              for (const pk of t.draftPicks) {
                pickOwnerById.set(pk.id, pk.ownerTeamId);
              }
            }
            const picksAlreadyMade = state.draftPickOrder.length - state.draftOrder.length;
            updatedDraftOrder = state.draftPickOrder
              .slice(picksAlreadyMade)
              .map(pid => pickOwnerById.get(pid))
              .filter((tid): tid is string => !!tid);
          } else {
            // Legacy save fallback (pre-draftPickOrder): sort remaining picks
            // by (round, originalTeamId's win-pct slot). Imperfect for NFL mock
            // round 1 ordering, but better than letting draftOrder go stale.
            const sortedTeamsByRecord = [...state.teams].sort((a, b) => {
              const aWp = a.record.wins + a.record.losses > 0 ? a.record.wins / (a.record.wins + a.record.losses) : 0.5;
              const bWp = b.record.wins + b.record.losses > 0 ? b.record.wins / (b.record.wins + b.record.losses) : 0.5;
              return aWp - bWp;
            });
            const teamWinPctIndex = new Map(sortedTeamsByRecord.map((t, i) => [t.id, i]));
            const allPicksThisYear = updatedTeams.flatMap(t =>
              t.draftPicks.filter(pk => pk.year === state.season),
            );
            allPicksThisYear.sort((a, b) => {
              if (a.round !== b.round) return a.round - b.round;
              return (teamWinPctIndex.get(a.originalTeamId) ?? 16) - (teamWinPctIndex.get(b.originalTeamId) ?? 16);
            });
            const picksAlreadyMade = state.teams.length * 7 - state.draftOrder.length;
            updatedDraftOrder = allPicksThisYear.map(pk => pk.ownerTeamId).slice(picksAlreadyMade);
          }
        }

        // Approval impact for trading star players
        const tradedStars = [...offeredPlayerIds, ...receivedPlayerIds]
          .map(id => state.players.find(p => p.id === id))
          .filter((p): p is Player => !!p && p.ratings.overall >= 70);
        let finalTeams = updatedTeams;
        for (const star of tradedStars) {
          const isAcquiring = receivedPlayerIds.includes(star.id);
          const moveType = isAcquiring ? 'trade_for_star' : 'trade_away_star';
          finalTeams = finalTeams.map(t => {
            if (t.id !== state.userTeamId) return t;
            const approval = t.approval ?? defaultApproval();
            return { ...t, approval: updateApprovalForMove(approval, moveType as 'trade_for_star' | 'trade_away_star') };
          });
        }

        // During the re-signing phase, keep the queue in lockstep with the
        // post-trade roster. Two updates:
        //
        //   (1) Prune any offered (now-traded-away) player from the queue.
        //       bitter__pill 5/16 reported that a player traded mid-resigning
        //       still appeared in /re-sign, the offer button no-opped (silently
        //       fails the teamId guard added below), and the cap was debited
        //       optimistically. Pruning here is the primary fix.
        //
        //   (2) Add newly-acquired expiring players so the user gets a chance
        //       to re-sign them before FA — original behavior, unchanged.
        let updatedResigningPlayers = state.resigningPlayers;
        if (state.phase === 'resigning') {
          updatedResigningPlayers = updatedResigningPlayers.filter(
            e => !offeredPlayerIdsSet.has(e.playerId),
          );
          const newExpiringPlayers = receivedPlayerIds
            .map(id => updatedPlayers.find(p => p.id === id))
            .filter((p): p is Player => !!p && p.contract.yearsLeft <= 1 && !p.retired);
          if (newExpiringPlayers.length > 0) {
            const userTeamForResign = finalTeams.find(t => t.id === state.userTeamId);
            const newEntries = newExpiringPlayers
              .filter(p => !updatedResigningPlayers.some(e => e.playerId === p.id))
              .map(p => {
                const roster = updatedPlayers.filter(rp => rp.teamId === userTeamForResign!.id && !rp.retired);
                return computeResigningEntry(p, userTeamForResign!, roster, state.season);
              });
            updatedResigningPlayers = [...updatedResigningPlayers, ...newEntries];
          }
        }

        set({
          players: updatedPlayers,
          teams: finalTeams,
          draftOrder: updatedDraftOrder,
          resigningPlayers: updatedResigningPlayers,
          newsItems: [...state.newsItems, tradeNews],
        });

        // A forced (God Mode) trade is the commissioner's doing, not a deal to grade.
        if (!forceGodMode && !state.isSpectator && (state.leagueSettings?.celebrations ?? 'on') !== 'off') {
          useTradeReveal.getState().show(gradeReveal);
        }

        return { success: true };
      },

      // "What makes this work?" on the trades page. suggestCounter values the
      // user's assets the way the evaluator does (through the AI team's
      // positional need) and checks its package with it, so the AI accepts
      // every counter it fills in. It also keeps the package close to the ask:
      // the builder this replaced added the user's best pick first and could
      // hand back a first-rounder for a backup (median 27x the ask's value).
      generateCounterOffer: (receivedPlayerIds, receivedPickIds, counterpartTeamId) =>
        suggestCounter(get(), { counterpartTeamId, receivePlayerIds: receivedPlayerIds, receivePickIds: receivedPickIds }),

      respondToTradeProposal: (proposalId: string, accept: boolean) => {
        const state = get();
        const proposal = state.tradeProposals.find(p => p.id === proposalId);
        if (!proposal || proposal.status !== 'pending') return false;

        // Guard: verify requested players still on user team
        const requestedPlayersValid = proposal.requestedPlayerIds.every(pid => {
          const p = state.players.find(pl => pl.id === pid);
          return p && p.teamId === state.userTeamId;
        });
        if (!requestedPlayersValid) {
          set({
            tradeProposals: state.tradeProposals.map(p =>
              p.id === proposalId ? { ...p, status: 'rejected' } : p,
            ),
          });
          return false;
        }

        if (!accept) {
          set({
            tradeProposals: state.tradeProposals.map(p =>
              p.id === proposalId ? { ...p, status: 'rejected' } : p,
            ),
          });
          return true;
        }

        // In the proposal, "offered" = what AI offers to user, "requested" = what AI wants from user.
        // executeTrade expects (userOfferedPlayers, userOfferedPicks, userReceivedPlayers, userReceivedPicks, counterpart).
        // So: user is offering the "requested" players and receiving the "offered" players.
        // skipValueCheck=true because the AI already approved this trade when it proposed it.
        const tradeResult = get().executeTrade(
          proposal.requestedPlayerIds,
          proposal.requestedPickIds,
          proposal.offeredPlayerIds,
          proposal.offeredPickIds,
          proposal.proposingTeamId,
          true, // skip AI value check — AI already proposed this
        );

        // Only mark as accepted/rejected if the trade succeeded or was explicitly rejected
        // If it failed (e.g. cap issue), keep it pending so user can try again
        if (tradeResult.success) {
          set({
            tradeProposals: state.tradeProposals.map(p =>
              p.id === proposalId ? { ...p, status: 'accepted' } : p,
            ),
          });
        }
        // If trade failed, proposal stays 'pending' — user can adjust roster and retry

        return tradeResult.success;
      },

      rejectAllTradeProposals: () => {
        const state = get();
        set({
          tradeProposals: state.tradeProposals.map(p =>
            p.status === 'pending' ? { ...p, status: 'rejected' as const } : p,
          ),
        });
      },

      solicitTradingBlockProposals: (blockedPlayerIds: string[], blockedPickIds: string[], seekPositions: Position[], seekDraftPicks?: boolean) => {
        const state = get();
        // Block during playoffs and past in-season trade deadline
        const blockDl = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).tradeDeadlineWeek;
        if (state.phase === 'playoffs') return;
        if (state.phase === 'regular' && state.week > blockDl + 1) return;

        const blockedPlayers = blockedPlayerIds
          .map(id => state.players.find(p => p.id === id))
          .filter((p): p is Player => !!p && p.teamId === state.userTeamId);
        const userTeam = state.teams.find(t => t.id === state.userTeamId);
        const blockedPicks = blockedPickIds
          .map(id => userTeam?.draftPicks.find(pk => pk.id === id))
          .filter((pk): pk is DraftPick => !!pk);

        if (blockedPlayers.length === 0 && blockedPicks.length === 0) return;

        // Picks are valued by their real slot once the draft order is set (the same
        // number the trade screen shows), and by the standings estimate otherwise.
        const pickValueOf = (pk: DraftPick) => pickTradeValue(pk, state.teams, state.draftPickOrder);
        const totalBlockedValue = blockedPlayers.reduce((s, p) => s + playerTradeValue(p), 0)
          + blockedPicks.reduce((s, pk) => s + pickValueOf(pk), 0);

        if (totalBlockedValue < 10) return;

        const blockedPositions = new Set(blockedPlayers.map(p => p.position));
        const seekPosSet = new Set(seekPositions);
        const hasPosPreference = seekPosSet.size > 0;
        const proposals: TradeProposal[] = [];

        const aiTeams = state.teams.filter(t => t.id !== state.userTeamId);
        const shuffledTeams = [...aiTeams].sort(() => Math.random() - 0.5);

        for (const aiTeam of shuffledTeams) {
          if (proposals.length >= 8) break; // cap at 8 proposals

          const aiRoster = state.players.filter(p => p.teamId === aiTeam.id && !p.retired && !p.injury);

          // Interest check: 70% of teams consider it (higher than before for more variety)
          if (Math.random() > 0.70) continue;

          const offeredPlayerIds: string[] = [];
          const offeredPickIds: string[] = [];
          let offeredValue = 0;
          // What this team will pay. The ceiling used to be 2.0x the value coming
          // back, and the offer is built from the team's most valuable asset down,
          // so it led with the best thing it had under double: pick #10 straight
          // up for pick #20, about twice its value (gucci flipflops, #general). Each team
          // now has its own price between 97% and 108% of what it is getting, and
          // stops adding once it is within 10% of that price.
          const hardCeiling = totalBlockedValue * (0.97 + Math.random() * 0.11);
          const targetMin = hardCeiling * 0.90;

          const aiPicks = aiTeam.draftPicks
            .filter(pk => pk.year >= state.season && !isDraftPickSpent(pk, state))
            .sort((a, b) => pickValueOf(b) - pickValueOf(a));

          // ── Build offer based on what user WANTS ──

          // Step 1: If user wants draft picks, lead with picks
          if (seekDraftPicks) {
            for (const pk of aiPicks) {
              if (offeredValue >= targetMin) break;
              const pv = pickValueOf(pk);
              if (offeredValue + pv > hardCeiling) continue;
              offeredPickIds.push(pk.id);
              offeredValue += pv;
            }
          }

          // AI protection: never offer franchise-caliber players unless the incoming
          // value is truly elite (e.g. multiple 1sts or a superstar in return).
          // A single 1st round pick (1000 value) shouldn't land a 90+ OVR star.
          const aiCanOffer = (p: Player) => {
            const pv = playerTradeValue(p);
            // Top-3 on roster by OVR are protected — won't trade unless incoming value
            // is at least 80% of their individual trade value
            const sorted = [...aiRoster].sort((a, b) => b.ratings.overall - a.ratings.overall);
            const isTop3 = sorted.slice(0, 3).some(s => s.id === p.id);
            if (isTop3 && totalBlockedValue < pv * 0.8) return false;
            // Never offer 85+ OVR players for less than their full value
            if (p.ratings.overall >= 85 && totalBlockedValue < pv * 0.7) return false;
            // Don't offer a player worth more than this team's price
            if (pv > hardCeiling) return false;
            return true;
          };

          // Step 2: If user specified positions, offer ONLY those positions
          if (hasPosPreference) {
            const seekCandidates = aiRoster
              .filter(p => seekPosSet.has(p.position) && aiCanOffer(p))
              .sort((a, b) => b.ratings.overall - a.ratings.overall);

            for (const candidate of seekCandidates) {
              if (offeredValue >= targetMin) break;
              const v = playerTradeValue(candidate);
              if (offeredValue + v > hardCeiling) continue;
              offeredPlayerIds.push(candidate.id);
              offeredValue += v;
            }

            // If user specified positions, don't fall back to random positions —
            // skip this team if they can't provide what user wants
            if (offeredPlayerIds.length === 0 && !seekDraftPicks) continue;
          }

          // Step 3: If no preferences specified (or picks-only preference already filled),
          // use general candidates to fill remaining value
          if (!hasPosPreference && !seekDraftPicks) {
            const allCandidates = aiRoster
              .filter(p => !blockedPositions.has(p.position) && aiCanOffer(p))
              .sort((a, b) => b.ratings.overall - a.ratings.overall);

            for (const candidate of allCandidates) {
              if (offeredValue >= targetMin) break;
              if (offeredPlayerIds.includes(candidate.id)) continue;
              const v = playerTradeValue(candidate);
              if (offeredValue + v > hardCeiling) continue;
              offeredPlayerIds.push(candidate.id);
              offeredValue += v;
            }
          }

          // Step 4: Supplement with picks if value still short (and user didn't exclude them)
          if (offeredValue < targetMin && !seekDraftPicks) {
            for (const pk of aiPicks) {
              if (offeredValue >= targetMin) break;
              const pv = pickValueOf(pk);
              if (offeredValue + pv > hardCeiling) continue;
              offeredPickIds.push(pk.id);
              offeredValue += pv;
            }
          }

          // A team that cannot get to 60% of the asking value says nothing. (A team
          // whose own first-rounder is too good to give up used to lead with it;
          // now all it has left is a second and a third, which is not an offer.)
          if (offeredValue < totalBlockedValue * 0.6) continue;
          if (offeredPlayerIds.length === 0 && offeredPickIds.length === 0) continue;
          if (offeredValue > hardCeiling) continue;

          const ratio = offeredValue / Math.max(1, totalBlockedValue);
          const valueAssessment: TradeProposal['valueAssessment'] =
            ratio > 1.05 ? 'lopsided-you-win' :
            ratio >= 0.95 ? 'fair' : 'lopsided-they-win';

          proposals.push({
            id: uuid(),
            season: state.season,
            week: state.week,
            proposingTeamId: aiTeam.id,
            offeredPlayerIds,
            offeredPickIds,
            requestedPlayerIds: blockedPlayerIds,
            requestedPickIds: blockedPickIds,
            status: 'pending',
            valueAssessment,
          });
        }

        // Clear old pending proposals from trading block and add new ones
        const existingNonPending = state.tradeProposals.filter(p => p.status !== 'pending');
        set({ tradeProposals: [...existingNonPending, ...proposals] });
      },

      // PRD-07: Set scouting level
      setScoutingLevel: (level: 0 | 1 | 2) => {
        const state = get();
        // Recompute scouting data at the new level
        const prospects = state.freeAgents
          .map(id => state.players.find(p => p.id === id))
          .filter((p): p is Player => !!p);
        const newScoutingData = computeScoutingData(prospects, level);
        // Preserve deep-scouted entries (don't overwrite them)
        const merged = { ...newScoutingData };
        for (const [pid, existing] of Object.entries(state.draftScoutingData)) {
          if (existing.deepScouted) {
            merged[pid] = existing; // keep deep-scouted as-is
          }
        }
        set({ scoutingLevel: level, draftScoutingData: merged });
      },

      // Scout a prospect — costs 1 scout point, narrows OVR range to ±2 and unlocks evaluation
      deepScoutPlayer: (playerId: string) => {
        const state = get();
        const scoutData = state.draftScoutingData[playerId];
        if (!scoutData || scoutData.deepScouted) return;

        const deepScoutedCount = Object.values(state.draftScoutingData).filter(d => d.deepScouted).length;
        if (deepScoutedCount >= 15) return; // hard cap at 15 scouts

        // Narrow the error to ±2 and re-center scoutedOvr closer to true OVR
        const player = state.players.find(p => p.id === playerId);
        const trueOvr = player?.ratings.overall ?? scoutData.scoutedOvr;
        // Scout estimate: within ±2 of true OVR with deterministic noise
        const seed = seedFromId(playerId, 88);
        const noise = (seed % 5) - 2; // -2 to +2
        const scoutedOvr = Math.max(20, Math.min(99, trueOvr + noise));

        set({
          draftScoutingData: {
            ...state.draftScoutingData,
            [playerId]: { ...scoutData, deepScouted: true, error: 2, scoutedOvr },
          },
        });
      },

      // Full scout — generates all tier data in one action for 1 scout point.
      // Returns false if the prospect is already scouted OR if the user is
      // out of points (UI should disable the button when scoutPoints === 0).
      scoutPlayer: (playerId: string) => {
        const state = get();
        const ss = migrateScoutingState(state.scoutingState);
        if (ss.scoutPoints < 1) return false;
        if (ss.filmReviews[playerId]) return false; // already scouted
        const player = state.players.find(p => p.id === playerId);
        if (!player) return false;

        // Temporarily inflate points so the per-tier sub-actions don't
        // each try to deduct (they'd 4x-deduct otherwise — 1 + 3 + 5 = 9).
        // We restore to (savedPoints - 1) at the end so the net cost is 1.
        const savedPoints = ss.scoutPoints;
        set({ scoutingState: { ...ss, scoutPoints: 100 } });

        // Generate all three tiers
        get().filmReviewPlayer(playerId);
        get().inPersonEvalPlayer(playerId);
        get().fullEvalPlayer(playerId);

        // Net cost: 1 scout point.
        const finalSs = get().scoutingState!;
        set({ scoutingState: { ...finalSs, scoutPoints: Math.max(0, savedPoints - 1) } });

        // Also mark as deep-scouted in legacy system
        const scoutData = state.draftScoutingData[playerId];
        if (scoutData && !scoutData.deepScouted) {
          const seed = seedFromId(playerId, 88);
          const noise = (seed % 5) - 2;
          set({
            draftScoutingData: {
              ...get().draftScoutingData,
              [playerId]: { ...scoutData, deepScouted: true, error: 2, scoutedOvr: Math.max(20, Math.min(99, player.ratings.overall + noise)) },
            },
          });
        }
        trackFeature('scouting', { points_left: Math.max(0, savedPoints - 1) });
        return true;
      },

      // Tier 1: Film Review (free if called after scoutPlayer) — OVR range ±6, strength/weakness, projection tier, potential hint, blurb
      filmReviewPlayer: (playerId: string) => {
        const state = get();
        const ss = migrateScoutingState(state.scoutingState);
        // Scout-points gate removed in the binary-tier refactor — premium
        // entitlement is now enforced at the UI layer via hasScouting.
        if (ss.filmReviews[playerId]) return false;
        const player = state.players.find(p => p.id === playerId);
        if (!player) return false;

        const POS_KEYS: Record<string, string[]> = {
          QB: ['throwing', 'carrying', 'blocking'], RB: ['carrying', 'catching', 'blocking'],
          WR: ['catching', 'carrying', 'blocking'], TE: ['catching', 'blocking', 'carrying'],
          OL: ['blocking', 'tackling', 'carrying'], DL: ['passRush', 'tackling', 'blocking'],
          LB: ['tackling', 'coverage', 'passRush'], CB: ['coverage', 'tackling', 'catching'],
          S: ['coverage', 'tackling', 'catching'], K: ['kicking', 'blocking'], P: ['kicking', 'blocking'],
        };
        const keys = POS_KEYS[player.position] ?? ['tackling', 'coverage', 'blocking'];
        const bestKey = keys.reduce((best, k) => (player.ratings[k as keyof typeof player.ratings] ?? 0) > (player.ratings[best as keyof typeof player.ratings] ?? 0) ? k : best, keys[0]);
        const worstKey = keys.reduce((worst, k) => (player.ratings[k as keyof typeof player.ratings] ?? 0) < (player.ratings[worst as keyof typeof player.ratings] ?? 0) ? k : worst, keys[0]);

        const STRENGTH_NOTES: Record<string, string> = { throwing: 'Elite arm talent', carrying: 'Natural ball carrier', catching: 'Sure hands', coverage: 'Lockdown coverage skills', passRush: 'Explosive first step', blocking: 'Mauler in the trenches', tackling: 'Sure tackler', kicking: 'Big leg' };
        const WEAKNESS_NOTES: Record<string, string> = { throwing: 'Accuracy concerns', carrying: 'Ball security issues', catching: 'Inconsistent hands', coverage: 'Struggles in man coverage', passRush: 'Disappears against good tackles', blocking: 'Gets overpowered', tackling: 'Missed tackles', kicking: 'Inconsistent under pressure' };

        const ovr = player.ratings.overall;
        const pot = player.potential;
        const seed = seedFromId(playerId, 77);
        const noise = ((seed % 13) - 6); // -6 to +6
        const projTier = ovr >= 80 ? 'Starter' : ovr >= 70 ? 'Rotational' : ovr >= 60 ? 'Backup' : 'Project';

        const review = {
          ovrRange: { low: Math.max(30, ovr + noise - 6), high: Math.min(99, ovr + noise + 6) },
          strength: STRENGTH_NOTES[bestKey] ?? 'Solid all-around',
          weakness: WEAKNESS_NOTES[worstKey] ?? 'Limited upside',
          projectionTier: projTier as 'Starter' | 'Rotational' | 'Backup' | 'Project',
          potentialHint: (pot >= 80 ? 'high' : pot >= 65 ? 'medium' : 'low') as 'high' | 'medium' | 'low',
          blurb: generateFilmReviewBlurb(player),
        };

        set({
          scoutingState: {
            ...ss,
            scoutPoints: ss.scoutPoints - 1,
            filmReviews: { ...ss.filmReviews, [playerId]: review },
          },
        });
        return true;
      },

      // Tier 2: In-Person Eval (3 points, requires tier 1, cap 8) — tighter OVR ±3, personality, character, bust/boom 50%
      inPersonEvalPlayer: (playerId: string) => {
        const state = get();
        const ss = migrateScoutingState(state.scoutingState);
        // if (ss.scoutPoints < 3) return false; // TODO: re-enable when point limits are added
        if (!ss.filmReviews[playerId]) return false; // requires tier 1
        if (ss.inPersonEvals[playerId]) return false;
        const player = state.players.find(p => p.id === playerId);
        if (!player) return false;

        const ovr = player.ratings.overall;
        const seed = seedFromId(playerId, 99);
        const noise = ((seed % 7) - 3); // -3 to +3
        const profile = player.draftProfile ?? 'normal';
        // In-person eval has a 35% chance to detect bust/boom (was 50%).
        // Even when detected, it's the FULL EVAL that confirms — and full
        // eval is now imprecise too, so the user always carries some risk.
        const detected = Math.random() < 0.35;

        const PERSONALITIES = ['high_character', 'confident', 'reserved', 'red_flag'] as const;
        const personality = profile === 'bust' && Math.random() < 0.4 ? 'red_flag'
          : profile === 'boom' && Math.random() < 0.4 ? 'high_character'
          : PERSONALITIES[Math.floor(Math.random() * PERSONALITIES.length)];

        const CHARACTER_NOTES: Record<string, string> = {
          high_character: 'Coaches rave about his work ethic and leadership.',
          confident: 'Carries himself like a pro. Confident presence.',
          reserved: 'Quiet demeanor. Hard to read but focused.',
          red_flag: 'Some maturity concerns flagged by our staff.',
        };

        // Reveal some position-relevant rating keys
        const POS_KEYS_EVAL: Record<string, string[]> = {
          QB: ['throwing', 'carrying', 'blocking'], RB: ['carrying', 'catching', 'blocking'],
          WR: ['catching', 'carrying', 'blocking'], TE: ['catching', 'blocking', 'carrying'],
          OL: ['blocking', 'tackling', 'carrying'], DL: ['passRush', 'tackling', 'blocking'],
          LB: ['tackling', 'coverage', 'passRush'], CB: ['coverage', 'tackling', 'catching'],
          S: ['coverage', 'tackling', 'catching'], K: ['kicking', 'blocking'], P: ['kicking', 'blocking'],
        };
        const revealedKeys = (POS_KEYS_EVAL[player.position] ?? ['throwing']).slice(0, 2);

        // In-person observation generation (deterministic from seed)
        const spd = player.ratings.speed ?? 50;
        const str = player.ratings.strength ?? 50;
        const agi = player.ratings.agility ?? 50;

        const BODY_TYPES: Record<string, string[]> = {
          QB: [spd >= 70 ? 'Lean, athletic build. Moves like a basketball player in the pocket.' : 'Thick lower half, sturdy frame. Built to absorb hits and stand tall.', str >= 70 ? 'Surprisingly powerful through the core. Shrugs off contact at the line.' : 'Slight frame. Scouts worry about durability over a 17-game season.'],
          RB: [spd >= 75 ? 'Compact, explosive build. Low center of gravity with burst you can see from the stands.' : 'Thick, between-the-tackles frame. Carries his weight well for the position.', str >= 70 ? 'Tree-trunk legs. Defenders bounce off him at the point of contact.' : 'Lean build, more of a finesse runner. Needs to add functional strength.'],
          WR: [spd >= 80 ? 'Long strider with track speed. Passes the eyeball test immediately — elite build for the position.' : agi >= 70 ? 'Quick-twitch athlete. Fluid in and out of breaks, hips are loose.' : 'Solidly built but nothing that jumps off the page physically. Wins with technique.'],
          OL: [str >= 75 ? 'Massive frame, moves well for his size. Feet are quicker than the tape suggests.' : 'Adequate size but scouts flagged he carries some bad weight. Needs to convert to lean muscle.'],
          DL: [spd >= 70 ? 'Explosive first step is even more apparent in person. Long arms, great leverage.' : str >= 75 ? 'Thick, powerful build. Hard to move at the point of attack.' : 'Tweener body type — not quite big enough inside, not quite fast enough outside.'],
          LB: [spd >= 70 ? 'Sideline-to-sideline athlete. Covers ground effortlessly.' : 'Downhill thumper. Built to fill gaps and take on blocks.'],
          CB: [agi >= 75 ? 'Fluid hips, smooth transitions. Passes the eyeball test for coverage ability.' : 'Stiff in transition. Hips are tighter than the tape showed — could be an issue against elite route runners.'],
          S: [spd >= 70 ? 'Rangey athlete. Covers a lot of ground and closes on the ball quickly.' : 'Compact, physical safety. More of a box player than a center-field type.'],
          TE: [str >= 70 ? 'Thick, Y-tight end frame. In-line blocker who can also run seams.' : spd >= 65 ? 'Move tight end build. Matchup weapon but needs to develop as a blocker.' : 'Tweener body. Not quite athletic enough to be a consistent mismatch.'],
          K: ['Smooth delivery, consistent mechanics.'], P: ['Good leg speed and follow-through.'],
        };
        const bodyPool = BODY_TYPES[player.position] ?? ['Adequate build for the position.'];
        const bodyType = bodyPool[seed % bodyPool.length];

        const awareness = player.ratings.awareness ?? 50;
        const IQ_NOTES = awareness >= 80
          ? ['Lit up the whiteboard session. Diagnosed coverages before coaches finished drawing them.', 'Exceptional football IQ. Articulated his reads with the detail of a coach.']
          : awareness >= 65
          ? ['Solid understanding of concepts. Answered questions competently but didn\'t blow anyone away.', 'Adequate processor. Can handle a standard playbook but may struggle with complex pre-snap reads.']
          : ['Struggled in the film room. When asked about specific reads, gave vague, athletic-instinct answers.', 'Processing speed is a concern. Production may have been scheme-dependent rather than IQ-driven.'];
        const footballIQ = IQ_NOTES[seed % IQ_NOTES.length];

        const COMPETE_NOTES = personality === 'high_character'
          ? ['Welcomed every challenge during the workout. When he failed a drill, he immediately asked to run it again.', 'Teammates gravitate toward him. Coaches said he raised the intensity of every drill just by being there.']
          : personality === 'red_flag'
          ? ['Body language flagged during competitive drills. Got visibly frustrated after mistakes and went quiet.', 'Coaches deliberately challenged his opinions during meetings. He got defensive rather than engaging.']
          : personality === 'confident'
          ? ['Carries himself with alpha energy. Talked trash during competitive drills — but backed it up.', 'Stayed composed under pressure. When put in uncomfortable situations, handled it with maturity.']
          : ['Reserved during group activities but competed hard individually. Internalized corrections without pushback.', 'Quiet competitor. Didn\'t say much but his effort never wavered. Let his play speak.'];
        const competitiveness = COMPETE_NOTES[seed % COMPETE_NOTES.length];

        const medicalSeed = (seed * 7) % 100;
        const medicalFlag = medicalSeed < 12
          ? player.age >= 22 ? 'Team doctors flagged range of motion concern in the right shoulder. Needs follow-up imaging.' : 'Mild lateral knee laxity noted during physical. Not a dealbreaker but worth monitoring.'
          : medicalSeed < 20
          ? 'Minor ankle sprain history. Full range of motion, no structural concerns.'
          : null;

        const MOTIVATION_NOTES = [
          'Comes from a football family. Father played college ball. This isn\'t just a job — it\'s identity.',
          'First-generation college student. Football was his way out. The drive is real and deeply personal.',
          'Stable background, supportive family. Mature beyond his years. Low-maintenance personality.',
          'Lost a parent young. Coaches say it gave him a perspective and seriousness beyond his age.',
          'Grew up in a tough neighborhood. Football is his lifeline — expect maximum effort every snap.',
          'Well-rounded kid. Interests outside football. Some scouts love the maturity, others worry about commitment.',
        ];
        const motivation = MOTIVATION_NOTES[seed % MOTIVATION_NOTES.length];

        const evalResult = {
          ovrRange: { low: Math.max(30, ovr + noise - 3), high: Math.min(99, ovr + noise + 3) },
          personality,
          characterNotes: CHARACTER_NOTES[personality],
          revealedBustBoom: detected,
          bustBoomResult: detected ? profile as 'bust' | 'boom' | 'normal' : undefined,
          revealedRatingKeys: revealedKeys,
          bodyType,
          footballIQ,
          competitiveness,
          medicalFlag,
          motivation,
        };

        set({
          scoutingState: {
            ...ss,
            scoutPoints: ss.scoutPoints - 3,
            inPersonEvals: { ...ss.inPersonEvals, [playerId]: evalResult },
            inPersonEvalCount: ss.inPersonEvalCount + 1,
          },
        });
        return true;
      },

      // Tier 3: Full Eval (5 points, requires tier 2, cap 3) — exact OVR ±1, guaranteed bust/boom
      fullEvalPlayer: (playerId: string) => {
        const state = get();
        const ss = migrateScoutingState(state.scoutingState);
        // if (ss.scoutPoints < 5) return false; // TODO: re-enable when point limits are added
        if (!ss.inPersonEvals[playerId]) return false; // requires tier 2
        if (ss.fullEvals[playerId]) return false;
        const player = state.players.find(p => p.id === playerId);
        if (!player) return false;

        const ovr = player.ratings.overall;
        const seed = seedFromId(playerId, 111);
        // Wider noise: ±3 instead of ±1 — scouting reduces uncertainty but
        // doesn't make picks risk-free.
        const noise = ((seed % 7) - 3);
        const profile = player.draftProfile ?? 'normal';

        // Bust/boom reveal is now PROBABILISTIC + IMPRECISE.
        // 65% chance to reveal correctly, 35% chance to mislabel.
        // When mislabeled: a real boom may show as 'normal' or 'bust',
        // a real bust may show as 'normal' or 'boom'. Adds genuine
        // gambling risk to every pick.
        const reveal = Math.random();
        let revealedProfile: 'bust' | 'boom' | 'normal';
        if (reveal < 0.65) {
          revealedProfile = profile as 'bust' | 'boom' | 'normal';
        } else {
          // Wrong answer — pick a different profile
          const alts: ('bust' | 'boom' | 'normal')[] =
            profile === 'bust' ? ['normal', 'boom']
            : profile === 'boom' ? ['normal', 'bust']
            : ['bust', 'boom'];
          revealedProfile = alts[Math.floor(Math.random() * alts.length)];
        }

        const fullResult = {
          exactOvr: Math.max(30, Math.min(99, ovr + noise)),
          bustBoomResult: revealedProfile,
        };

        set({
          scoutingState: {
            ...ss,
            scoutPoints: ss.scoutPoints - 5,
            fullEvals: { ...ss.fullEvals, [playerId]: fullResult },
            fullEvalCount: ss.fullEvalCount + 1,
          },
        });
        return true;
      },

      // Auto-populate film/in-person/full eval data for every draft prospect
      // in one batched set() call. Premium users get the full scouting profile
      // without spending points (the binary tier model gives them everything).
      // Idempotent — safe to call repeatedly. Skips prospects already populated.
      //
      // Single set() is critical here: calling the per-tier actions in a loop
      // would fire 600+ separate Zustand updates, each triggering a persist
      // write to IndexedDB and a React re-render cascade. That's an OOM crash
      // waiting to happen with a 200-prospect draft class. Inline generation
      // here is duplicated from filmReviewPlayer / inPersonEvalPlayer /
      // fullEvalPlayer; if those change, mirror the changes here.
      syncEntitlementAllocations: () => {
        const state = get();
        const alloc = getCurrentSubscriptionAllocations();
        const patch: { scoutingState?: typeof state.scoutingState; pursuitState?: typeof state.pursuitState } = {};

        // Draft scout points.
        const ss = state.scoutingState;
        if (ss && alloc.scoutPoints > ss.maxScoutPoints) {
          const delta = alloc.scoutPoints - ss.maxScoutPoints;
          patch.scoutingState = { ...ss, maxScoutPoints: alloc.scoutPoints, scoutPoints: ss.scoutPoints + delta };
        }

        // Free-agency intel reports (pursuit points).
        const ps = state.pursuitState;
        if (ps && alloc.intelReports > ps.maxPursuitPoints) {
          const delta = alloc.intelReports - ps.maxPursuitPoints;
          patch.pursuitState = { ...ps, maxPursuitPoints: alloc.intelReports, pursuitPoints: ps.pursuitPoints + delta };
        }

        if (patch.scoutingState || patch.pursuitState) set(patch);
      },

      autoPopulateAllScoutingForPremium: () => {
        const state = get();
        if (state.phase !== 'draft') return;
        const ids = state.freeAgents;
        if (!ids || ids.length === 0) return;

        const baseSs = migrateScoutingState(state.scoutingState);
        const filmReviews = { ...baseSs.filmReviews };
        const inPersonEvals = { ...baseSs.inPersonEvals };
        const fullEvals = { ...baseSs.fullEvals };
        let inPersonEvalCount = baseSs.inPersonEvalCount;
        let fullEvalCount = baseSs.fullEvalCount;

        const POS_KEYS: Record<string, string[]> = {
          QB: ['throwing', 'carrying', 'blocking'], RB: ['carrying', 'catching', 'blocking'],
          WR: ['catching', 'carrying', 'blocking'], TE: ['catching', 'blocking', 'carrying'],
          OL: ['blocking', 'tackling', 'carrying'], DL: ['passRush', 'tackling', 'blocking'],
          LB: ['tackling', 'coverage', 'passRush'], CB: ['coverage', 'tackling', 'catching'],
          S: ['coverage', 'tackling', 'catching'], K: ['kicking', 'blocking'], P: ['kicking', 'blocking'],
        };
        const STRENGTH_NOTES: Record<string, string> = { throwing: 'Elite arm talent', carrying: 'Natural ball carrier', catching: 'Sure hands', coverage: 'Lockdown coverage skills', passRush: 'Explosive first step', blocking: 'Mauler in the trenches', tackling: 'Sure tackler', kicking: 'Big leg' };
        const WEAKNESS_NOTES: Record<string, string> = { throwing: 'Accuracy concerns', carrying: 'Ball security issues', catching: 'Inconsistent hands', coverage: 'Struggles in man coverage', passRush: 'Disappears against good tackles', blocking: 'Gets overpowered', tackling: 'Missed tackles', kicking: 'Inconsistent under pressure' };
        const PERSONALITIES = ['high_character', 'confident', 'reserved', 'red_flag'] as const;
        const CHARACTER_NOTES: Record<string, string> = {
          high_character: 'Coaches rave about his work ethic and leadership.',
          confident: 'Carries himself like a pro. Confident presence.',
          reserved: 'Quiet demeanor. Hard to read but focused.',
          red_flag: 'Some maturity concerns flagged by our staff.',
        };
        const MOTIVATION_NOTES = [
          'Comes from a football family. Father played college ball. This isn\'t just a job — it\'s identity.',
          'First-generation college student. Football was his way out. The drive is real and deeply personal.',
          'Stable background, supportive family. Mature beyond his years. Low-maintenance personality.',
          'Lost a parent young. Coaches say it gave him a perspective and seriousness beyond his age.',
          'Grew up in a tough neighborhood. Football is his lifeline — expect maximum effort every snap.',
          'Well-rounded kid. Interests outside football. Some scouts love the maturity, others worry about commitment.',
        ];

        let added = 0;
        for (const id of ids) {
          if (fullEvals[id]) continue; // already populated
          const player = state.players.find(p => p.id === id);
          if (!player) continue;

          const ovr = player.ratings.overall;
          const pot = player.potential;
          const profile = (player.draftProfile ?? 'normal') as 'bust' | 'boom' | 'normal';
          const keys = POS_KEYS[player.position] ?? ['tackling', 'coverage', 'blocking'];
          const ratings = player.ratings as unknown as Record<string, number>;
          const bestKey = keys.reduce((best, k) => (ratings[k] ?? 0) > (ratings[best] ?? 0) ? k : best, keys[0]);
          const worstKey = keys.reduce((worst, k) => (ratings[k] ?? 0) < (ratings[worst] ?? 0) ? k : worst, keys[0]);

          // Tier 1 — film review
          if (!filmReviews[id]) {
            const seed1 = seedFromId(id, 77);
            const noise1 = ((seed1 % 13) - 6);
            const projTier = ovr >= 80 ? 'Starter' : ovr >= 70 ? 'Rotational' : ovr >= 60 ? 'Backup' : 'Project';
            filmReviews[id] = {
              ovrRange: { low: Math.max(30, ovr + noise1 - 6), high: Math.min(99, ovr + noise1 + 6) },
              strength: STRENGTH_NOTES[bestKey] ?? 'Solid all-around',
              weakness: WEAKNESS_NOTES[worstKey] ?? 'Limited upside',
              projectionTier: projTier as 'Starter' | 'Rotational' | 'Backup' | 'Project',
              potentialHint: (pot >= 80 ? 'high' : pot >= 65 ? 'medium' : 'low') as 'high' | 'medium' | 'low',
              blurb: generateFilmReviewBlurb(player),
            };
          }

          // Tier 2 — in-person eval
          if (!inPersonEvals[id]) {
            const seed2 = seedFromId(id, 99);
            const noise2 = ((seed2 % 7) - 3);
            const detected = Math.random() < 0.35;
            const personality = profile === 'bust' && Math.random() < 0.4 ? 'red_flag'
              : profile === 'boom' && Math.random() < 0.4 ? 'high_character'
              : PERSONALITIES[Math.floor(Math.random() * PERSONALITIES.length)];
            const revealedKeys = (POS_KEYS[player.position] ?? ['throwing']).slice(0, 2);
            const spd = player.ratings.speed ?? 50;
            const str = player.ratings.strength ?? 50;
            const agi = player.ratings.agility ?? 50;
            const bodyTypes: Record<string, string[]> = {
              QB: [spd >= 70 ? 'Lean, athletic build.' : 'Sturdy frame, built to absorb hits.'],
              RB: [spd >= 75 ? 'Compact, explosive build.' : 'Thick between-the-tackles frame.'],
              WR: [spd >= 80 ? 'Long strider with track speed.' : 'Wins with technique.'],
              OL: [str >= 75 ? 'Massive frame, moves well for his size.' : 'Adequate size, needs to convert weight to muscle.'],
              DL: [spd >= 70 ? 'Explosive first step. Long arms, great leverage.' : 'Thick, powerful build. Hard to move.'],
              LB: [spd >= 70 ? 'Sideline-to-sideline athlete.' : 'Downhill thumper.'],
              CB: [agi >= 75 ? 'Fluid hips, smooth transitions.' : 'Stiff in transition.'],
              S: [spd >= 70 ? 'Rangey athlete.' : 'Compact, physical safety.'],
              TE: [str >= 70 ? 'Y-tight end frame, in-line blocker.' : 'Move tight end build.'],
              K: ['Smooth delivery, consistent mechanics.'], P: ['Good leg speed and follow-through.'],
            };
            const bodyPool = bodyTypes[player.position] ?? ['Adequate build for the position.'];
            const bodyType = bodyPool[seed2 % bodyPool.length];
            const awareness = player.ratings.awareness ?? 50;
            const footballIQ = awareness >= 80 ? 'Exceptional football IQ. Articulated his reads with the detail of a coach.'
              : awareness >= 65 ? 'Solid understanding of concepts.'
              : 'Processing speed is a concern. Production may have been scheme-dependent.';
            const competitiveness = personality === 'high_character' ? 'Welcomed every challenge during the workout.'
              : personality === 'red_flag' ? 'Body language flagged during competitive drills.'
              : personality === 'confident' ? 'Carries himself with alpha energy.'
              : 'Reserved during group activities but competed hard individually.';
            const medSeed = (seed2 * 7) % 100;
            const medicalFlag = medSeed < 12
              ? (player.age >= 22 ? 'Team doctors flagged a range-of-motion concern. Needs follow-up imaging.' : 'Mild lateral knee laxity noted. Worth monitoring.')
              : medSeed < 20 ? 'Minor ankle sprain history. No structural concerns.'
              : null;
            const motivation = MOTIVATION_NOTES[seed2 % MOTIVATION_NOTES.length];

            inPersonEvals[id] = {
              ovrRange: { low: Math.max(30, ovr + noise2 - 3), high: Math.min(99, ovr + noise2 + 3) },
              personality,
              characterNotes: CHARACTER_NOTES[personality],
              revealedBustBoom: detected,
              bustBoomResult: detected ? profile : undefined,
              revealedRatingKeys: revealedKeys,
              bodyType,
              footballIQ,
              competitiveness,
              medicalFlag,
              motivation,
            };
            inPersonEvalCount++;
          }

          // Tier 3 — full eval
          if (!fullEvals[id]) {
            const seed3 = seedFromId(id, 111);
            const noise3 = ((seed3 % 7) - 3);
            const reveal = Math.random();
            let revealedProfile: 'bust' | 'boom' | 'normal';
            if (reveal < 0.65) {
              revealedProfile = profile;
            } else {
              const alts: ('bust' | 'boom' | 'normal')[] =
                profile === 'bust' ? ['normal', 'boom']
                : profile === 'boom' ? ['normal', 'bust']
                : ['bust', 'boom'];
              revealedProfile = alts[Math.floor(Math.random() * alts.length)];
            }
            fullEvals[id] = {
              exactOvr: Math.max(30, Math.min(99, ovr + noise3)),
              bustBoomResult: revealedProfile,
            };
            fullEvalCount++;
          }
          added++;
        }

        if (added === 0) return;
        set({
          scoutingState: {
            ...baseSs,
            filmReviews,
            inPersonEvals,
            fullEvals,
            inPersonEvalCount,
            fullEvalCount,
          },
        });
      },

      // Free Agency Intel Report
      intelReportFA: (playerId: string) => {
        const state = get();
        const ps = state.pursuitState;
        if (!ps || ps.pursuitPoints < 1) return false;
        if (ps.intelReports[playerId]) return false; // already scouted

        const player = state.players.find(p => p.id === playerId);
        if (!player) return false;

        const userTeam = state.teams.find(t => t.id === state.userTeamId);
        if (!userTeam) return false;

        const seed = seedFromId(playerId, 55);
        const pickBySeed = <T>(arr: T[], s: number): T => arr[s % arr.length];

        // ── Priority ──
        const priority = player.faPriority ?? assignFAPriority(player);
        const priorityLabels: Record<string, string> = {
          money: 'Show Me The Money',
          winning: 'Ring Chaser',
          role: 'Starter Or Bust',
          loyalty: 'Hometown Loyalty',
        };
        const priorityDetails: Record<string, string[]> = {
          money: [
            'This player is purely motivated by the highest offer on the table.',
            'His agent has made it clear — top dollar or they walk.',
            'Financial security is the #1 priority. Pay up or lose him.',
          ],
          winning: [
            'He wants to play for a contender. Winning matters more than money.',
            'Ring chasing is real — he\'ll take less to compete for a title.',
            'His inner circle says he\'s focused on championship upside.',
          ],
          role: [
            'He wants a guaranteed starting role. Don\'t pitch a backup spot.',
            'Playing time is everything. He needs to know he\'ll be THE guy.',
            'His camp has indicated he\'ll walk if he doesn\'t see a clear path to starting.',
          ],
          loyalty: [
            'He values continuity and relationships with the coaching staff.',
            'Loyalty runs deep — if he\'s been here before, that matters.',
            'He\'s the type who values culture and familiarity over flashy offers.',
          ],
        };
        const priorityLabel = priorityLabels[priority];
        const priorityDetail = pickBySeed(priorityDetails[priority], seed);

        // ── True Asking Salary (same formula as initNegotiation) ──
        const ci = capInflationFactor(userTeam.salaryCap);
        const marketSalary = estimateSalary(player.ratings.overall, player.position, player.age, player.potential, ci, player.subPosition);
        const mood = player.mood ?? 70;
        const moodSalaryMult = mood < 30 ? 1.15 : mood < 50 ? 1.08 : mood < 60 ? 1.03 : mood >= 85 ? 0.95 : 1.0;
        const trueAskingSalary = Math.round(marketSalary * moodSalaryMult * 10) / 10;
        const trueAskingYears = player.age >= 32 ? 1 : player.age >= 28 ? 2 : 3;

        // ── Priority Alignment ──
        const totalGames = userTeam.record.wins + userTeam.record.losses + userTeam.record.ties;
        const winPct = totalGames > 0 ? (userTeam.record.wins + userTeam.record.ties * 0.5) / totalGames : 0.5;
        const userRosterAtPos = state.players.filter(p => p.teamId === state.userTeamId && p.position === player.position && !p.retired);
        const wouldStart = userRosterAtPos.length === 0 || userRosterAtPos.every(p => p.ratings.overall < player.ratings.overall);
        const wasOnTeam = player.draftTeamId === state.userTeamId || player.acquiredVia === 'draft';
        const priorityAligned =
          (priority === 'winning' && winPct >= 0.55) ||
          (priority === 'role' && wouldStart) ||
          (priority === 'loyalty' && wasOnTeam) ||
          (priority === 'money'); // money is always 'aligned' — you just pay

        // ── Closing Offer ──
        const closingSalary = Math.round(trueAskingSalary * 0.88 * (priorityAligned ? 0.95 : 1.0) * 10) / 10;
        const closingYears = trueAskingYears;
        const closingOfferDetails = [
          `Offering around $${closingSalary}M/yr for ${closingYears} year${closingYears > 1 ? 's' : ''} should get the deal done.`,
          `Your sweet spot is $${closingSalary}M/yr, ${closingYears} year${closingYears > 1 ? 's' : ''}. Go in at that and you have a strong shot.`,
          `Intel suggests $${closingSalary}M/yr over ${closingYears} year${closingYears > 1 ? 's' : ''} closes this deal.`,
        ];
        const closingOfferDetail = pickBySeed(closingOfferDetails, seed + 1);

        // ── Willingness ──
        const faRefusals = state.faRefusals ?? [];
        const isRefusing = faRefusals.includes(playerId);
        let willingness: 'eager' | 'open' | 'reluctant' | 'not_interested';
        if (isRefusing && mood < 30) {
          willingness = 'not_interested';
        } else if (isRefusing) {
          willingness = 'reluctant';
        } else if (mood >= 75 && (priorityAligned || winPct >= 0.55)) {
          willingness = 'eager';
        } else if (mood >= 50) {
          willingness = 'open';
        } else {
          willingness = 'reluctant';
        }
        const willingnessReasons: Record<string, string[]> = {
          eager: [
            'He\'s genuinely excited about the opportunity here.',
            'Word is he\'s already telling friends he wants to sign with you.',
            'His camp reached out first — that\'s a great sign.',
          ],
          open: [
            'He\'s open to hearing your pitch, but won\'t commit without a solid offer.',
            'No strong feelings either way — a fair deal will swing him.',
            'He\'s listening, but not desperate. Come correct.',
          ],
          reluctant: [
            'He has reservations about the team direction. You\'ll need to sell him.',
            'His agent is lukewarm — expects better offers elsewhere.',
            'Don\'t expect an easy sell. He needs convincing.',
          ],
          not_interested: [
            'He has zero interest in playing here. Intel suggests this is a dead end.',
            'Multiple sources confirm he won\'t even take the meeting.',
            'His agent flat-out said "don\'t bother." This is a long shot at best.',
          ],
        };
        const willingnessReason = pickBySeed(willingnessReasons[willingness], seed + 2);

        // ── Competing Teams ──
        const competingTeams: string[] = [];
        const aiTeams = state.teams.filter(t => t.id !== state.userTeamId);
        for (const t of aiTeams) {
          const capSpace = t.salaryCap - t.totalPayroll;
          if (capSpace < trueAskingSalary * 0.5) continue;
          const posCount = state.players.filter(p => p.teamId === t.id && p.position === player.position && !p.retired).length;
          const posMax = ROSTER_LIMITS[player.position].max;
          if (posCount >= posMax) continue;
          const starterOvr = state.players
            .filter(p => p.teamId === t.id && p.position === player.position && !p.retired)
            .sort((a, b) => b.ratings.overall - a.ratings.overall)[0]?.ratings.overall ?? 0;
          if (player.ratings.overall > starterOvr - 5) {
            // Deterministic selection based on seed + team index
            const teamSeed = seedFromId(t.id + playerId, 55);
            if (teamSeed % 3 !== 0) continue; // ~33% of eligible teams
            competingTeams.push(t.abbreviation);
          }
          if (competingTeams.length >= 5) break;
        }

        // ── Market Heat ──
        const ovr = player.ratings.overall;
        let marketHeat: 'cold' | 'moderate' | 'hot' | 'bidding_war';
        if (competingTeams.length >= 4 && ovr >= 78) {
          marketHeat = 'bidding_war';
        } else if (competingTeams.length >= 2 && ovr >= 70) {
          marketHeat = 'hot';
        } else if (competingTeams.length >= 1) {
          marketHeat = 'moderate';
        } else {
          marketHeat = 'cold';
        }
        const marketHeatDetails: Record<string, string[]> = {
          cold: [
            'The phone isn\'t ringing for this player. You\'re the only team in the mix.',
            'Very little market interest. You have all the leverage.',
            'No competition — he\'s available at a discount if you want him.',
          ],
          moderate: [
            'A few teams have kicked the tires, but no one is pushing hard.',
            'There\'s interest, but nothing urgent. You have time to negotiate.',
            'Moderate market — a couple teams have inquired.',
          ],
          hot: [
            'Multiple teams are in on this player. Move fast or lose him.',
            'His agent is fielding several strong offers. Don\'t lowball.',
            'Hot market — expect competition from ' + competingTeams.slice(0, 2).join(' and ') + '.',
          ],
          bidding_war: [
            'This is an all-out bidding war. Every contender wants him.',
            'His agent is playing teams against each other. Expect to overpay.',
            'Top-tier market — you\'ll need an aggressive offer to win this.',
          ],
        };
        const marketHeatDetail = pickBySeed(marketHeatDetails[marketHeat], seed + 3);

        // ── Agent Style ──
        const agentStyles: ('hardball' | 'collaborative' | 'impatient' | 'relationship')[] = ['hardball', 'collaborative', 'impatient', 'relationship'];
        const agentStyle = agentStyles[seed % 4];
        const agentStyleDetails: Record<string, string[]> = {
          hardball: [
            'His agent plays hardball — expect high initial demands and slow movement.',
            'Known as a tough negotiator. Don\'t expect quick concessions.',
            'This agent will push for every dollar. Be patient but firm.',
          ],
          collaborative: [
            'His agent is easy to work with — they\'ll find middle ground quickly.',
            'A collaborative negotiator. Fair offers get fair responses.',
            'This agent values good relationships. Come in reasonable and you\'ll get a deal done.',
          ],
          impatient: [
            'His agent wants this done fast. Dragging it out will kill the deal.',
            'Don\'t waste time with lowballs — this agent has a short fuse.',
            'Speed matters here. Put your best offer forward early.',
          ],
          relationship: [
            'This agent values the personal connection. Build rapport first.',
            'Relationship-driven — past dealings with this agent matter.',
            'A handshake-deal type. Trust and respect go a long way.',
          ],
        };
        const agentStyleDetail = pickBySeed(agentStyleDetails[agentStyle], seed + 4);

        // ── Agent Tip ──
        const agentTips: Record<string, string[]> = {
          hardball: [
            'Tip: Start close to his asking price. This agent won\'t budge much.',
            'Tip: Add an extra year to show commitment — hardball agents respect security.',
            'Tip: Don\'t go below 90% of asking. He\'ll walk.',
          ],
          collaborative: [
            'Tip: A fair opening offer will be met with a reasonable counter.',
            'Tip: Splitting the difference usually works with this agent.',
            'Tip: Be transparent about your cap situation — honesty works here.',
          ],
          impatient: [
            'Tip: Lead with your best offer. You won\'t get many rounds.',
            'Tip: Don\'t ask for time to think — this agent moves on fast.',
            'Tip: One strong offer beats three mediocre ones.',
          ],
          relationship: [
            'Tip: If this player was on your team before, mention it. Loyalty matters.',
            'Tip: Highlight your coaching staff and culture — this agent cares about fit.',
            'Tip: A slightly lower offer with the right pitch can beat a higher one elsewhere.',
          ],
        };
        const agentTip = pickBySeed(agentTips[agentStyle], seed + 5);

        // ── Fit Assessment ──
        const fitAssessments = priorityAligned
          ? [
            'Strong scheme fit. Your team checks all his boxes.',
            'He\'d step into a great situation here. High fit score.',
            'This is one of the best landing spots for him — and he knows it.',
          ]
          : [
            'Fit is questionable. His priorities don\'t align well with what you offer.',
            'He\'d be coming here despite the situation, not because of it.',
            'Not an ideal fit on paper, but the right offer could overcome that.',
          ];
        const fitAssessment = pickBySeed(fitAssessments, seed + 6);

        // ── Deal Path ──
        let dealPath: 'strong' | 'possible' | 'uphill' | 'unlikely';
        if (willingness === 'eager' && (marketHeat === 'cold' || marketHeat === 'moderate')) {
          dealPath = 'strong';
        } else if (willingness === 'eager' || (willingness === 'open' && marketHeat !== 'bidding_war')) {
          dealPath = 'possible';
        } else if (willingness === 'not_interested' || (willingness === 'reluctant' && marketHeat === 'bidding_war')) {
          dealPath = 'unlikely';
        } else {
          dealPath = 'uphill';
        }
        const dealPathDetails: Record<string, string[]> = {
          strong: [
            'All signs point to a deal getting done. Execute cleanly and he\'s yours.',
            'This is about as good as it gets in free agency. Close it out.',
            'High confidence this deal gets done if you offer fair value.',
          ],
          possible: [
            'There\'s a real path here, but you\'ll need a competitive offer.',
            'Doable, but don\'t take it for granted. Bring your A-game.',
            'Odds are in your favor if you play your cards right.',
          ],
          uphill: [
            'This will be tough. Expect resistance and be ready to overpay.',
            'An uphill battle — possible, but you\'ll need to exceed market value.',
            'Don\'t expect a discount here. You\'re swimming upstream.',
          ],
          unlikely: [
            'Realistically, this deal probably doesn\'t happen. But stranger things have occurred.',
            'A long shot. Don\'t invest too many resources chasing this one.',
            'Intel suggests you\'re better off looking elsewhere.',
          ],
        };
        const dealPathDetail = pickBySeed(dealPathDetails[dealPath], seed + 7);

        // ── Rating outlook: the real development roll, run many times ──
        const outlookSettings = state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS;
        const outlook = projectDevelopment(player, {
          progressionMult: outlookSettings.progressionRate / 100,
          regressionMult: outlookSettings.regressionRate / 100,
          coachMult: positionCoachDevMultiplier(userTeam.coaches, player.position),
        });

        // ── Medical: hidden durability tier + injury log ──
        const medical = medicalRead(player, state.season);
        const medicalRisk = medical.grade === 'flagged' || medical.grade === 'red_flag';

        // ── Verdict: one line on the risk of signing him ──
        let verdict: { call: 'pursue' | 'fair_price' | 'short_deal' | 'pass'; text: string };
        if (willingness === 'not_interested') {
          verdict = { call: 'pass', text: 'Pass. He has no interest in signing here.' };
        } else if (outlook.trend === 'cliff' && medicalRisk) {
          verdict = { call: 'pass', text: 'Pass. Declining fast and a medical risk on top of it.' };
        } else if (outlook.retireRisk >= 0.5) {
          verdict = { call: 'short_deal', text: `One-year deal only. About a ${Math.round(outlook.retireRisk * 100)}% chance he retires within three seasons.` };
        } else if (outlook.trend === 'cliff') {
          verdict = { call: 'short_deal', text: `One-year deal only. Expected to lose about ${Math.max(1, player.ratings.overall - outlook.threeYearOvr)} OVR over three seasons.` };
        } else if (medical.grade === 'red_flag') {
          verdict = { call: 'short_deal', text: 'Keep the deal short and carry a backup. He gets hurt a lot.' };
        } else if (outlook.trend === 'declining' || medical.grade === 'flagged') {
          verdict = { call: 'fair_price', text: 'Fine at market price. Do not overpay or add years.' };
        } else if (outlook.trend === 'rising') {
          verdict = { call: 'pursue', text: 'Pursue. Still improving and healthy, so extra years are a plus.' };
        } else {
          verdict = { call: 'pursue', text: 'Pursue. Steady and healthy, a safe signing at the closing offer.' };
        }

        // ── Concerns ──
        const concerns: string[] = [];
        if (medicalRisk) concerns.push(`${medical.label}. ${medical.riskDetail}`);
        if (outlook.retireRisk >= 0.25) concerns.push(`About a ${Math.round(outlook.retireRisk * 100)}% chance he retires within three seasons.`);
        if (player.age >= 32) concerns.push('Age-related decline is a real risk at ' + player.age + ' years old.');
        if (player.age >= 35) concerns.push('Retirement could come at any time. Short-term investment only.');
        if (mood < 40) concerns.push('Locker room red flag — low morale could spread to teammates.');
        if (mood < 25) concerns.push('Serious attitude problems reported. Handle with care.');
        if (player.scoutingLabel?.toLowerCase().includes('bust')) concerns.push('History of underperforming expectations.');
        if (player.injury) concerns.push('Currently dealing with an injury (' + player.injury.type + ').');
        if (player.ratings.overall < 60) concerns.push('Below-average talent level. Depth signing only.');
        if (concerns.length === 0) concerns.push('No major red flags identified.');

        // ── Intel Blurb ──
        const pName = `${player.firstName} ${player.lastName}`;
        const blurbTemplates = [
          `${pName} is a ${willingness} target with a ${marketHeat.replace('_', ' ')} market. His priority is ${priority}${priorityAligned ? ' (aligned with your team)' : ''}. Best path: offer ~$${closingSalary}M/yr.`,
          `Scout summary on ${pName}: ${willingness} to sign, ${marketHeat.replace('_', ' ')} demand, ${agentStyle} agent. ${priorityAligned ? 'Your team fits his priorities.' : 'Priority mismatch — may need to overpay.'} Target: $${closingSalary}M.`,
          `${pName} (${player.position}, ${ovr} OVR): ${dealPath} deal path. ${competingTeams.length > 0 ? 'Competing with ' + competingTeams.join(', ') + '.' : 'No known competition.'} ${priorityAligned ? 'Strong fit.' : 'Fit concerns.'}`,
        ];
        const intelBlurb = pickBySeed(blurbTemplates, seed + 8);

        // ── Mechanical Effects ──
        const salaryDiscount = 0.88;
        const patienceBonus = 1;
        // Override refusal if player is at least reluctant-willing (not 'not_interested')
        const overridesRefusal = willingness !== 'not_interested';

        const report = {
          priority,
          priorityLabel,
          priorityDetail,
          trueAskingSalary,
          trueAskingYears,
          closingOffer: { salary: closingSalary, years: closingYears },
          closingOfferDetail,
          willingness,
          willingnessReason,
          competingTeams,
          marketHeat,
          marketHeatDetail,
          agentStyle,
          agentStyleDetail,
          agentTip,
          priorityAligned,
          fitAssessment,
          dealPath,
          dealPathDetail,
          concerns,
          intelBlurb,
          salaryDiscount,
          patienceBonus,
          overridesRefusal,
          outlook,
          medical,
          verdict,
        };

        // Remove from faRefusals if intel overrides
        let newRefusals = state.faRefusals;
        if (overridesRefusal && faRefusals.includes(playerId)) {
          newRefusals = faRefusals.filter(id => id !== playerId);
        }

        set({
          pursuitState: {
            ...ps,
            pursuitPoints: ps.pursuitPoints - 1,
            intelReports: { ...ps.intelReports, [playerId]: report },
          },
          faRefusals: newRefusals,
        });
        trackFeature('fa_intel', { points_left: ps.pursuitPoints - 1 });

        return true;
      },

      // Replace a coach (fire + hire new one in the same role)
      replaceCoach: (role: import('@/types').CoachRole, specificCoach?: import('@/types').Coach) => {
        const state = get();
        const newCoach = specificCoach ?? generateCoach(role);
        const oldCoach = state.teams.find(t => t.id === state.userTeamId)?.coaches?.find(c => c.role === role);
        // Tyler 4/27: firing a coach mid-contract creates a coaching dead-cap
        // hit equal to their remaining guaranteed money. Sits on team.deadCap
        // with isCoaching=true so it eats the ownership budget instead of the
        // salary cap.
        const deadHit = oldCoach ? coachDeadCapOnFire(oldCoach) : 0;
        const updatedTeams = state.teams.map(t => {
          if (t.id !== state.userTeamId) return t;
          const coaches = (t.coaches ?? []).map(c => c.role === role ? newCoach : c);
          if (!coaches.some(c => c.role === role)) coaches.push(newCoach);
          let nextDeadCap = t.deadCap ?? [];
          if (oldCoach && deadHit > 0) {
            nextDeadCap = [...nextDeadCap, {
              playerName: `${oldCoach.firstName} ${oldCoach.lastName} (${oldCoach.role})`,
              amount: deadHit,
              yearsLeft: Math.max(1, oldCoach.contractYears ?? 1),
              source: 'coach-fire',
              season: state.season,
              isCoaching: true,
            }];
          }
          return { ...t, coaches, deadCap: nextDeadCap };
        });
        const roleLabel = role === 'HC' ? 'Head Coach' : role === 'OC' ? 'Offensive Coordinator' : 'Defensive Coordinator';
        const newsExtras = oldCoach && deadHit > 0
          ? ` ${oldCoach.firstName} ${oldCoach.lastName}'s buyout: $${deadHit}M coaching dead cap.`
          : '';
        set({
          teams: updatedTeams,
          newsItems: [...state.newsItems, makeNews({
            season: state.season, week: state.week, type: 'signing',
            teamId: state.userTeamId,
            headline: `${roleLabel} change: ${oldCoach ? `${oldCoach.firstName} ${oldCoach.lastName} fired` : 'Vacancy filled'}. ${newCoach.firstName} ${newCoach.lastName} hired.${newsExtras}`,
            isUserTeam: true,
          })],
        });
      },

      promoteCoachToRole: (coachId: string, newRole: import('@/types').CoachRole) => {
        const state = get();
        const userTeam = state.teams.find(t => t.id === state.userTeamId);
        if (!userTeam) return;
        const coach = userTeam.coaches?.find(c => c.id === coachId);
        if (!coach) return;
        // Validate target slot is open — don't silently overwrite an existing
        // coach in the new role; user has to fire them first.
        const slotFilled = userTeam.coaches?.some(c => c.role === newRole);
        if (slotFilled) return;
        const promoted = promoteCoach(coach, newRole);
        const oldRoleLabel = coach.role === 'HC' ? 'Head Coach' : coach.role === 'OC' ? 'OC' : coach.role === 'DC' ? 'DC' : `${coach.role} Coach`;
        const newRoleLabel = newRole === 'HC' ? 'Head Coach' : newRole === 'OC' ? 'Offensive Coordinator' : newRole === 'DC' ? 'Defensive Coordinator' : `${newRole} Coach`;
        const updatedTeams = state.teams.map(t => {
          if (t.id !== state.userTeamId) return t;
          const coaches = (t.coaches ?? []).map(c => c.id === coachId ? promoted : c);
          return { ...t, coaches };
        });
        set({
          teams: updatedTeams,
          newsItems: [...state.newsItems, makeNews({
            season: state.season, week: state.week, type: 'signing',
            teamId: state.userTeamId,
            headline: `${userTeam.city} promote ${coach.firstName} ${coach.lastName} from ${oldRoleLabel} to ${newRoleLabel} — $${promoted.salary?.toFixed(1)}M/yr × ${promoted.contractYears}yr.`,
            isUserTeam: true,
          })],
        });
      },

      extendCoachContract: (coachId: string, years: number, salary?: number) => {
        const state = get();
        const userTeam = state.teams.find(t => t.id === state.userTeamId);
        if (!userTeam) return;
        const coach = userTeam.coaches?.find(c => c.id === coachId);
        if (!coach) return;
        const newSalary = salary ?? coach.salary ?? 1;
        const newYears = Math.max(1, years);
        const newGuaranteed = Math.round(newSalary * newYears * 0.6 * 10) / 10;
        const updatedTeams = state.teams.map(t => {
          if (t.id !== state.userTeamId) return t;
          const coaches = (t.coaches ?? []).map(c =>
            c.id === coachId ? { ...c, salary: newSalary, contractYears: newYears, guaranteed: newGuaranteed } : c,
          );
          return { ...t, coaches };
        });
        set({
          teams: updatedTeams,
          newsItems: [...state.newsItems, makeNews({
            season: state.season, week: state.week, type: 'signing',
            teamId: state.userTeamId,
            headline: `${userTeam.city} extend ${coach.firstName} ${coach.lastName} (${coach.role}) — $${newSalary.toFixed(1)}M/yr × ${newYears}yr.`,
            isUserTeam: true,
          })],
        });
      },

      // PRD-13: Reorder depth chart position
      reorderDepthChart: (position: Position, playerIds: string[]) => {
        const state = get();
        const updatedTeams = state.teams.map(t => {
          if (t.id !== state.userTeamId) return t;
          return {
            ...t,
            depthChart: { ...t.depthChart, [position]: playerIds },
          };
        });
        set({ teams: updatedTeams });
      },

      // PRD-13: Reset a depth-chart position to its default order. For OL this
      // seeds by olSlot (LT→LG→C→RG→RT) so the formation card routes each
      // lineman to his real spot — pure OVR would land the highest-rated guy at
      // LT regardless of position (bryangrove 6/11, msg 1514608132360241163).
      // Every other group is plain OVR descending. Mirrors the no-saved-depth
      // seed in getDepthGroup on the roster page. PS + retired players are
      // excluded so the reset matches how drag-drop builds the saved order.
      resetDepthChart: (position: Position) => {
        const state = get();
        const updatedTeams = state.teams.map(t => {
          if (t.id !== state.userTeamId) return t;
          const psIds = new Set(t.practiceSquad ?? []);
          const posPlayers = state.players.filter(p =>
            p.teamId === state.userTeamId && p.position === position && !p.retired && !psIds.has(p.id));
          let ordered: typeof posPlayers;
          if (position === 'OL') {
            const slotOrder: Array<'LT' | 'LG' | 'C' | 'RG' | 'RT'> = ['LT', 'LG', 'C', 'RG', 'RT'];
            const starters: typeof posPlayers = [];
            for (const slot of slotOrder) {
              const p = posPlayers.find(pl => pl.olSlot === slot);
              if (p) starters.push(p);
            }
            const backups = posPlayers
              .filter(p => !starters.includes(p))
              .sort((a, b) => b.ratings.overall - a.ratings.overall);
            ordered = [...starters, ...backups];
          } else {
            ordered = [...posPlayers].sort((a, b) => b.ratings.overall - a.ratings.overall);
          }
          // The default is the position's own players, so a reset also undoes
          // out-of-position moves: its players lined up elsewhere come home,
          // and anyone borrowed from another position goes back to his own list.
          const active = new Set(t.roster);
          const mine = state.players.filter(p => p.teamId === t.id && !p.retired);
          const visitors = (t.depthChart[position] ?? [])
            .map(id => mine.find(p => p.id === id))
            .filter((p): p is Player => !!p && p.position !== position);
          let chart = removeFromDepthChart(t.depthChart, [...ordered.map(p => p.id), ...visitors.map(p => p.id)]);
          chart = { ...chart, [position]: ordered.map(p => p.id) };
          for (const v of visitors) {
            if (active.has(v.id)) chart = placeAtDepthPosition(chart, v, v.position, mine);
          }
          return { ...t, depthChart: chart };
        });
        set({ teams: updatedTeams });
      },

      setDepthPosition: (playerId: string, position: Position): boolean => {
        const state = get();
        if (state.isSpectator || !POSITIONS.includes(position)) return false;
        const team = state.teams.find(t => t.id === state.userTeamId);
        const player = state.players.find(p => p.id === playerId);
        // Active roster only: practice-squad and IR players are not on the chart.
        if (!team || !player || player.retired || player.teamId !== team.id || !team.roster.includes(playerId)) return false;
        const mine = state.players.filter(p => p.teamId === team.id && !p.retired);
        const depthChart = placeAtDepthPosition(team.depthChart, player, position, mine);
        set({ teams: state.teams.map(t => (t.id === team.id ? { ...t, depthChart } : t)) });
        return true;
      },

      changePlayerPosition: (playerId: string, position: Position): boolean => {
        const state = get();
        if (state.isSpectator || !POSITIONS.includes(position)) return false;
        const team = state.teams.find(t => t.id === state.userTeamId);
        const player = state.players.find(p => p.id === playerId);
        if (!team || !player || player.retired || player.teamId !== team.id || player.position === position) return false;

        // Re-rate him from his ratings at the new position. Trade value and
        // market salary are computed from position + overall + potential when
        // asked for, so they follow from this one write: the AI prices the
        // player he now is, not the one he was listed as.
        const moved = changeToPosition(player, position);
        const newPlayers = state.players.map(p => {
          if (p.id === playerId) return moved;
          return p.teamId === team.id ? { ...p } : p;
        });
        // Re-balance the team's sub-position labels around its new member.
        backfillTeamSubPositions(newPlayers.filter(p => p.teamId === team.id), true);

        // His old spot on the chart (wherever he was lined up) no longer
        // applies. On the active roster he joins his new position's list.
        const after = newPlayers.find(p => p.id === playerId)!;
        const mine = newPlayers.filter(p => p.teamId === team.id && !p.retired);
        const depthChart = team.roster.includes(playerId)
          ? placeAtDepthPosition(team.depthChart, after, position, mine)
          : removeFromDepthChart(team.depthChart, [playerId]);

        set({
          players: newPlayers,
          teams: state.teams.map(t => (t.id === team.id ? { ...t, depthChart } : t)),
          newsItems: [...state.newsItems, makeNews({
            season: state.season,
            week: state.week,
            type: 'system',
            teamId: team.id,
            playerIds: [playerId],
            headline: `${team.city} move ${player.firstName} ${player.lastName} from ${player.position} to ${position} (${player.ratings.overall} → ${after.ratings.overall} OVR).`,
            isUserTeam: true,
          })],
        });
        return true;
      },

      // All-Pro Game — played between conference championships and the big game
      simAllStarGame: () => {
        const state = get();
        if (state.allStarGame?.played) return;

        // Build All-Star rosters: top 25 healthy players per conference
        const acTeamIds = new Set(state.teams.filter(t => t.conference === 'AC').map(t => t.id));
        const ncTeamIds = new Set(state.teams.filter(t => t.conference === 'NC').map(t => t.id));
        const healthy = (p: Player) => !p.retired && p.teamId && (!p.injury || p.injury.weeksLeft === 0) && !isPlayerSuspended(p);
        const acAllStars = state.players.filter(p => healthy(p) && acTeamIds.has(p.teamId!))
          .sort((a, b) => b.ratings.overall - a.ratings.overall).slice(0, 25);
        const ncAllStars = state.players.filter(p => healthy(p) && ncTeamIds.has(p.teamId!))
          .sort((a, b) => b.ratings.overall - a.ratings.overall).slice(0, 25);

        // Pick a "home" team for display (use first AC team and first NC team)
        const acTeam = state.teams.find(t => t.conference === 'AC');
        const ncTeam = state.teams.find(t => t.conference === 'NC');

        const tempGame: GameResult = {
          id: 'all-star', week: 99, season: state.season,
          homeTeamId: acTeam?.id ?? '', awayTeamId: ncTeam?.id ?? '',
          homeScore: 0, awayScore: 0, played: false, playerStats: {},
        };
        const result = simulateGame(tempGame, acAllStars, ncAllStars);

        // Find MVP (best performer)
        let bestScore = -1;
        let mvpId = '';
        for (const [pid, stats] of Object.entries(result.playerStats)) {
          const s = stats as Partial<import('@/types').PlayerStats>;
          const score = (s.passYards ?? 0) * 0.04 + (s.passTDs ?? 0) * 6 +
            (s.rushYards ?? 0) * 0.1 + (s.rushTDs ?? 0) * 6 +
            (s.receivingYards ?? 0) * 0.1 + (s.receivingTDs ?? 0) * 6 +
            (s.tackles ?? 0) * 1 + (s.sacks ?? 0) * 3 + (s.defensiveINTs ?? 0) * 5;
          if (score > bestScore) { bestScore = score; mvpId = pid; }
        }

        const mvpPlayer = state.players.find(p => p.id === mvpId);
        const newsItems = [...state.newsItems, makeNews({
          season: state.season, week: 99, type: 'milestone',
          headline: `All-Pro Game: AC ${result.homeScore} - NC ${result.awayScore}${mvpPlayer ? `. MVP: ${mvpPlayer.firstName} ${mvpPlayer.lastName}` : ''}`,
          isUserTeam: false,
        })];

        set({
          allStarGame: { played: true, acScore: result.homeScore, ncScore: result.awayScore, mvpPlayerId: mvpId || null },
          newsItems,
        });
      },

      startNewSeason: () => {
        // Phase guard (football-draft-stuck): startNewSeason is the final
        // offseason step and is only valid from the 'draft' phase. On slow
        // mobile Safari a hung first call or a double-tap (no disabled/spinner
        // feedback) could re-enter and roll the season over twice, or leave the
        // save wedged in draft. Bail immediately when not in draft so any
        // re-entry is a harmless no-op.
        const { phase } = get();
        if (phase !== 'draft') {
          console.warn('[startNewSeason] aborted: not in draft phase', phase);
          return;
        }
        // §1.7-followup (bige08676 5/8 retest): the prior 5/7 ship
        // claimed a defensive try/catch around offseason rollover but
        // never actually landed on main. Re-shipping it for real.
        // Console-log on entry so testers retesting with devtools open
        // get a clear breadcrumb.
        console.log("[startNewSeason] entering season-rollover", { season: get().season, phase: get().phase });
        // 5/16 instrumentation widening (bige08676 + marioalsosa cross-tester
        // confirm): the existing per-step news-feed instrumentation hasn't
        // surfaced a step name in either tester's news feed after 5+ retests,
        // which means either (a) the throw escapes startNewSeason entirely
        // before any step boundary is reached, or (b) the recovery catch's
        // set() is itself throwing so the news entry never lands. Belt-and-
        // suspenders: write a localStorage breadcrumb on every entry +
        // exit-path so the next retest produces a diagnosable signal even
        // if Zustand state is unrecoverable.
        const entrySeason = get().season;
        const entryPhase = get().phase;
        // 5/22 instrumentation widening (bige08676 follow-up): clear stale
        // breadcrumbs from prior rollovers BEFORE writing the new entry, so
        // every attempt starts with a clean slate. Without this, an exit
        // breadcrumb from a previous successful rollover can sit in
        // localStorage and confuse the read on the next /diagnostics paste
        // (this is exactly what tripped us up on bige08676's 5/20 data drop).
        try {
          localStorage.removeItem('gg-rollover-exit');
          localStorage.removeItem('gg-rollover-error');
          localStorage.removeItem('gg-rollover-outer-error');
          localStorage.removeItem('gg-rollover-outer-throw');
          localStorage.removeItem('gg-rollover-async-error');
          localStorage.removeItem('gg-rollover-recoverable-error');
          localStorage.removeItem('gg-rollover-step');
          localStorage.removeItem('gg-rollover-substep');
        } catch { /* best-effort */ }
        // Clear the per-tick autocut instrumentation arrays so each rollover
        // attempt's timing/roster-size data starts fresh (bige08676 §1.3).
        clearRolloverTickInstrumentation();
        try {
          localStorage.setItem('gg-rollover-entry', JSON.stringify({
            ts: new Date().toISOString(), season: entrySeason, phase: entryPhase,
          }));
        } catch { /* localStorage may be disabled — best-effort breadcrumb */ }

        // Pre-flight shape validation. If any of the iterables startNewSeason
        // consumes downstream are in an unexpected shape, capture WHICH one
        // and surface it as a news headline. Doesn't bail — the rollover
        // still runs and may succeed; this just gives us a name on the next
        // retest if a downstream consumer throws.
        const preflightWarnings: string[] = [];
        const preflight = get();
        if (!Array.isArray(preflight.players)) preflightWarnings.push("players is not an array");
        if (!Array.isArray(preflight.teams)) preflightWarnings.push("teams is not an array");
        if (!Array.isArray(preflight.seasonHistory)) preflightWarnings.push("seasonHistory is not an array");
        for (let i = 0; i < (preflight.players?.length ?? 0); i++) {
          const p = preflight.players[i];
          if (!p) { preflightWarnings.push(`players[${i}] is null/undefined`); break; }
          if (p.contract && !Array.isArray(p.contract.contractYears) && p.contract.contractYears !== undefined) {
            preflightWarnings.push(`players[${i}] (${p.firstName} ${p.lastName}) has contractYears that is neither array nor undefined`);
            break;
          }
        }
        if (preflightWarnings.length > 0) {
          console.warn('[startNewSeason] pre-flight warnings:', preflightWarnings);
        }

        // §1.0 per-step instrumentation (bige08676 5/10 partial-fail). The
        // outer try/catch was swallowing WHICH step throws — testers like
        // bige08676 hit the soft-lock but their news feed only said "rollover
        // failed", with no signal about whether retirements, draft-class gen,
        // schedule build, etc. was the culprit. currentStep is updated at
        // every step boundary below; the outer catch surfaces it in the news
        // headline so the next retest tells us exactly where to look.
        let currentStep = "kp-autofill";
        // 5/22 silent-failure catcher: mirror every per-step boundary to
        // localStorage so a silent hang (no thrown exception, just an
        // unresolved promise or pegged main thread) still leaves a
        // breadcrumb naming the last step that ran. The local `currentStep`
        // variable stays as the source of truth for the catch-block error
        // message; this helper just shadows every assignment with a write
        // that /diagnostics can read back.
        const setStep = (s: string) => {
          currentStep = s;
          try { localStorage.setItem('gg-rollover-step', s); } catch { /* best-effort */ }
        };
        // 5/28 sub-step instrumentation (bige08676 5/28 07:05 UTC capture: first
        // post-lock-steal-fix retest still hangs at step=final-state-commit but
        // with no recoverable-error and no exit — second silent-hang vector
        // INSIDE the commit step. Sub-step shadows the boundaries within that
        // step so a future paste names which sub-op (zustand set, BS-mode QB
        // pyramid, AI auto-cut loop) is hanging.
        const setSubstep = (s: string) => {
          try { localStorage.setItem('gg-rollover-substep', s); } catch { /* best-effort */ }
        };
        setStep(currentStep);
        // 5/25 (bige08676 fresh recapture): the original exit-breadcrumb write
        // sat OUTSIDE the inner try/catch. If anything between entry and the
        // try block threw synchronously, or if the recovery catch block itself
        // threw, exit never landed and we couldn't tell "did the function
        // complete?" Wrap the whole body in try/finally so exit ALWAYS writes,
        // even on a throw escape. Diagnostic guarantee: if entry is set and
        // exit is not, the JS engine never reached the bottom of this function
        // — which is a stronger signal than the previous ambiguous state.
        let outerThrow: unknown = undefined;
        try {
        try {
        // Auto-fill K and P for user's team if missing — sign best available from FA
        {
          const preState = get();
          const userTeam = preState.teams.find(t => t.id === preState.userTeamId);
          if (userTeam && (preState.phase === 'freeAgency' || preState.phase === 'draft')) {
            let updatedPlayers = preState.players;
            let updatedTeams = preState.teams;
            let updatedFreeAgents = [...(preState.freeAgents ?? [])];
            const autoSignNews: NewsItem[] = [];

            for (const specialPos of ['K', 'P'] as Position[]) {
              const rosterPlayers = updatedPlayers.filter(p => p.teamId === preState.userTeamId && !p.retired && p.position === specialPos);
              if (rosterPlayers.length > 0) continue;

              // Find best available FA at this position
              const bestFA = updatedFreeAgents
                .map(id => updatedPlayers.find(p => p.id === id))
                .filter((p): p is Player => !!p && !p.retired && p.position === specialPos)
                .sort((a, b) => b.ratings.overall - a.ratings.overall)[0];

              if (bestFA) {
                const sal = LEAGUE_MINIMUM_SALARY;
                updatedPlayers = updatedPlayers.map(p =>
                  p.id === bestFA.id
                    ? { ...p, teamId: preState.userTeamId, contract: { salary: sal, yearsLeft: 1, guaranteed: 0, totalYears: 1, offseasonSigned: true } }
                    : p,
                );
                updatedFreeAgents = updatedFreeAgents.filter(id => id !== bestFA.id);
                const ut = updatedTeams.find(t => t.id === preState.userTeamId)!;
                const chart = insertIntoDepthChart(ut.depthChart, specialPos, bestFA.id, updatedPlayers);
                updatedTeams = updatedTeams.map(t =>
                  t.id === preState.userTeamId
                    ? { ...t, roster: [...t.roster, bestFA.id], totalPayroll: t.totalPayroll + sal, depthChart: chart }
                    : t,
                );
                autoSignNews.push(makeNews({
                  season: preState.season, week: 0, type: 'signing',
                  teamId: preState.userTeamId, playerIds: [bestFA.id],
                  headline: `Auto-signed ${bestFA.firstName} ${bestFA.lastName} (${specialPos}) to fill roster requirement.`,
                  isUserTeam: true,
                }));
              }
            }

            if (autoSignNews.length > 0) {
              set({
                players: updatedPlayers,
                teams: updatedTeams,
                freeAgents: updatedFreeAgents,
                newsItems: [...preState.newsItems, ...autoSignNews],
              });
            }
          }
        }

        const state = get();
        const newSeason = state.season + 1;
        const previouslyRetiredIds = new Set(state.players.filter(p => p.retired).map(p => p.id));
        // Players the user (or AI) just signed this offseason must not retire
        // in this same rollover — they were signed FOR the upcoming season, so
        // retiring them before they play a down is the "I sign players just
        // for them to leave" bug (jslusser1945_25790). The offseasonSigned
        // flag is cleared during contract-advancement below, so capture the
        // ids now; the exemption lasts exactly one season, after which normal
        // age-based retirement resumes.
        const freshlySignedIds = new Set(
          state.players.filter(p => p.contract?.offseasonSigned && p.teamId !== null).map(p => p.id),
        );

        setStep("awards-stamping");
        // Prefer the awards already written by advanceToResigning for this
        // same season — that snapshot is canonical, computed from the
        // post-playoffs / pre-offseason player state. Recomputing here can
        // drift when offseason mutations (FA / draft / retirements) shift
        // player rosters or stats and a different player wins under the
        // current filter, leaving the season's DPOY / OROY / DROY surface
        // out of sync with the actual award-winner stamp on player profiles.
        // (.akrav 5/2 02:34 UTC — "the winner in awards race just doesn't
        // line up with the winner in actual awards (this typically happens
        // with DPOY, OROY, and DROY)") — same canonical-vs-rollover write
        // drift pattern fixed for All-Rookie Team in 6deb64b.
        const priorSummaryForAwards = state.seasonHistory.find(s => s.season === state.season);
        const awardsFromCompute = computeSeasonAwards(state);
        const awards = (priorSummaryForAwards?.awards && priorSummaryForAwards.awards.length > 0)
          ? priorSummaryForAwards.awards
          : awardsFromCompute;
        const userTeamObj = state.teams.find(t => t.id === state.userTeamId);

        let userPlayoffResult: import('@/types').SeasonSummary['userPlayoffResult'] = 'missed';
        if (state.playoffBracket && state.playoffSeeds) {
          const userInPlayoffs = Object.values(state.playoffSeeds).flat().includes(state.userTeamId);
          if (userInPlayoffs) {
            const sbGame = state.playoffBracket.find(m => m.id === 'championship');
            const confGames = state.playoffBracket.filter(m => m.round === 3);
            const divGames = state.playoffBracket.filter(m => m.round === 2);

            if (sbGame?.winnerId === state.userTeamId) userPlayoffResult = 'champion';
            else if (sbGame?.homeTeamId === state.userTeamId || sbGame?.awayTeamId === state.userTeamId) userPlayoffResult = 'runnerup';
            else if (confGames.some(m => m.homeTeamId === state.userTeamId || m.awayTeamId === state.userTeamId)) userPlayoffResult = 'conference';
            else if (divGames.some(m => m.homeTeamId === state.userTeamId || m.awayTeamId === state.userTeamId)) userPlayoffResult = 'divisional';
            else userPlayoffResult = 'wildcard';
          }
        }

        const champion = state.champions.find(c => c.season === state.season);

        // Best record per conference (before records reset)
        const acTeams = state.teams.filter(t => t.conference === 'AC');
        const ncTeams = state.teams.filter(t => t.conference === 'NC');
        const bestAc = acTeams.sort((a, b) => b.record.wins - a.record.wins || a.record.losses - b.record.losses)[0];
        const bestNc = ncTeams.sort((a, b) => b.record.wins - a.record.wins || a.record.losses - b.record.losses)[0];

        // All-League teams
        const { first: allLeagueFirst, second: allLeagueSecond, allRookie: allRookieFromCompute } = computeAllLeagueTeams(state, awards);
        // Prefer the All-Rookie team already written by advanceToResigning
        // for this same season — that snapshot is canonical, computed from
        // the post-playoffs / pre-offseason player state. Recomputing here
        // can drift when offseason mutations (FA / draft / development) shift
        // player rosters or stats and a rookie no longer matches the current
        // filter (gamesPlayed >= 10 + active teamId), causing the season's
        // All-Rookie surface to render with the prior season's data.
        // (seifyasinn 4/30 03:41 UTC — "the rookie team after I'm done
        // with the 26-27 year gives me the 25-26 all rookie team")
        const priorSummaryForSeason = state.seasonHistory.find(s => s.season === state.season);
        const allRookieTeam = (priorSummaryForSeason?.allRookieTeam && priorSummaryForSeason.allRookieTeam.length > 0)
          ? priorSummaryForSeason.allRookieTeam
          : allRookieFromCompute;

        const newSummary: import('@/types').SeasonSummary = {
          season: state.season,
          championTeamId: champion?.teamId ?? '',
          finalsMvpId: state.finalsMvpPlayerId ?? '',
          finalsMvpGameStats: (() => {
            const sbGame = state.schedule.find(g => g.id === 'championship' && g.played);
            return sbGame && state.finalsMvpPlayerId ? sbGame.playerStats[state.finalsMvpPlayerId] : undefined;
          })(),
          awards,
          bestRecord: {
            ac: { teamId: bestAc?.id ?? '', wins: bestAc?.record.wins ?? 0, losses: bestAc?.record.losses ?? 0 },
            nc: { teamId: bestNc?.id ?? '', wins: bestNc?.record.wins ?? 0, losses: bestNc?.record.losses ?? 0 },
          },
          allLeagueFirst,
          allLeagueSecond,
          allRookieTeam,
          retiredPlayers: [], // populated after development runs below
          statLeaders: {
            passYards: (() => {
              const top = state.players.reduce((best, p) =>
                p.stats.passYards > (best?.stats.passYards ?? 0) ? p : best, state.players[0]);
              return top ? { playerId: top.id, value: top.stats.passYards } : { playerId: '', value: 0 };
            })(),
            rushYards: (() => {
              const top = state.players.reduce((best, p) =>
                p.stats.rushYards > (best?.stats.rushYards ?? 0) ? p : best, state.players[0]);
              return top ? { playerId: top.id, value: top.stats.rushYards } : { playerId: '', value: 0 };
            })(),
            sacks: (() => {
              const top = state.players.reduce((best, p) =>
                p.stats.sacks > (best?.stats.sacks ?? 0) ? p : best, state.players[0]);
              return top ? { playerId: top.id, value: top.stats.sacks } : { playerId: '', value: 0 };
            })(),
          },
          userRecord: {
            wins: userTeamObj?.record.wins ?? 0,
            losses: userTeamObj?.record.losses ?? 0,
          },
          userPlayoffResult,
        };

        // ------ Record awards on player objects ------
        const awardPlayerIds = new Set<string>();
        const playerAwardMap = new Map<string, { award: string; season: number }[]>();
        const addAward = (playerId: string, award: string) => {
          awardPlayerIds.add(playerId);
          const list = playerAwardMap.get(playerId) ?? [];
          list.push({ award, season: state.season });
          playerAwardMap.set(playerId, list);
        };
        for (const a of awards) {
          addAward(a.playerId, a.award);
        }
        // Championship MVP
        if (state.finalsMvpPlayerId) {
          addAward(state.finalsMvpPlayerId, 'Championship MVP');
        }
        // All-League 1st Team
        for (const entry of allLeagueFirst) {
          addAward(entry.playerId, 'All-League 1st Team');
        }
        // All-League 2nd Team
        for (const entry of allLeagueSecond) {
          addAward(entry.playerId, 'All-League 2nd Team');
        }
        // All-Rookie Team
        for (const entry of allRookieTeam) {
          addAward(entry.playerId, 'All-Rookie Team');
        }

        const playersWithAwards = awardPlayerIds.size > 0
          ? state.players.map(p => {
              const newAwards = playerAwardMap.get(p.id);
              if (!newAwards) return p;
              return { ...p, awards: [...(p.awards ?? []), ...newAwards] };
            })
          : state.players;

        setStep("retirements-and-contracts");
        // Roll PS contracts over automatically. Without this, every
        // practice-squad player's 1-year league-min deal would expire at
        // season's end and the entire PS would empty out — defeating the
        // purpose of stashing developmental players. Build a set of all
        // team PS ids once so the per-player loop can check in O(1).
        const psPlayerIds = new Set<string>();
        for (const t of state.teams) {
          for (const pid of (t.practiceSquad ?? [])) psPlayerIds.add(pid);
        }

        const agedPlayers = playersWithAwards.map(p => {
          // Save current season stats to seasonLog before clearing. Credit
          // the team the player finished the season on (stamped when the
          // offseason began); saves that were already mid-offseason have no
          // stamp and fall back to the current team.
          const seasonTeamId = p.seasonTeamId ?? p.teamId;
          const updatedLog = p.stats.gamesPlayed > 0 && seasonTeamId
            ? [...(p.seasonLog ?? []), { season: state.season, teamId: seasonTeamId, stats: { ...p.stats } }]
            : (p.seasonLog ?? []);
          const seasonLog = updatedLog.length > 0 ? updatedLog : undefined;

          // Clear teamId on previously retired players so they don't re-appear in lists
          if (p.retired) {
            return p.teamId || p.seasonTeamId
              ? { ...p, teamId: null, stats: emptyStats(), priorTeamYards: undefined, seasonLog, seasonTeamId: undefined }
              : p;
          }

          if (p.teamId === null) {
            const isFutureProspect =
              p.draftYear !== null && p.draftYear >= newSeason && p.experience === 0;
            // Also protect rookies drafted this season who are unsigned (UDFAs etc.)
            const isRecentDraft = p.draftYear !== null && p.draftYear >= state.season && p.experience <= 1;
            // Only auto-retire unsigned FAs who are clearly aged out (33+).
            // Don't filter by OVR — depth bodies (40-55 OVR practice-squad
            // tier) need to stay in the pool so the user can always find
            // cheap options at every position.
            if (!isFutureProspect && !isRecentDraft && p.age >= 33) {
              return { ...p, retired: true, stats: emptyStats(), priorTeamYards: undefined, seasonLog, seasonTeamId: undefined };
            }
          }

          const isUnsignedFutureProspect =
            p.teamId === null &&
            p.contract.yearsLeft <= 0 &&
            p.draftYear !== null &&
            p.draftYear >= newSeason;

          const isOnPracticeSquad = p.teamId !== null && psPlayerIds.has(p.id);

          // Advance contractYears: pop index 0, shift everything forward
          // Skip decrement for contracts signed this offseason (offseasonSigned flag)
          let advancedContract = p.contract;
          if (isOnPracticeSquad && p.contract.yearsLeft <= 1) {
            // PS auto-renew: reset to a fresh 1-year league-minimum deal
            // instead of ticking down toward expiration. Only fires when
            // the existing contract was about to expire (yearsLeft <= 1) —
            // multi-year deals (drafted rookies sent to PS, veterans
            // demoted on a multi-year) keep their original contract and
            // decrement normally via the else-if branch below. Prevents
            // the rollover from clobbering a 4-year rookie deal into a
            // phantom 1-year league-min that then leaks into the re-sign
            // queue. Reported by bige08676 (#bug-reports 6/11 + 6/18);
            // see notes/roster-count-divergence-scoping.md.
            advancedContract = {
              salary: LEAGUE_MINIMUM_SALARY,
              yearsLeft: 1,
              guaranteed: 0,
              totalYears: 1,
            };
          } else if (!isUnsignedFutureProspect) {
            if (p.contract.offseasonSigned) {
              // Just clear the flag — don't decrement. This contract hasn't had a season played yet.
              advancedContract = { ...p.contract, offseasonSigned: undefined };
            } else {
              const newYearsLeft = p.contract.yearsLeft - 1;
              if (p.contract.contractYears && p.contract.contractYears.length > 1) {
                const advancedYears = p.contract.contractYears.slice(1);
                const newYr0 = advancedYears[0];
                advancedContract = {
                  ...p.contract,
                  yearsLeft: newYearsLeft,
                  salary: Math.round((newYr0.baseSalary + newYr0.proratedBonus) * 100) / 100,
                  contractYears: advancedYears,
                  guaranteed: p.contract.yearsLeft > 1 && p.contract.guaranteed
                    ? Math.round(((p.contract.guaranteed / p.contract.yearsLeft) * (p.contract.yearsLeft - 1)) * 10) / 10
                    : 0,
                };
              } else {
                advancedContract = {
                  ...p.contract,
                  yearsLeft: newYearsLeft,
                  // Clear contractYears if only 1 year was left
                  contractYears: undefined,
                  voidYears: undefined,
                  restructureHistory: undefined,
                  guaranteed: p.contract.yearsLeft > 1 && p.contract.guaranteed
                    ? Math.round(((p.contract.guaranteed / p.contract.yearsLeft) * (p.contract.yearsLeft - 1)) * 10) / 10
                    : 0,
                };
              }
            }
          }

          return {
            ...p,
            age: p.age + 1,
            experience: isUnsignedFutureProspect ? 0 : p.experience + 1,
            stats: emptyStats(),
            priorTeamYards: undefined,
            seasonLog,
            seasonTeamId: undefined,
            injury: null,
            onIR: false,
            contract: advancedContract,
          };
        });

        const devSettings = state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS;

        setStep("player-development");
        // Build per-player coaching development multipliers
        const coachDevMultipliers = new Map<string, number>();
        for (const team of state.teams) {
          const teamPlayers = agedPlayers.filter(p => p.teamId === team.id && !p.retired);
          for (const tp of teamPlayers) {
            coachDevMultipliers.set(tp.id, positionCoachDevMultiplier(team.coaches, tp.position));
          }
        }

        const developedPlayers = developPlayers(
          agedPlayers,
          state.season,
          devSettings.progressionRate / 100,
          devSettings.regressionRate / 100,
          coachDevMultipliers,
        ).map(p =>
          // Guard: a just-signed free agent should survive to week 1 of the
          // season they were signed for. If this rollover's aging pass retired
          // one, reverse it (only for players not already retired coming in).
          p.retired && !previouslyRetiredIds.has(p.id) && freshlySignedIds.has(p.id)
            ? { ...p, retired: false }
            : p,
        );

        const retirementNews: NewsItem[] = developedPlayers
          .filter(p => p.retired && !previouslyRetiredIds.has(p.id))
          .filter(p => p.ratings.overall >= 70)
          .map(p => makeNews({
            season: state.season,
            week: 0,
            type: 'milestone',
            playerIds: [p.id],
            headline: `${p.firstName} ${p.lastName} announces retirement after ${p.experience} season${p.experience !== 1 ? 's' : ''}.`,
            isUserTeam: false,
          }));

        const newlyRetiredOnTeam = developedPlayers.filter(
          p => p.retired && !previouslyRetiredIds.has(p.id) && p.teamId !== null,
        );
        const newlyRetiredOnTeamIds = new Set(newlyRetiredOnTeam.map(p => p.id));

        setStep("void-year-processing");
        // Process void years: players whose new year-0 is a void year have their contracts voided
        const voidYearPlayers: { player: typeof developedPlayers[0]; deadCapAmount: number }[] = [];
        for (const p of developedPlayers) {
          if (
            p.teamId &&
            !p.retired &&
            p.contract.contractYears &&
            p.contract.contractYears.length > 0 &&
            p.contract.contractYears[0].isVoidYear
          ) {
            // All remaining prorated bonus accelerates into dead money
            const remainingBonus = getUnamortizedBonus(p.contract);
            voidYearPlayers.push({ player: p, deadCapAmount: Math.round(remainingBonus * 10) / 10 });
          }
        }
        const voidPlayerIds = new Set(voidYearPlayers.map(v => v.player.id));

        // Generate void year news
        const voidNews: NewsItem[] = voidYearPlayers
          .filter(v => v.deadCapAmount > 0)
          .map(v => makeNews({
            season: newSeason,
            week: 0,
            type: 'signing',
            teamId: v.player.teamId!,
            playerIds: [v.player.id],
            headline: `${v.player.firstName} ${v.player.lastName}'s contract voided — $${v.deadCapAmount}M dead money.`,
            isUserTeam: v.player.teamId === state.userTeamId,
          }));

        // Update void players: remove from team, clear contract
        const afterVoidPlayers = developedPlayers.map(p => {
          if (voidPlayerIds.has(p.id)) {
            return {
              ...p,
              teamId: null,
              contract: { salary: 0, yearsLeft: 0, guaranteed: 0, totalYears: 0 },
            };
          }
          return p;
        });

        setStep("roster-pruning");
        // Identify players whose contracts expired (yearsLeft hit 0 after decrement)
        // These should be properly released from their teams
        const expiredContractPlayers = afterVoidPlayers.filter(
          p => p.teamId && !p.retired && !voidPlayerIds.has(p.id) && p.contract.yearsLeft <= 0,
        );
        const expiredContractIds = new Set(expiredContractPlayers.map(p => p.id));

        // Build a global registry of (originalTeamId, year, round) for picks
        // that exist ANYWHERE in the league. The per-team regen below uses
        // this to avoid duplicating a pick that was traded away.
        // Tyler 4/30: previously the regen check looked only at the current
        // team's draftPicks array, so a pick traded to another team would
        // be regenerated and the trade undone. Repro: ARI traded their
        // 2028 R1 to NYG in the 2027 draft; after the rollover, ARI showed
        // back up at pick 10 of the 2028 R1 (their original slot) and NYG
        // also held the pick — duplicate slots, broken draft order.
        const existingPickKeys = new Set<string>();
        for (const team of state.teams) {
          for (const pk of team.draftPicks) {
            existingPickKeys.add(`${pk.originalTeamId}|${pk.year}|${pk.round}`);
          }
        }

        const newTeams = state.teams.map(t => {
          const retiredFromTeam = newlyRetiredOnTeam.filter(p => t.roster.includes(p.id));
          const salaryReduction = retiredFromTeam.reduce((sum, p) => sum + p.contract.salary, 0);
          // Also remove voided players from roster
          const voidedFromTeam = voidYearPlayers.filter(v => t.roster.includes(v.player.id));
          const voidSalaryReduction = voidedFromTeam.reduce((sum, v) => sum + getCapHit(v.player.contract), 0);
          // Remove expired contract players from roster
          const expiredFromTeam = expiredContractPlayers.filter(p => t.roster.includes(p.id));
          const expiredSalaryReduction = expiredFromTeam.reduce((sum, p) => sum + p.contract.salary, 0);
          const voidDeadCapNew: DeadCapEntry[] = voidedFromTeam
            .filter(v => v.deadCapAmount > 0)
            .map(v => ({
              playerName: `${v.player.firstName} ${v.player.lastName}`,
              amount: v.deadCapAmount,
              yearsLeft: 1,
              source: 'void' as const,
              season: newSeason,
            }));
          const voidDeadCapTotal = voidDeadCapNew.reduce((sum, dc) => sum + dc.amount, 0);

          const removedIds = new Set([...newlyRetiredOnTeamIds, ...voidPlayerIds, ...expiredContractIds]);
          const newRoster = t.roster.filter(pid => !removedIds.has(pid));
          // Mirror the same prune on the practice squad so it can't hold
          // ghost ids pointing at retired / voided / expired players.
          // (Auto-roll above keeps PS contracts from expiring, but aging
          // retirements can still land on a PS player.)
          // Also drop any id whose player is missing, already retired or no
          // longer on this team: those rows could not be cut and held a slot.
          const newPracticeSquad = livePracticeSquad(
            { ...t, practiceSquad: (t.practiceSquad ?? []).filter(pid => !removedIds.has(pid)) },
            afterVoidPlayers,
          );
          // Remove retired + voided from depth chart, then re-sort all positions by OVR
          const newDepthChart = POSITIONS.reduce<Record<Position, string[]>>((acc, pos) => {
            const active = (t.depthChart[pos] ?? []).filter(pid => !removedIds.has(pid));
            // Re-sort by OVR descending so best players are starters
            const at = (id: string) => {
              const pl = afterVoidPlayers.find(p => p.id === id);
              return pl ? ratingAtPosition(pl, pos) : 0;
            };
            acc[pos] = active.sort((a, b) => at(b) - at(a));
            return acc;
          }, {} as Record<Position, string[]>);
          // Expire dead cap entries (decrement years, remove expired)
          const updatedDeadCap = [...(t.deadCap ?? []), ...voidDeadCapNew]
            .map(dc => ({ ...dc, yearsLeft: dc.yearsLeft - 1 }))
            .filter(dc => dc.yearsLeft > 0);
          // Remove expired dead cap from payroll
          const expiredDeadCap = (t.deadCap ?? []).filter(dc => dc.yearsLeft <= 1);
          const deadCapRelief = expiredDeadCap.reduce((sum, dc) => sum + dc.amount, 0);

          // Compute revenue based on previous season performance
          const teamPlayers = developedPlayers.filter(p => p.teamId === t.id && !p.retired);
          const starCount = teamPlayers.filter(p => p.ratings.overall >= 80).length;
          const marketSize = MARKET_SIZES[t.abbreviation] ?? 1.0;
          const wins = t.record.wins;
          const tickets = Math.round(80 * marketSize * (1 + wins / 20) * 10) / 10;
          const merchandise = Math.round(25 * (1 + starCount * 0.15) * marketSize * 10) / 10;
          const tvDeal = 120;
          const totalRevenue = Math.round((tickets + merchandise + tvDeal) * 10) / 10;

          const updatedTeam = {
            ...t,
            record: emptyRecord(),
            roster: newRoster,
            practiceSquad: newPracticeSquad,
            deadCap: updatedDeadCap,
          };
          // For user team: freeze payroll so cap space stays consistent from end of FA
          // through the regular season. advanceToResigning will recalculate next offseason.
          // For AI teams: recalculate normally since they don't show cap to the user.
          const frozenPayroll = t.id === state.userTeamId
            ? t.totalPayroll
            : recalculateTeamPayroll(updatedTeam, afterVoidPlayers);

          // IR ends with the season. The aging pass above cleared every
          // player's onIR flag and injury, so bring the team's IR players back
          // onto the active roster, depth chart and payroll here. Without this
          // they stayed on the team by teamId but in no roster list: the Roster
          // page showed them as healthy active players while Free Agency's
          // position breakdown, the roster count and payroll left them out
          // (Tyler 11/28: 3 TEs on the roster, sidebar said 2/3).
          const irReturn = returnInjuredReserveToRoster(
            {
              ...updatedTeam,
              totalPayroll: frozenPayroll,
              depthChart: newDepthChart,
              injuredReserve: (t.injuredReserve ?? []).filter(pid => !removedIds.has(pid)),
            },
            afterVoidPlayers,
          ).team;
          const totalPayroll = irReturn.totalPayroll;

          return {
            ...updatedTeam,
            roster: irReturn.roster,
            injuredReserve: irReturn.injuredReserve,
            totalPayroll,
            depthChart: irReturn.depthChart,
            franchiseTagUsed: false,
            revenue: { tickets, merchandise, tvDeal, total: totalRevenue },
            // Add picks for new season + next year (ensure 2 future years always exist).
            // Per-round granularity against a league-wide registry: only generate
            // (originalTeamId=t.id, year, round) entries that don't exist anywhere.
            // This preserves picks the team traded away — they live in the new
            // owner's array but still exist in the league, so we skip regen.
            draftPicks: [
              ...t.draftPicks,
              ...[newSeason, newSeason + 1, newSeason + 2].flatMap(yr =>
                [1, 2, 3, 4, 5, 6, 7]
                  .filter(round => !existingPickKeys.has(`${t.id}|${yr}|${round}`))
                  .map(round => ({
                    id: uuid(),
                    year: yr,
                    round,
                    originalTeamId: t.id,
                    ownerTeamId: t.id,
                  })),
              ),
            ],
          };
        });

        const finalPlayers = afterVoidPlayers.map(p => {
          if (p.retired && !previouslyRetiredIds.has(p.id)) return { ...p, teamId: null };
          if (expiredContractIds.has(p.id)) return { ...p, teamId: null };
          return p;
        });

        // Populate retired players in the season summary (notable retirees only)
        const newlyRetiredAll = developedPlayers.filter(
          p => p.retired && !previouslyRetiredIds.has(p.id),
        );
        newSummary.retiredPlayers = newlyRetiredAll
          .filter(p => p.ratings.overall >= 65 || p.experience >= 5)
          .sort((a, b) => b.ratings.overall - a.ratings.overall)
          .map(p => ({
            playerId: p.id,
            name: `${p.firstName} ${p.lastName}`,
            position: p.position,
            teamId: p.teamId ?? '',
            age: p.age,
          }));

        // Cap growth already applied in advanceToResigning — no double-apply
        let grownTeams = newTeams;

        // Ensure no team starts short-handed: fill roster gaps with minimum-salary players
        const allPlayersForNewSeason = [...finalPlayers];
        for (let ti = 0; ti < grownTeams.length; ti++) {
          const team = grownTeams[ti];
          const teamRoster = allPlayersForNewSeason.filter(p => p.teamId === team.id && !p.retired);
          for (const pos of POSITIONS) {
            const posCount = teamRoster.filter(p => p.position === pos).length;
            const needed = ROSTER_LIMITS[pos].min - posCount;
            if (needed <= 0) continue;
            for (let j = 0; j < needed; j++) {
              const fill = generatePlayer(pos, 42 + Math.random() * 15, {
                age: 23 + Math.floor(Math.random() * 5),
                experience: 0,
                teamId: team.id,
              });
              fill.contract = { salary: LEAGUE_MINIMUM_SALARY, yearsLeft: 1, guaranteed: 0, totalYears: 1 };
              allPlayersForNewSeason.push(fill);
              const newChart = { ...team.depthChart };
              newChart[pos] = [...(newChart[pos] ?? []), fill.id];
              grownTeams = grownTeams.map((t, idx) =>
                idx === ti
                  ? { ...t, roster: [...t.roster, fill.id], totalPayroll: t.totalPayroll + LEAGUE_MINIMUM_SALARY, depthChart: newChart }
                  : t,
              );
            }
          }
        }

        // AI Contract Restructuring — win-now AI teams restructure to create cap space
        const aiRestructureNews: NewsItem[] = [];
        for (let ti = 0; ti < grownTeams.length; ti++) {
          const team = grownTeams[ti];
          if (team.id === state.userTeamId) continue; // Skip user team

          const capSpace = team.salaryCap - team.totalPayroll;
          const isContender = team.record.wins >= 9; // Won 9+ games last season
          if (!isContender || capSpace > 20) continue; // Only cap-strapped contenders

          const teamPlayers = allPlayersForNewSeason
            .filter(p => p.teamId === team.id && !p.retired && p.contract.yearsLeft >= 3 && p.contract.salary >= 8);

          let restructureCount = 0;
          for (const player of teamPlayers) {
            if (restructureCount >= 3) break; // Max 3 restructures per team
            if (Math.random() > 0.30) continue; // 30% chance per eligible player

            const contractYears = player.contract.contractYears
              ? player.contract.contractYears.map(y => ({ ...y }))
              : materializeContractYears(player.contract);

            const currentBase = contractYears[0].baseSalary;
            const leagueMin = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).leagueMinSalary ?? LEAGUE_MINIMUM_SALARY;
            const maxConversion = Math.max(0, currentBase - leagueMin);
            if (maxConversion < 2) continue;

            // AI converts 40-60% of base salary
            const conversionPct = 0.40 + Math.random() * 0.20;
            const conversionAmount = Math.round(Math.min(maxConversion, currentBase * conversionPct) * 10) / 10;

            // AI adds 0-2 void years
            const existingVoid = player.contract.voidYears ?? 0;
            const voidToAdd = Math.min(2, 3 - existingVoid, Math.floor(Math.random() * 3));

            // Apply restructure
            for (let v = 0; v < voidToAdd; v++) {
              contractYears.push({ baseSalary: 0, proratedBonus: 0, isVoidYear: true });
            }
            const totalYrs = contractYears.length;
            const proratedPerYear = Math.round((conversionAmount / totalYrs) * 100) / 100;
            contractYears[0] = { ...contractYears[0], baseSalary: contractYears[0].baseSalary - conversionAmount };
            for (let y = 0; y < contractYears.length; y++) {
              contractYears[y] = { ...contractYears[y], proratedBonus: contractYears[y].proratedBonus + proratedPerYear };
            }

            const newCapHit = Math.round((contractYears[0].baseSalary + contractYears[0].proratedBonus) * 100) / 100;
            const capDelta = newCapHit - player.contract.salary;

            // Update player
            const pi = allPlayersForNewSeason.findIndex(p => p.id === player.id);
            if (pi >= 0) {
              allPlayersForNewSeason[pi] = {
                ...allPlayersForNewSeason[pi],
                lastRestructuredSeason: newSeason,
                contract: {
                  ...player.contract,
                  salary: newCapHit,
                  yearsLeft: contractYears.length,
                  contractYears,
                  voidYears: existingVoid + voidToAdd,
                  restructureHistory: [
                    ...(player.contract.restructureHistory ?? []),
                    { season: newSeason, amountConverted: conversionAmount, voidYearsAdded: voidToAdd, proratedPerYear },
                  ],
                },
              };
            }

            // Update team payroll
            grownTeams = grownTeams.map((t, idx) =>
              idx === ti ? { ...t, totalPayroll: Math.max(0, t.totalPayroll + capDelta) } : t,
            );

            aiRestructureNews.push(makeNews({
              season: newSeason, week: 0, type: 'signing',
              teamId: team.id, playerIds: [player.id],
              headline: `${team.city} restructured ${player.firstName} ${player.lastName}'s contract, converting $${conversionAmount}M to signing bonus.`,
              isUserTeam: false,
            }));

            restructureCount++;
          }
        }

        setStep("schedule-generation");
        const newSchedule = generateSchedule(grownTeams, newSeason);

        // Final AI signing sweep: any unsigned player OVR >= 50 gets picked up
        // This prevents good players from sitting unsigned at season start
        const remainingFAs = allPlayersForNewSeason
          .filter(p => !p.teamId && !p.retired && !(p.draftYear != null && p.draftYear >= newSeason && p.experience === 0))
          .sort((a, b) => b.ratings.overall - a.ratings.overall);

        for (const fa of remainingFAs) {
          if (fa.ratings.overall < 50) break; // Only sign 50+ OVR players
          // Find a team with cap space and need at this position
          const targetTeam = grownTeams
            .filter(t => t.id !== state.userTeamId)
            .map(t => {
              const rosterCount = allPlayersForNewSeason.filter(p => p.teamId === t.id && !p.retired).length;
              const posCount = allPlayersForNewSeason.filter(p => p.teamId === t.id && !p.retired && p.position === fa.position).length;
              const capSpace = t.salaryCap - t.totalPayroll;
              const minNeeded = ROSTER_LIMITS[fa.position].min - posCount;
              return { team: t, rosterCount, posCount, capSpace, minNeeded };
            })
            .filter(({ capSpace }) => capSpace >= LEAGUE_MINIMUM_SALARY)
            .sort((a, b) => {
              // Prioritize: position need, then most cap space
              if (a.minNeeded > 0 && b.minNeeded <= 0) return -1;
              if (b.minNeeded > 0 && a.minNeeded <= 0) return 1;
              return b.capSpace - a.capSpace;
            })[0];

          if (!targetTeam) continue;
          const sal = Math.round(Math.max(LEAGUE_MINIMUM_SALARY, Math.min(
            estimateSalary(fa.ratings.overall, fa.position, fa.age, fa.potential) * 0.5,
            targetTeam.capSpace
          )) * 10) / 10;
          const years = fa.age >= 32 ? 1 : fa.age >= 28 ? 2 : 3;

          // Sign the player
          const faIdx = allPlayersForNewSeason.findIndex(p => p.id === fa.id);
          if (faIdx >= 0) {
            allPlayersForNewSeason[faIdx] = {
              ...allPlayersForNewSeason[faIdx],
              teamId: targetTeam.team.id,
              contract: { salary: sal, yearsLeft: years, guaranteed: generateGuaranteed(sal, years), totalYears: years, offseasonSigned: true },
            };
          }
          const teamIdx = grownTeams.findIndex(t => t.id === targetTeam.team.id);
          if (teamIdx >= 0) {
            const t = grownTeams[teamIdx];
            grownTeams[teamIdx] = {
              ...t,
              roster: [...t.roster, fa.id],
              totalPayroll: t.totalPayroll + sal,
              depthChart: insertIntoDepthChart(t.depthChart, fa.position, fa.id, allPlayersForNewSeason),
            };
          }
        }

        // Preserve unsigned players as free agents for in-season signings
        // Exclude future draft prospects — they should only be available via the draft
        const unsignedPlayerIds = allPlayersForNewSeason
          .filter(p => !p.teamId && !p.retired && !(p.draftYear != null && p.draftYear >= newSeason && p.experience === 0))
          .map(p => p.id);

        // Generate street free agents so there's always a pool for in-season signings.
        // Always inject at least 50 fresh sub-55 OVR depth bodies regardless of how
        // many mid-tier vets are already in the pool — otherwise users with lots of
        // accumulated unsigned vets see ONLY mid-tier and never any cheap depth.
        const streetFATarget = 80;
        const currentFACount = unsignedPlayerIds.length;
        const lowDepthMin = 50;
        const streetFACount = Math.max(lowDepthMin, streetFATarget - currentFACount);
        const streetFAs: import('@/types').Player[] = [];
        if (streetFACount > 0) {
          for (let i = 0; i < streetFACount; i++) {
            const pos = POSITIONS[Math.floor(Math.random() * POSITIONS.length)];
            // Skewed low: 70% camp bodies (38-50 OVR), 30% depth (50-60).
            // These are the cheap signings users actually need at season start.
            const tierRoll = Math.random();
            const talentMean = tierRoll < 0.70
              ? 38 + Math.random() * 12  // 70% camp body (38-50)
              : 50 + Math.random() * 10; // 30% depth (50-60)
            const p = generatePlayer(pos, talentMean, {
              age: 23 + Math.floor(Math.random() * 8),
              experience: Math.floor(Math.random() * 5),
              teamId: null,
            });
            p.contract = { salary: LEAGUE_MINIMUM_SALARY, yearsLeft: 0, guaranteed: 0, totalYears: 0 };
            streetFAs.push(p);
          }
          allPlayersForNewSeason.push(...streetFAs);
        }

        setStep("fa-pool-finalization");
        // Set-dedup defensively. unsignedPlayerIds + streetFAs IDs are disjoint
        // by construction today (street FAs are pushed to allPlayersForNewSeason
        // AFTER unsignedPlayerIds is computed), but if allPlayersForNewSeason
        // ever carries duplicate player entries from upstream — which is the
        // only remaining way the season-2 FA pool could show the same player
        // multiple times — the Set guarantees one ID per player.
        const seasonFreeAgents = Array.from(new Set([...unsignedPlayerIds, ...streetFAs.map(p => p.id)]));

        // Coach progression and AI coaching carousel
        const coachProgress = progressCoaches(grownTeams, newSeason);
        const coachCarousel = processCoachingCarousel(coachProgress.teams, state.userTeamId, newSeason);
        const coachNews: import('@/types').NewsItem[] = [...coachProgress.news, ...coachCarousel.news].map(headline =>
          makeNews({ season: newSeason, week: 0, type: 'signing', headline, isUserTeam: false }),
        );
        setStep("coach-carousel");
        const teamsAfterCoaches = coachCarousel.teams;

        const numPreseasonGames = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).preseasonGames ?? 3;
        const enterPreseason = numPreseasonGames > 0;
        setStep("preseason-setup");
        const preseasonSchedule = enterPreseason ? generatePreseasonSchedule(teamsAfterCoaches, numPreseasonGames, newSeason) : undefined;
        setStep("final-state-commit");

        setSubstep("commit:set-main:start");
        set({
          season: newSeason,
          week: enterPreseason ? 0 : 1,
          phase: enterPreseason ? 'preseason' : 'regular',
          preseasonSchedule,
          preseasonWeek: enterPreseason ? 1 : 0,
          players: reconcileJerseys(allPlayersForNewSeason, teamsAfterCoaches),
          teams: teamsAfterCoaches,
          schedule: newSchedule,
          // A draft that ended with picks unused (class ran out) must not
          // leave its order behind in the new season.
          draftOrder: [],
          draftResults: [],
          draftPickOrder: undefined,
          currentDraftYear: undefined,
          freeAgents: seasonFreeAgents,
          faDay: 0,
          faRefusals: [],
          playoffBracket: null,
          playoffSeeds: null,
          playoffInjuryRound: undefined,
          newsItems: [...retirementNews, ...voidNews, ...aiRestructureNews, ...coachNews, ...(() => {
            // Generate preseason news
            const preseasonNews: NewsItem[] = [];
            const userT = grownTeams.find(t => t.id === state.userTeamId);
            const userRoster = allPlayersForNewSeason.filter(p => p.teamId === state.userTeamId && !p.retired);
            if (userT) {
              const avgOvr = userRoster.length > 0 ? Math.round(userRoster.reduce((s, p) => s + p.ratings.overall, 0) / userRoster.length) : 60;
              preseasonNews.push(makeNews({
                season: newSeason, week: 0, type: 'system', teamId: state.userTeamId,
                headline: `Season ${newSeason} Preview: ${userT.city} ${userT.name}`,
                body: `The ${userT.name} enter the season with a roster averaging ${avgOvr} OVR across ${userRoster.length} players. ${avgOvr >= 70 ? 'This is a playoff-caliber squad.' : avgOvr >= 63 ? 'A competitive roster with room to grow.' : 'A rebuilding year — development is key.'}`,
                isUserTeam: true,
              }));
              // Top rookies
              const rookies = userRoster.filter(makeRookieTest(allPlayersForNewSeason, newSeason)).sort((a, b) => b.ratings.overall - a.ratings.overall);
              if (rookies.length > 0) {
                const top = rookies[0];
                preseasonNews.push(makeNews({
                  season: newSeason, week: 0, type: 'system', teamId: state.userTeamId, playerIds: [top.id],
                  headline: `Rookie Watch: ${top.firstName} ${top.lastName} (${top.position}, ${top.ratings.overall} OVR)`,
                  body: `The ${top.position} ${top.draftPick ? `was picked #${top.draftPick} overall` : 'signed as a free agent'} and is expected to contribute immediately.`,
                  isUserTeam: true,
                }));
              }
            }
            // Power rankings headline
            const ranked = [...grownTeams].sort((a, b) => {
              const aRoster = allPlayersForNewSeason.filter(p => p.teamId === a.id && !p.retired);
              const bRoster = allPlayersForNewSeason.filter(p => p.teamId === b.id && !p.retired);
              const aAvg = aRoster.length > 0 ? aRoster.reduce((s, p) => s + p.ratings.overall, 0) / aRoster.length : 0;
              const bAvg = bRoster.length > 0 ? bRoster.reduce((s, p) => s + p.ratings.overall, 0) / bRoster.length : 0;
              return bAvg - aAvg;
            });
            const top3 = ranked.slice(0, 3);
            preseasonNews.push(makeNews({
              season: newSeason, week: 0, type: 'system',
              headline: `Preseason Power Rankings: ${top3.map((t, i) => `${i + 1}. ${t.abbreviation}`).join(', ')}`,
              body: `The ${top3[0]?.city} ${top3[0]?.name} are the preseason favorites heading into Season ${newSeason}.`,
              isUserTeam: false,
            }));
            return preseasonNews;
          })()],
          seasonHistory: state.seasonHistory.some(s => s.season === state.season)
            ? state.seasonHistory.map(s => s.season === state.season ? newSummary : s)
            : [...state.seasonHistory, newSummary],
          resigningPlayers: [],
          holdoutDemands: [],
          tradeProposals: [],
          draftScoutingData: {},
          finalsMvpPlayerId: null, allStarGame: null,
          weeklyRecaps: [],
          tradeRumors: [],
          socialPosts: (state.socialPosts ?? []).filter(p => state.season - p.timestamp.season <= 2),
          rivalries: decayRivalries(state.rivalries ?? []),
          extensionsUsedThisSeason: 0,
          retiredSigningsThisSeason: 0,
          pendingFarewells: [],
          // BS Mode: compute QB tiers at season start
          ...(state.leagueSettings?.bsMode ? {
            qbTiers: computeLeagueQBTiers(grownTeams, allPlayersForNewSeason),
          } : { qbTiers: undefined }),
        });
        setSubstep("commit:set-main:end");

        // Player Arcs: induct this offseason's Hall of Fame class. Runs on the
        // committed league so last season's stats are in the season logs, and
        // never stops a rollover.
        try {
          const committed = get();
          const hofClass = inductClass({
            season: state.season,
            players: committed.players,
            champions: committed.champions,
            seasonHistory: committed.seasonHistory,
            hallOfFame: committed.hallOfFame,
          }, newSeason);
          if (hofClass.length > 0) {
            const names = hofClass.map(e => `${e.name} (${e.position})`).join(', ');
            set({
              hallOfFame: [...(committed.hallOfFame ?? []), ...hofClass],
              pendingHofClass: newSeason,
              newsItems: [...committed.newsItems, makeNews({
                season: newSeason, week: 0, type: 'milestone',
                playerIds: hofClass.map(e => e.playerId),
                headline: `Hall of Fame Class of ${newSeason}: ${hofClass.length} inducted`,
                body: names,
                isUserTeam: false,
              })],
            });
          }
        } catch { /* no class is better than no new season */ }

        // BS Mode: generate QB Pyramid news
        if (state.leagueSettings?.bsMode) {
          setSubstep("commit:qb-pyramid:start");
          const freshState = get();
          const tiers = freshState.qbTiers ?? {};
          const elites = Object.entries(tiers).filter(([, v]) => v.tier === 'Elite' || v.tier === 'Franchise');
          if (elites.length > 0) {
            const names = elites.map(([tid, v]) => {
              const qb = freshState.players.find(p => p.id === v.playerId);
              const tm = freshState.teams.find(t => t.id === tid);
              return `${qb?.firstName} ${qb?.lastName} (${tm?.abbreviation}, ${v.tier})`;
            }).join(', ');
            set({ newsItems: [...freshState.newsItems, makeNews({
              season: newSeason, week: 0, type: 'system',
              headline: `QB Tier Pyramid: ${elites.length} Elite/Franchise QBs this season`,
              body: names,
              isUserTeam: false,
            })] });
          }
          setSubstep("commit:qb-pyramid:end");
        }

        // Auto-cut every AI team to the 53-man limit. The USER's team is
        // deliberately skipped so the user can manage their own cuts via the
        // /post-draft-cuts flow (or the roster page) and optionally demote
        // to PS instead of outright releasing — previous behavior silently
        // deleted the lowest-OVR signings which was tofftanaut's 4/19 report.
        //
        // Vector 2 fix (bige08676 2032-save rollover hang; diagnostic msgs
        // 1512388988659564705 + 1512516309475397744): this used to call the
        // per-team autoCutToRosterLimit(t.id) action once per team, and EACH
        // call re-scanned + rebuilt the whole-league players[] array (read
        // filter + write map + salary filter), so the autocut phase cost was
        // O(teams × players). players[] grows every season because retired
        // records are never purged, so the per-tick cost climbed year over
        // year until it crossed the rollover watchdog budget (bige's sliding
        // tail-team hang + the 80+ roster-size anomalies). This bulk pass
        // builds a player index ONCE and applies all cuts in a SINGLE
        // write-back — O(players + Σroster) total instead of O(teams ×
        // players). The public autoCutToRosterLimit action is unchanged (the
        // roster page + fresh-league init still use it); only the rollover
        // hot path is rerouted through this inline bulk variant.
        setSubstep("commit:autocut:start");
        const userId = get().userTeamId;
        const autocutState = get();
        const acRosterLimitOn =
          (autocutState.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).rosterLimitEnabled !== false;
        const AC_ROSTER_CAP = 53;
        try {
          if (acRosterLimitOn) {
            const playersById = new Map(autocutState.players.map(p => [p.id, p]));
            const cutsByTeam = new Map<string, string[]>();
            const allCutIds = new Set<string>();
            let autocutIdx = 0;

            // Pass 1 — compute cuts per team (O(roster) via the index). No
            // store write here, so this loop cannot hit the Supabase auth
            // lock-steal (that only fires from set()); the swallow now wraps
            // the single write-back below.
            for (const t of autocutState.teams) {
              const tickAbbr = t.abbreviation ?? t.id;
              setSubstep(`commit:autocut:tick:${autocutIdx}:${tickAbbr}`);
              autocutIdx++;
              if (t.id === userId) continue;

              const tickStart = typeof performance !== 'undefined' ? performance.now() : 0;
              const tickRosterSize = t.roster?.length ?? 0;
              recordTickRosterSize(t.id, tickAbbr, tickRosterSize);

              // Only the active 53 count toward the cap; PS players live on
              // team.practiceSquad and must not be cut. Read via the index so
              // this is O(roster), not O(all players).
              const seen = new Set<string>();
              const teamPlayers: Player[] = [];
              for (const id of t.roster) {
                if (seen.has(id)) continue;
                seen.add(id);
                const p = playersById.get(id);
                if (p && !p.retired) teamPlayers.push(p);
              }
              if (teamPlayers.length <= AC_ROSTER_CAP) {
                if (typeof performance !== 'undefined') {
                  recordTickTiming(t.id, tickAbbr, performance.now() - tickStart);
                }
                continue;
              }

              // Sort by OVR ascending but PROTECT position minimums — never
              // cut a player if their position would drop below
              // ROSTER_LIMITS.min (otherwise backup RBs get cut and RB1 ends
              // up with 100% of carries → 2k+ rushing-yard seasons).
              const posCount: Record<string, number> = {};
              for (const p of teamPlayers) posCount[p.position] = (posCount[p.position] ?? 0) + 1;
              const sorted = [...teamPlayers].sort((a, b) => a.ratings.overall - b.ratings.overall);
              const cuts: string[] = [];
              const needToCut = teamPlayers.length - AC_ROSTER_CAP;
              for (const p of sorted) {
                if (cuts.length >= needToCut) break;
                const posMin = ROSTER_LIMITS[p.position]?.min ?? 1;
                if ((posCount[p.position] ?? 0) <= posMin) continue; // protect position minimum
                cuts.push(p.id);
                posCount[p.position] = (posCount[p.position] ?? 1) - 1;
              }
              if (cuts.length > 0) {
                cutsByTeam.set(t.id, cuts);
                for (const id of cuts) allCutIds.add(id);
              }
              if (typeof performance !== 'undefined') {
                recordTickTiming(t.id, tickAbbr, performance.now() - tickStart);
              }
            }

            // Pass 2 — apply every team's cuts in ONE write-back. This is the
            // single O(players) pass that replaces the former O(teams ×
            // players) churn.
            if (allCutIds.size > 0) {
              setSubstep("commit:autocut:writeback");
              const updatedPlayers = autocutState.players.map(p => {
                if (!allCutIds.has(p.id)) return p;
                return {
                  ...p,
                  teamId: null,
                  onIR: false,
                  contract: {
                    salary: p.contract.salary,
                    yearsLeft: p.contract.yearsLeft,
                    guaranteed: p.contract.guaranteed,
                    totalYears: p.contract.totalYears,
                  },
                };
              });
              const updatedTeams = autocutState.teams.map(t => {
                const cuts = cutsByTeam.get(t.id);
                if (!cuts || cuts.length === 0) return t;
                const cutSet = new Set(cuts);
                const salaryFreed = cuts.reduce(
                  (s, id) => s + (playersById.get(id)?.contract.salary ?? 0),
                  0,
                );
                const chart = POSITIONS.reduce<Record<Position, string[]>>((acc, pos) => {
                  acc[pos] = (t.depthChart[pos] ?? []).filter(id => !cutSet.has(id));
                  return acc;
                }, {} as Record<Position, string[]>);
                return {
                  ...t,
                  roster: t.roster.filter(id => !cutSet.has(id)),
                  totalPayroll: Math.max(0, t.totalPayroll - salaryFreed),
                  depthChart: chart,
                };
              });
              try {
                set({
                  players: updatedPlayers,
                  teams: updatedTeams,
                  freeAgents: [...autocutState.freeAgents, ...allCutIds],
                });
              } catch (e) {
                const msg = e instanceof Error ? e.message : String(e);
                const isLockSteal =
                  e instanceof Error && e.name === "AbortError" && /steal/i.test(msg);
                if (!isLockSteal) throw e;
                // bige08676 5/30 23:42-23:43 UTC dumps (msgs 1510428338920099993
                // + 1510428509418422343): Supabase auth lock-steal can land on
                // the rollover write. PR #59 caught it at the window listener;
                // swallow ONLY the lock-steal here so the season still advances
                // (the autocut is best-effort and re-runs next rollover). The
                // window listener still records gg-rollover-recoverable-error.
                // Any other throw still surfaces.
                console.warn(
                  `[startNewSeason] autocut write-back hit recoverable lock-steal; skipping cuts this rollover`,
                  msg,
                );
              }
            }
          }
        } finally {
          // Advance the substep even if the write aborted so /diagnostics
          // accurately reflects "made it past autocut".
          setSubstep("commit:autocut:end");
        }
        } catch (error) {
          // Surface the underlying offseason exception in three places so
          // we can diagnose seed-specific failures (bige08676 + marioalsosa
          // 5/17 cross-tester):
          //   (a) browser console
          //   (b) news feed (persisted across reloads)
          //   (c) localStorage breadcrumb (survives even if Zustand state is
          //       unrecoverable — testers without devtools can paste this)
          // Force phase to "regular" so the user is no longer visually
          // trapped on /draft-recap. The season counter still advances
          // to keep playable-state coherent.
          console.error(`[startNewSeason] offseason rollover failed at step: ${currentStep}`, error);
          const errMsg = error instanceof Error ? error.message : String(error);
          const errStack = error instanceof Error && error.stack
            ? error.stack.split("\n").slice(0, 6).join("\n")
            : undefined;
          try {
            localStorage.setItem('gg-rollover-error', JSON.stringify({
              ts: new Date().toISOString(),
              step: currentStep,
              error: errMsg,
              stack: errStack,
              entrySeason,
              entryPhase,
              preflightWarnings,
            }));
          } catch { /* localStorage best-effort */ }
          const errState = get();
          // Split the recovery set() into two passes: (1) advance phase +
          // season FIRST so the user is navigable even if (2) below throws,
          // (2) append the diagnostic news entry. If (2) fails on a future
          // regression, at least the user can navigate to /roster.
          try {
            set({ phase: "regular", week: 1, season: errState.season + 1 });
          } catch (phaseErr) {
            console.error('[startNewSeason] recovery phase-advance also failed', phaseErr);
          }
          try {
            const after = get();
            set({
              newsItems: [
                ...after.newsItems,
                makeNews({
                  season: after.season,
                  week: 0,
                  type: "system",
                  headline: `Season rollover hit an error at step: ${currentStep}`,
                  body: `Failed step: ${currentStep}\n\nError: ${errMsg}` + (errStack ? "\n\nStack (first 6 frames):\n" + errStack : "") + (preflightWarnings.length > 0 ? "\n\nPre-flight warnings:\n" + preflightWarnings.join("\n") : ""),
                  isUserTeam: false,
                }),
              ],
            });
          } catch (newsErr) {
            console.error('[startNewSeason] recovery news-append also failed', newsErr);
          }
        }
        } catch (outerErr) {
          // 5/25: outer-throw catcher — anything that escapes the inner
          // recovery catch lands here. Surface as a distinct breadcrumb so
          // we can tell apart "rollover recovery worked" vs "recovery itself
          // threw" on a future paste.
          outerThrow = outerErr;
          console.error('[startNewSeason] outer throw escaped recovery:', outerErr);
          try {
            localStorage.setItem('gg-rollover-outer-throw', JSON.stringify({
              ts: new Date().toISOString(),
              step: currentStep,
              error: outerErr instanceof Error ? outerErr.message : String(outerErr),
              stack: outerErr instanceof Error ? outerErr.stack?.split('\n').slice(0, 6).join('\n') : undefined,
            }));
          } catch { /* best-effort */ }
        } finally {
          // Successful exit breadcrumb — easy diagnostic for testers retesting:
          // if rollover entry localStorage is set but exit isn't, the JS
          // engine never reached the bottom of this function (the finally
          // wrapper added 5/25 closes the prior gap where a throw outside
          // the inner try/catch left exit absent ambiguously).
          try {
            localStorage.setItem('gg-rollover-exit', JSON.stringify({
              ts: new Date().toISOString(),
              season: get().season,
              phase: get().phase,
              lastStep: currentStep,
              outerThrew: outerThrow !== undefined,
            }));
          } catch { /* best-effort */ }
        }
      },

      updateLeagueSettings: (updates: Partial<LeagueSettings>) => {
        const state = get();
        const newSettings = { ...(state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS), ...updates };
        // If salaryCap changed, update all teams
        const oldSettings = state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS;
        let updatedTeams = state.teams;
        if (updates.salaryCap !== undefined && updates.salaryCap !== oldSettings.salaryCap) {
          updatedTeams = state.teams.map(t => ({ ...t, salaryCap: updates.salaryCap! }));
        }
        // BS Mode: assign personalities to existing players when first enabled
        let updatedPlayers = state.players;
        if (newSettings.bsMode && !oldSettings.bsMode) {
          updatedPlayers = state.players.map(p => {
            if (p.personality) return p;
            // Deterministic hash from player ID
            let h = 0;
            for (let i = 0; i < (p.id?.length ?? 0); i++) h = ((h << 5) - h + p.id.charCodeAt(i)) | 0;
            const roll = (Math.abs(h) % 100) / 100;
            const personality: import('@/types').PersonalityTrait =
              roll < 0.08 ? 'irrational_confidence' :
              roll < 0.20 ? 'clutch' :
              roll < 0.30 ? 'pressure_fold' : 'steady';
            return { ...p, personality };
          });
        }
        // Draft Class Strength changed: redo the cached Draft Preview sample so its
        // grades match the class the next draft will generate. Left alone once the
        // class exists (draft phase), since that class is not regenerated.
        const strengthChanged = (newSettings.draftClassStrength ?? 'normal') !== (oldSettings.draftClassStrength ?? 'normal');
        const refreshedPreview = strengthChanged && state.draftClassPreview && state.phase !== 'draft'
          ? { draftClassPreview: generateDraftClassPreview(state.draftClassPreview.season, newSettings.draftClassStrength) }
          : {};
        set({ leagueSettings: newSettings, teams: updatedTeams, players: updatedPlayers, ...refreshedPreview });
      },

      initLiveScoreboard: (excludeGameId: string) => {
        const state = get();
        if (state.phase !== 'regular') return;
        const weekGames = state.schedule.filter(
          g => g.week === state.week && !g.played && g.id !== excludeGameId,
        );
        if (weekGames.length === 0) {
          if (state.liveScoreboard) set({ liveScoreboard: null });
          return;
        }
        // Idempotent: keep an existing stash for this exact week so scores stay
        // stable while the user watches (don't reshuffle on every re-render).
        const existing = state.liveScoreboard;
        if (existing && existing.week === state.week && weekGames.every(g => existing.results[g.id])) return;
        const resortedTeams = resortAiDepthCharts(state);
        const results: Record<string, GameResult> = {};
        const splits: Record<string, { home: number[]; away: number[] }> = {};
        for (const game of weekGames) {
          const r = simulateScheduledGame(state, resortedTeams, game);
          results[game.id] = { ...r, played: true };
          splits[game.id] = splitsFromResult({ ...r, id: game.id });
        }
        set({ liveScoreboard: { week: state.week, results, splits } });
      },

      commitLiveGame: (result: GameResult, matchupId?: string) => {
        const state = get();

        // Check if this is a playoff game
        const isPlayoff = !!matchupId && !!state.playoffBracket?.find(m => m.id === matchupId);

        if (isPlayoff && state.playoffBracket && state.playoffSeeds) {
          // --- Playoff game commit ---
          // Use strict `>` — on a tied result (degenerate state in playoffs;
          // OT should always produce a winner now via the playByPlay
          // events-cap bailout), don't silently default to the home team.
          // Anonymous tester 5/2 ~20:10 UTC: 21-21 final with the away team
          // (Jets) named SB champion when the user actually won the OT walk-
          // off — the previous `>=` defaulted ties to home, but the SB had
          // Jets as home in that league, surfacing as the wrong champion.
          let winnerId: string;
          if (result.homeScore > result.awayScore) {
            winnerId = result.homeTeamId;
          } else if (result.awayScore > result.homeScore) {
            winnerId = result.awayTeamId;
          } else {
            // Tied playoff result — log loudly and pick deterministically by
            // home so the bracket can advance, but the warn surfaces the
            // upstream engine bug if it ever fires.
            console.error('[commitLiveGame] tied playoff result — should not happen post-OT', { matchupId, homeScore: result.homeScore, awayScore: result.awayScore });
            winnerId = result.homeTeamId;
          }
          let bracket = state.playoffBracket.map(m =>
            m.id === matchupId ? { ...m, homeScore: result.homeScore, awayScore: result.awayScore, winnerId } : { ...m },
          );
          bracket = propagateWinner(bracket, matchupId, winnerId, state.playoffSeeds);

          let champions = state.champions ?? [];
          let newsItems = state.newsItems;
          let finalsMvpPlayerId = state.finalsMvpPlayerId;

          // Check if this was the Championship game
          const superBowl = bracket.find(m => m.id === 'championship');
          if (superBowl?.winnerId && !champions.find(c => c.season === state.season)) {
            champions = [...champions, { season: state.season, teamId: superBowl.winnerId }];
            const champTeam = state.teams.find(t => t.id === superBowl.winnerId);
            if (champTeam) {
              newsItems = [...newsItems, makeNews({
                season: state.season, week: 99, type: 'milestone', teamId: champTeam.id,
                headline: `${champTeam.city} ${champTeam.name} win The Championship ${state.season}!`,
                isUserTeam: champTeam.id === state.userTeamId,
              })];
            }
            if (matchupId === 'championship') {
              const winnerRoster = state.players.filter(p => p.teamId === winnerId);
              const winnerIds = new Set(winnerRoster.map(p => p.id));
              let bestScore = -1;
              let bestId = '';
              for (const [pid, stats] of Object.entries(result.playerStats ?? {})) {
                if (!winnerIds.has(pid)) continue;
                const s = stats as Partial<PlayerStats>;
                const score = (s.passYards ?? 0) * 0.04 + (s.passTDs ?? 0) * 6
                  + (s.rushYards ?? 0) * 0.1 + (s.rushTDs ?? 0) * 6
                  + (s.receivingYards ?? 0) * 0.1 + (s.receivingTDs ?? 0) * 6
                  + (s.tackles ?? 0) * 1 + (s.sacks ?? 0) * 3 + (s.defensiveINTs ?? 0) * 5;
                if (score > bestScore) { bestScore = score; bestId = pid; }
              }
              if (bestId) finalsMvpPlayerId = bestId;
            }
          }

          // Add result to schedule for box score access.
          // lakerfan21_32127 (5/12) reported a duplicate playoff tile in
          // /schedule and a stale box score. Primary dedupe is by id
          // (matchupId is deterministic — 'ac-wc-0', 'championship', etc.)
          // which catches any prior pre-sim or auto-sim that wrote with the
          // same id. Belt-and-suspenders: also drop any prior schedule
          // entry that matches this exact playoff-week + home/away pairing
          // even if its id differs, in case a degenerate code path wrote
          // with a non-bracket id. Regular-season games (week < 99) are
          // untouched — only playoff-week entries (week >= 99 OR id
          // matching the bracket-id pattern) are eligible for the
          // secondary dedupe.
          const playoffResult = { ...result, id: matchupId, played: true };
          const isPlayoffEntry = (g: GameResult) =>
            g.week >= 99 || /^(ac|nc)-(wc|div|conf)-\d+$|^championship$/.test(g.id);
          const updatedSchedule = [
            ...state.schedule.filter(g =>
              g.id !== matchupId &&
              !(
                isPlayoffEntry(g) &&
                g.season === playoffResult.season &&
                g.homeTeamId === playoffResult.homeTeamId &&
                g.awayTeamId === playoffResult.awayTeamId
              ),
            ),
            playoffResult,
          ];

          // Generate playoff recap
          const matchup = state.playoffBracket.find(m => m.id === matchupId);
          const playoffWeek = 100 + (matchup?.round ?? 1);
          const playoffRecap = generateWeeklyRecap([playoffResult], state.teams, state.players, state.season, playoffWeek);
          const updatedRecaps = [...(state.weeklyRecaps ?? []).filter(r => !(r.season === state.season && r.week === playoffWeek)), playoffRecap];

          // Decrement injury timers for this round (championship ticks two
          // weeks due to the bye). Guarded by playoffInjuryRound so auto-simmed
          // games in the same round don't decrement again.
          const matchupForRound = state.playoffBracket.find(m => m.id === matchupId);
          const playedRound = matchupForRound?.round ?? 1;
          const lastInjuryRound = state.playoffInjuryRound ?? 1;
          const targetRound = playedRound === 4 ? playedRound + 1 : playedRound;
          const injuryWeeksToTick = targetRound - lastInjuryRound;
          let tickedPlayers = state.players;
          if (injuryWeeksToTick > 0) {
            tickedPlayers = decrementInjuryWeeks(tickedPlayers, injuryWeeksToTick);
          }

          // Update player stats on top of any injury decrements. A watched
          // playoff game goes on the season line, so it goes on the career
          // line with it: a career total is never below its seasons.
          const newPlayers = tickedPlayers.map(p => {
            const playerStats = result.playerStats?.[p.id];
            if (!playerStats) return p;
            return { ...p, stats: addStats(p.stats, playerStats), careerStats: addStats(p.careerStats, playerStats) };
          });

          // Re-injury rolls for any player who played through their injury
          const gameTeamIds = new Set([result.homeTeamId, result.awayTeamId]);
          const playedIds = new Set(tickedPlayers.filter(p => p.teamId && gameTeamIds.has(p.teamId)).map(p => p.id));
          const ht = state.teams.find(t => t.id === result.homeTeamId);
          const at = state.teams.find(t => t.id === result.awayTeamId);
          const gameLabel = `${at?.city ?? 'AWY'} at ${ht?.city ?? 'HOM'}`;
          const reInj = rollReInjuries(tickedPlayers, playedIds, gameLabel, state.season, 100 + playedRound, state.userTeamId);

          const newInjuryRound = injuryWeeksToTick > 0 ? targetRound : lastInjuryRound;
          set({ playoffBracket: bracket, champions, newsItems: [...newsItems, ...reInj.news, ...recordBreakNews(state, newPlayers)], finalsMvpPlayerId, schedule: updatedSchedule, weeklyRecaps: updatedRecaps, players: reInj.players, playoffInjuryRound: newInjuryRound });
        } else {
          // --- Regular season game commit ---
          const newSchedule = state.schedule.map(g => g.id === result.id ? result : g);
          // Update team records
          const newTeams = state.teams.map(team => {
            if (team.id !== result.homeTeamId && team.id !== result.awayTeamId) return team;
            const isHome = team.id === result.homeTeamId;
            const teamScore = isHome ? result.homeScore : result.awayScore;
            const oppScore = isHome ? result.awayScore : result.homeScore;
            const won = teamScore > oppScore;
            const lost = teamScore < oppScore;
            return {
              ...team,
              record: {
                ...team.record,
                wins: team.record.wins + (won ? 1 : 0),
                losses: team.record.losses + (lost ? 1 : 0),
                ties: team.record.ties + (!won && !lost ? 1 : 0),
                pointsFor: team.record.pointsFor + teamScore,
                pointsAgainst: team.record.pointsAgainst + oppScore,
                streak: won ? (team.record.streak > 0 ? team.record.streak + 1 : 1) : (team.record.streak < 0 ? team.record.streak - 1 : -1),
              },
            };
          });
          // Update player stats: season and career, as the weekly sim does.
          const newPlayers = state.players.map(p => {
            const playerStats = result.playerStats?.[p.id];
            if (!playerStats) return p;
            return { ...p, stats: addStats(p.stats, playerStats), careerStats: addStats(p.careerStats, playerStats) };
          });
          // P1 diagnostic — yo46363 passing stats bug. Remove when resolved.
          const qbWithStats = newPlayers.find(p => p.position === 'QB' && (result.playerStats?.[p.id]?.passAttempts ?? 0) > 0);
          if (qbWithStats) {
            console.log('[commitLiveGame] QB stats committed:', { id: qbWithStats.id, name: `${qbWithStats.firstName} ${qbWithStats.lastName}`, ...result.playerStats?.[qbWithStats.id] });
          } else {
            const anyQB = newPlayers.find(p => p.position === 'QB' && (result.homeTeamId === p.teamId || result.awayTeamId === p.teamId));
            console.warn('[commitLiveGame] No QB passAttempts in playerStats — possible blank stats bug', { gameId: result.id, qbId: anyQB?.id, rawStats: anyQB ? result.playerStats?.[anyQB.id] : undefined });
          }
          const recordNews = recordBreakNews(state, newPlayers);
          set({
            schedule: newSchedule, teams: newTeams, players: newPlayers,
            ...(recordNews.length ? { newsItems: [...state.newsItems, ...recordNews] } : {}),
          });
        }
      },

      editPlayer: (playerId: string, updates: Partial<Player>) => {
        const state = get();
        const settings = state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS;
        if (!settings.godMode) return;

        const updatedPlayers = state.players.map(p => {
          if (p.id !== playerId) return p;
          const merged = { ...p, ...updates };
          // Merge ratings if provided
          if (updates.ratings) {
            merged.ratings = { ...p.ratings, ...updates.ratings };
          }
          // If user explicitly set OVR, respect it. Otherwise recalculate from ratings.
          if (updates.ratings?.overall !== undefined) {
            merged.ratings.overall = updates.ratings.overall;
          } else {
            const pos = updates.position ?? p.position;
            merged.ratings.overall = recalculateOvr(merged.ratings, pos);
          }
          return merged;
        });

        // Handle team transfers
        const oldPlayer = state.players.find(p => p.id === playerId);
        let updatedTeams = state.teams;
        if (oldPlayer && updates.teamId !== undefined && updates.teamId !== oldPlayer.teamId) {
          // Remove from old team roster
          if (oldPlayer.teamId) {
            updatedTeams = updatedTeams.map(t =>
              t.id === oldPlayer.teamId
                ? { ...t, roster: t.roster.filter(id => id !== playerId) }
                : t,
            );
          }
          // Add to new team roster
          if (updates.teamId) {
            updatedTeams = updatedTeams.map(t =>
              t.id === updates.teamId
                ? { ...t, roster: [...t.roster, playerId] }
                : t,
            );
          }
        }

        // Rebuild depth chart for the affected team
        const editedPlayer = updatedPlayers.find(p => p.id === playerId);
        const affectedTeamId = editedPlayer?.teamId ?? oldPlayer?.teamId;
        if (affectedTeamId) {
          updatedTeams = updatedTeams.map(t => {
            if (t.id !== affectedTeamId) return t;
            const teamPlayers = updatedPlayers.filter(p => p.teamId === affectedTeamId && !p.retired);
            return { ...t, depthChart: buildDefaultDepthChart(teamPlayers) };
          });
        }

        set({ players: updatedPlayers, teams: updatedTeams });
      },

      rerollPortrait: (playerId: string) => {
        const state = get();
        const settings = state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS;
        if (!settings.godMode) return;
        const seed = `${playerId}-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
        set({
          players: state.players.map(p =>
            p.id === playerId ? { ...p, portraitSeedOverride: seed } : p,
          ),
        });
      },

      toggleStarProspect: (playerId: string) => {
        const state = get();
        set({
          players: state.players.map(p =>
            p.id === playerId ? { ...p, isStarred: !p.isStarred } : p,
          ),
        });
      },

      createPlayer: (data) => {
        const state = get();
        const settings = state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS;
        if (!settings.godMode) return null;

        const p = generatePlayer(data.position, data.overall, {
          age: data.age,
          experience: 0,
          teamId: state.userTeamId,
        });
        p.firstName = data.firstName;
        p.lastName = data.lastName;
        p.potential = data.potential;
        p.ratings.overall = data.overall;
        p.acquiredVia = 'initial';
        p.acquiredSeason = state.season;

        // Add to user team roster
        const updatedTeams = state.teams.map(t =>
          t.id === state.userTeamId
            ? { ...t, roster: [...t.roster, p.id] }
            : t,
        );

        set({
          players: [...state.players, p],
          teams: updatedTeams,
        });

        return p.id;
      },

      setSuppressTradePopups: (val: boolean) => {
        set({ suppressTradePopups: val });
      },

      saveToSlot: async (slot: number) => {
        await flushPendingWrites();
        const stored = await idbGetItem(AUTOSAVE_KEY);
        if (stored) {
          await idbSetItem(`gridiron-gm-save-${slot}`, stored);
        }
      },

      loadFromSlot: async (slot: number) => {
        const data = await idbGetItem(`gridiron-gm-save-${slot}`);
        if (!data) return;
        await idbSetItem(AUTOSAVE_KEY, data);
        window.location.reload();
      },

      // Expansion draft actions
      createExpansionTeam: (config: ExpansionTeamConfig) => {
        const state = get();
        if (state.expansionDraft) return false; // already in progress
        if (state.phase !== 'freeAgency' && state.phase !== 'resigning') return false;
        const settings = state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS;
        if (!settings.godMode) return false;

        const newTeam = createExpansionTeamObject(config, state.season, state.teams.length);

        set({
          expansionDraft: {
            phase: 'protection',
            configs: [config],
            expansionTeamIds: [newTeam.id],
            protectedPlayers: {},
            picks: [],
            currentPickIndex: 0,
          },
          // Store new team in teams array
          teams: [...state.teams, newTeam],
        });
        return true;
      },

      protectPlayers: (teamId: string, playerIds: string[]) => {
        const state = get();
        const ed = state.expansionDraft;
        if (!ed || ed.phase !== 'protection') return false;
        const limit = computeProtectionLimit(53);
        if (playerIds.length > limit) return false;

        set({
          expansionDraft: {
            ...ed,
            protectedPlayers: { ...ed.protectedPlayers, [teamId]: playerIds },
          },
        });
        return true;
      },

      runExpansionDraftAction: () => {
        const state = get();
        const ed = state.expansionDraft;
        if (!ed || ed.phase !== 'protection') return;

        const expansionTeams = state.teams.filter(t => ed.expansionTeamIds.includes(t.id));
        const otherTeams = state.teams.filter(t => !ed.expansionTeamIds.includes(t.id));
        const result = runExpansionDraft(
          otherTeams,
          ed.expansionTeamIds,
          state.teams,
          state.players,
          ed.protectedPlayers,
          state.season,
        );

        const expansionNews: NewsItem[] = result.picks.map(pick => {
          const player = result.updatedPlayers.find(p => p.id === pick.playerId);
          const fromTeam = state.teams.find(t => t.id === pick.fromTeamId);
          return makeNews({
            season: state.season, week: 0, type: 'trade',
            teamId: pick.expansionTeamId, playerIds: [pick.playerId],
            headline: `Expansion Draft: ${player?.firstName ?? '?'} ${player?.lastName ?? '?'} (${player?.position ?? '?'}) selected from ${fromTeam?.abbreviation ?? '?'}.`,
            isUserTeam: pick.fromTeamId === state.userTeamId,
          });
        });

        // Use the updated players and teams from the result, rebuild depth charts
        const updatedTeams = result.updatedTeams.map(t => {
          const teamPlayers = result.updatedPlayers.filter(p => p.teamId === t.id && !p.retired);
          return { ...t, depthChart: buildDefaultDepthChart(teamPlayers), totalPayroll: recalculateTeamPayroll(t, result.updatedPlayers) };
        });

        set({
          teams: updatedTeams,
          players: result.updatedPlayers,
          newsItems: [...state.newsItems, ...expansionNews],
          expansionDraft: { ...ed, phase: 'complete', picks: result.picks, currentPickIndex: result.picks.length },
        });
      },

      cancelExpansionDraft: () => {
        const state = get();
        const ed = state.expansionDraft;
        // Remove expansion teams that were added
        if (ed) {
          const expIds = new Set(ed.expansionTeamIds);
          set({
            teams: state.teams.filter(t => !expIds.has(t.id)),
            expansionDraft: null,
          });
        } else {
          set({ expansionDraft: null });
        }
      },

      getTeam: (id: string) => get().teams.find(t => t.id === id),
      getPlayer: (id: string) => get().players.find(p => p.id === id),
      getTeamRoster: (teamId: string) => get().players.filter(p => p.teamId === teamId),
      getWeekGames: (week: number) => get().schedule.filter(g => g.week === week),

      importDraftClass: (prospects, targetYear, mode = 'add') => {
        const state = get();
        const replacing = mode === 'replace';
        if (replacing && draftHasStarted(state)) return { count: 0, skipped: 0, blocked: true };
        // Replacing the class of a draft that is open: the new prospects belong to that draft's year.
        const year = replacing && state.phase === 'draft'
          ? state.currentDraftYear ?? targetYear ?? state.season
          : targetYear ?? state.season;
        const validPositions = new Set(POSITIONS as readonly string[]);

        let count = 0;
        let skipped = 0;
        const newPlayers: Player[] = [];
        const exportedRank = new Map<Player, number>();

        for (const prospect of prospects) {
          // Validate required fields
          if (!prospect.firstName || typeof prospect.firstName !== 'string' || !prospect.firstName.trim()) { skipped++; continue; }
          if (!prospect.lastName || typeof prospect.lastName !== 'string' || !prospect.lastName.trim()) { skipped++; continue; }
          if (!validPositions.has(prospect.position)) { skipped++; continue; }

          const pos = prospect.position as Position;
          // Clamp overall to 40-99 or generate random 55-80
          const rawOvr = prospect.overall ?? (55 + Math.floor(Math.random() * 26));
          const ovr = Math.max(40, Math.min(99, Math.round(rawOvr)));

          // Generate base player from position and overall
          const player = generatePlayer(pos, ovr, {
            age: prospect.age ?? (21 + Math.floor(Math.random() * 2)),
            experience: 0,
          });

          // Overlay imported data
          player.firstName = prospect.firstName.trim();
          player.lastName = prospect.lastName.trim();
          if (prospect.college) player.college = prospect.college;

          // Overlay detailed ratings if provided, then recalculate OVR
          const ratingKeys: (keyof Omit<PlayerRatings, 'overall'>)[] = [
            'speed', 'strength', 'agility', 'awareness', 'stamina',
            'throwing', 'catching', 'carrying', 'blocking',
            'tackling', 'coverage', 'passRush', 'kicking',
          ];
          if (prospect.ratings) {
            for (const key of ratingKeys) {
              const val = prospect.ratings[key];
              if (val !== undefined && typeof val === 'number') {
                player.ratings[key] = Math.max(20, Math.min(99, Math.round(val)));
              }
            }
            player.ratings.overall = recalculateOvr(player.ratings, pos);
          } else if (prospect.overall !== undefined) {
            // No detailed ratings but user specified an overall — scale all
            // generated ratings proportionally so the player's actual OVR
            // matches what the user requested. Without this, generatePlayer's
            // random variance can produce an OVR 10-15 points off the target.
            const currentOvr = player.ratings.overall;
            if (currentOvr > 0 && Math.abs(currentOvr - ovr) > 1) {
              const scale = ovr / currentOvr;
              for (const key of ratingKeys) {
                player.ratings[key] = Math.max(25, Math.min(99, Math.round(player.ratings[key] * scale)));
              }
              player.ratings.overall = recalculateOvr(player.ratings, pos);
            }
          }

          // Clamp potential to [overall, 99] or generate default
          if (prospect.potential !== undefined) {
            player.potential = Math.max(player.ratings.overall, Math.min(99, Math.round(prospect.potential)));
          } else {
            player.potential = Math.max(player.ratings.overall, Math.min(99, player.ratings.overall + 5 + Math.floor(Math.random() * 11)));
          }

          // Set draft prospect fields
          player.teamId = null;
          player.contract = { salary: 0, yearsLeft: 0, guaranteed: 0, totalYears: 0 };
          player.draftYear = year;
          player.scoutingLabel = ['High motor', 'Raw but explosive', 'Pro-ready', 'Combine standout', 'Sleeper'][Math.floor(Math.random() * 5)];
          player.scoutingSeed = Math.floor(Math.random() * 10000);
          player.draftProfile = 'normal';
          player.combineStats = generateCombineStats(pos, player.ratings, Math.floor(Math.random() * 10000));
          player.subPosition = deriveSubPosition(player);
          // A bs-draft-class file brings more than a name and ratings. An old file has none of it, and this makes no random calls.
          carryCollegeStory(player, prospect);
          if (typeof prospect.rank === 'number' && Number.isFinite(prospect.rank)) exportedRank.set(player, prospect.rank);

          newPlayers.push(player);
          count++;
        }

        if (count === 0) return { count: 0, skipped };

        // Assign projected ranks for the imported class
        const sorted = [...newPlayers].sort((a, b) => {
          const aOvr = (a.position === 'K' || a.position === 'P') ? a.ratings.overall - 40 : a.ratings.overall;
          const bOvr = (b.position === 'K' || b.position === 'P') ? b.ratings.overall - 40 : b.ratings.overall;
          return bOvr - aOvr;
        });
        for (let i = 0; i < sorted.length; i++) {
          sorted[i].projectedRank = i + 1;
        }
        // A ranked file keeps its own order: the rank is the college game's draft grade, which knows more than OVR does.
        if (exportedRank.size === newPlayers.length) {
          [...newPlayers].sort((a, b) => exportedRank.get(a)! - exportedRank.get(b)!).forEach((p, i) => { p.projectedRank = i + 1; });
        }

        // Replace: the file is good (count > 0), so clear the class it replaces, and what pointed at those prospects.
        const removedIds = replacing ? new Set(replaceableProspectIds(state, year)) : new Set<string>();
        const keptPlayers = removedIds.size > 0 ? state.players.filter(p => !removedIds.has(p.id)) : state.players;
        const keptFreeAgents = removedIds.size > 0 ? state.freeAgents.filter(id => !removedIds.has(id)) : state.freeAgents;

        // Merge into state
        const updatedPlayers = [...keptPlayers, ...newPlayers];
        const updatedFreeAgents = state.phase === 'draft'
          ? [...keptFreeAgents, ...newPlayers.map(p => p.id)]
          : keptFreeAgents;

        if (removedIds.size === 0) {
          set({ players: updatedPlayers, freeAgents: updatedFreeAgents });
          return replacing ? { count, skipped, removed: 0 } : { count, skipped };
        }
        // The mock first round would otherwise put a removed prospect back when its pick came up.
        const mock = state.nflMockDraft?.filter(m => !removedIds.has(m.playerId));
        const queue = state.queuedDraftClass;
        set({
          players: updatedPlayers,
          freeAgents: updatedFreeAgents,
          nflMockDraft: mock && mock.length > 0 ? mock : undefined,
          draftScoutingData: Object.fromEntries(Object.entries(state.draftScoutingData).filter(([id]) => !removedIds.has(id))),
          queuedDraftClass: queue ? { ...queue, playerIds: queue.playerIds.filter(id => !removedIds.has(id)) } : queue,
        });
        return { count, skipped, removed: removedIds.size };
      },

      switchTeam: (newTeamId: string) => {
        const state = get();
        if (!state.teams.find(t => t.id === newTeamId)) return;
        set({ userTeamId: newTeamId });
      },
    }),
    {
      name: AUTOSAVE_KEY,
      version: SAVE_VERSION,
      storage: {
        getItem: async (name) => {
          const startedAt = performance.now();
          const raw = await idbGetItem(name);
          lastSaveRead = { mb: Math.round((raw?.length ?? 0) / 1e5) / 10, readMs: Math.round(performance.now() - startedAt) };
          // The save on disk leaves zero-valued stat fields out; parseSave
          // puts them back before migrate (which reads stats) or anything
          // else sees the state. See saveStatCompaction.ts.
          // Then bring any career total that fell behind its own seasons
          // back up to them (careerStatsRepair.ts).
          return raw === null ? null : repairSaveCareerStats(parseSave(raw));
        },
        // Nothing in memory is worth saving until the league has loaded:
        // before that (and after a failed load) the store is the empty initial
        // state. Writes are coalesced — see queueWrite.
        setItem: (name, value) => {
          if (saveLoadStatus === 'ready' && !savesSuspended) queueWrite(name, value, serializeSave);
        },
        removeItem: idbRemoveItem,
      },
      partialize: (state) => {
        // Slim down schedule: only keep playerStats/scoringPlays for user-team games
        // (other games' stats are already aggregated into player .stats objects)
        const slimSchedule = state.schedule.map(game => {
          if (!game.played) return game;
          const isUserGame = game.homeTeamId === state.userTeamId || game.awayTeamId === state.userTeamId;
          const isSuperBowl = game.id === 'championship';
          if (isUserGame || isSuperBowl) return game; // keep full stats for user games (box score) and SB (MVP stats)
          // For non-user games, strip heavy data — scores are kept
          return { ...game, playerStats: {}, scoringPlays: undefined };
        });

        // Limit news items to last 200 to prevent unbounded growth
        const trimmedNews = state.newsItems.slice(-200);

        // Keep only current season recaps to prevent unbounded growth
        const trimmedRecaps = (state.weeklyRecaps ?? []).filter(
          (r: { season: number }) => r.season === state.season
        );

        // Drop sim telemetry from the persisted payload — it's runtime-only
        // dev data, not save state, and we don't want it eating IndexedDB.
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { initialized, simTelemetry: _simTelemetry, liveScoreboard: _liveScoreboard, ...rest } = state;
        return {
          ...rest,
          schedule: slimSchedule,
          newsItems: trimmedNews,
          weeklyRecaps: trimmedRecaps,
        };
      },
      onRehydrateStorage: () => {
        setSaveLoadStatus('loading');
        return (state, error) => {
          if (error || !state) {
            if (typeof window === 'undefined') return; // no IndexedDB on the server
            setSaveLoadStatus('failed');
            console.error('[store] Saved league failed to load', error);
            trackEvent('save_load_failed', {
              message: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
              ...lastSaveRead,
            });
            return;
          }
          setSaveLoadStatus('ready');
          if (lastSaveRead && lastSaveRead.readMs > 2500) trackEvent('save_load_slow', lastSaveRead);
          // Auto-set initialized if we have a saved game
          if (state && state.userTeamId && state.teams && state.teams.length > 0) {
            useGameStore.setState({ initialized: true });
          }
          // Heal legacy saves whose imported players carried a non-string
          // injury.type — some FBGM/ESPN exports store it as a status object
          // ({id,name,description,abbreviation}). Rendering that object as a React
          // child crashes the dashboard (React #31), which stranded users who
          // started a league from such a roster. Coerce to a readable string in
          // place. Idempotent; runs every rehydrate; no save-version bump.
          if (state && Array.isArray(state.players)) {
            let healed = false;
            for (const p of state.players) {
              const rawType: unknown = p?.injury?.type;
              if (rawType && typeof rawType === 'object') {
                const o = rawType as { description?: string; name?: string; abbreviation?: string };
                p.injury!.type = String(o.description ?? o.name ?? o.abbreviation ?? 'Injured');
                healed = true;
              }
            }
            if (healed) useGameStore.setState({ players: state.players });
          }
          // Saves made before a real player's headshot was added keep his
          // generated face, because photoUrl is stamped once at import. Patch
          // them from the bundled photo index, once per save and index version.
          // A failed fetch leaves the save unstamped so the next load retries.
          if (state && Array.isArray(state.players) && (state.photoBackfillVersion ?? 0) < PHOTO_BACKFILL_VERSION) {
            if (!needsPhotoBackfill(state.players)) {
              useGameStore.setState({ photoBackfillVersion: PHOTO_BACKFILL_VERSION });
            } else {
              void loadPhotoIndex().then((index) => {
                if (!index) return;
                const current = useGameStore.getState();
                if ((current.photoBackfillVersion ?? 0) >= PHOTO_BACKFILL_VERSION) return;
                useGameStore.setState({
                  players: applyPhotoBackfill(current.players, index).players,
                  photoBackfillVersion: PHOTO_BACKFILL_VERSION,
                });
              });
            }
          }
          // Un-stick any scouting/intel allocations that were frozen at free-tier
          // values before the subscription tier resolved. No-op unless the module
          // cache already holds a higher entitlement; SubscriptionProvider also
          // calls this the moment it resolves the tier.
          useGameStore.getState().syncEntitlementAllocations();
          // Wire the sim-balance telemetry sink. Pushed records go into
          // state.simTelemetry (capped) only when features.devPanels is on;
          // otherwise the sink is a no-op.
          setSimTelemetrySink((rec) => {
            const s = useGameStore.getState();
            if (!s.leagueSettings?.devPanels) return;
            const prev = s.simTelemetry ?? [];
            const next = prev.length >= SIM_TELEMETRY_CAP - 1
              ? [...prev.slice(-(SIM_TELEMETRY_CAP - 1)), rec]
              : [...prev, rec];
            useGameStore.setState({ simTelemetry: next });
          });
        };
      },
      migrate: (persisted: unknown, version: number) => {
        const state = persisted as Record<string, unknown>;
        if (version < 3) {
          // Migrate salary cap to $300M and add missing fields
          const settings = (state.leagueSettings as Record<string, unknown>) ?? {};
          if (!settings.salaryCap || (settings.salaryCap as number) < 300) {
            settings.salaryCap = DEFAULT_LEAGUE_SETTINGS.salaryCap;
          }
          state.leagueSettings = { ...DEFAULT_LEAGUE_SETTINGS, ...settings };
          state.suppressTradePopups = state.suppressTradePopups ?? false;
          state.weeklyRecaps = state.weeklyRecaps ?? [];
          const teams = (state.teams as Array<Record<string, unknown>>) ?? [];
          for (const team of teams) {
            if ((team.salaryCap as number) < 300) {
              team.salaryCap = DEFAULT_LEAGUE_SETTINGS.salaryCap;
            }
          }
        }
        if (version < 4) {
          // Add guaranteed money to existing contracts and deadCap to teams
          const players = (state.players as Array<Record<string, unknown>>) ?? [];
          for (const p of players) {
            const contract = p.contract as Record<string, unknown>;
            if (contract && contract.guaranteed === undefined) {
              const salary = (contract.salary as number) ?? 0;
              const years = (contract.yearsLeft as number) ?? 1;
              const totalValue = salary * years;
              const guaranteedPct = years <= 1 ? 1.0 : years <= 2 ? 0.65 : years <= 3 ? 0.50 : 0.40;
              contract.guaranteed = Math.round(totalValue * guaranteedPct * 10) / 10;
              contract.totalYears = years;
            }
          }
          // Add mood to players
          for (const p of players) {
            if (p.mood === undefined) {
              p.mood = 60 + Math.floor(Math.random() * 30);
            }
          }
          const teams = (state.teams as Array<Record<string, unknown>>) ?? [];
          for (const team of teams) {
            if (!team.deadCap) team.deadCap = [];
          }
        }
        if (version < 5) {
          // Ensure salary cap is $300M for all teams
          const teams5 = (state.teams as Array<Record<string, unknown>>) ?? [];
          for (const team of teams5) {
            if ((team.salaryCap as number) < 300) {
              team.salaryCap = DEFAULT_LEAGUE_SETTINGS.salaryCap;
            }
          }
          const settings5 = (state.leagueSettings as Record<string, unknown>) ?? {};
          if (!settings5.salaryCap || (settings5.salaryCap as number) < 300) {
            settings5.salaryCap = DEFAULT_LEAGUE_SETTINGS.salaryCap;
          }
          state.leagueSettings = { ...DEFAULT_LEAGUE_SETTINGS, ...settings5 };
        }
        if (version < 6) {
          // Recalculate guaranteed money with realistic formula
          // Old formula had 1-year deals at 100% guaranteed (no cap savings from cuts)
          const players6 = (state.players as Array<Record<string, unknown>>) ?? [];
          for (const p of players6) {
            const contract = p.contract as Record<string, unknown>;
            if (contract) {
              const salary = (contract.salary as number) ?? 0;
              const years = (contract.yearsLeft as number) ?? 1;
              contract.guaranteed = generateGuaranteed(salary, years);
            }
          }
        }
        if (version < 7) {
          // Fix guaranteed money: old formula used salary*years*pct (total contract value)
          // which produced absurdly high guaranteed amounts (e.g. $18M on a $6.5M/yr deal).
          // New formula: guaranteed = salary * fraction (single year basis), always < salary.
          // Also removed double-proration from calculateDeadCap — guaranteed IS the dead cap now.
          const players7 = (state.players as Array<Record<string, unknown>>) ?? [];
          for (const p of players7) {
            const contract = p.contract as Record<string, unknown>;
            if (contract) {
              const salary = (contract.salary as number) ?? 0;
              const years = (contract.yearsLeft as number) ?? 1;
              contract.guaranteed = generateGuaranteed(salary, years);
            }
          }
        }
        if (version < 8) {
          // Strip playerStats from non-user games to reduce save size
          // playerStats are the biggest contributor to save bloat
          const userTeamId8 = state.userTeamId as string;
          const schedule8 = (state.schedule as Array<Record<string, unknown>>) ?? [];
          for (const game of schedule8) {
            if (!game.played) continue;
            const isUserGame = game.homeTeamId === userTeamId8 || game.awayTeamId === userTeamId8;
            const isSuperBowl = game.id === 'championship';
            if (!isUserGame && !isSuperBowl) {
              game.playerStats = {};
              game.scoringPlays = undefined;
            }
          }
          // Trim news items to last 200
          const news8 = (state.newsItems as Array<unknown>) ?? [];
          if (news8.length > 200) {
            state.newsItems = news8.slice(-200);
          }
        }
        if (version < 9) {
          // Add franchiseTagUsed to all teams
          const teams9 = (state.teams as Array<Record<string, unknown>>) ?? [];
          for (const team of teams9) {
            if (team.franchiseTagUsed === undefined) team.franchiseTagUsed = false;
          }
        }
        if (version < 10) {
          // Add free agency day tracking
          if (state.faDay === undefined) state.faDay = 0;
          if (state.faRefusals === undefined) state.faRefusals = [];
        }
        if (version < 11) {
          // Rename conferences: AFC→AC, NFC→NC; rename super-bowl→championship
          const teams11 = (state.teams as Array<Record<string, unknown>>) ?? [];
          for (const team of teams11) {
            if (team.conference === 'AFC') team.conference = 'AC';
            if (team.conference === 'NFC') team.conference = 'NC';
          }
          // Migrate playoff seeds
          const seeds = state.playoffSeeds as Record<string, unknown> | null;
          if (seeds) {
            if (seeds.AFC) { seeds.AC = seeds.AFC; delete seeds.AFC; }
            if (seeds.NFC) { seeds.NC = seeds.NFC; delete seeds.NFC; }
          }
          // Migrate playoff bracket matchup IDs and conference labels
          const bracket = (state.playoffBracket as Array<Record<string, unknown>>) ?? [];
          for (const m of bracket) {
            if (typeof m.id === 'string') {
              m.id = m.id.replace(/^afc-/, 'ac-').replace(/^nfc-/, 'nc-').replace('super-bowl', 'championship');
            }
            if (m.conference === 'AFC') m.conference = 'AC';
            if (m.conference === 'NFC') m.conference = 'NC';
            if (m.conference === 'Super Bowl') m.conference = 'Championship';
            if (typeof m.homeFeedsFrom === 'string') {
              m.homeFeedsFrom = m.homeFeedsFrom.replace(/^afc-/, 'ac-').replace(/^nfc-/, 'nc-');
            }
            if (typeof m.awayFeedsFrom === 'string') {
              m.awayFeedsFrom = m.awayFeedsFrom.replace(/^afc-/, 'ac-').replace(/^nfc-/, 'nc-');
            }
          }
          // Migrate season history bestRecord keys
          const history = (state.seasonHistory as Array<Record<string, unknown>>) ?? [];
          for (const summary of history) {
            const br = summary.bestRecord as Record<string, unknown>;
            if (br) {
              if (br.afc) { br.ac = br.afc; delete br.afc; }
              if (br.nfc) { br.nc = br.nfc; delete br.nfc; }
            }
          }
          // Migrate schedule game IDs
          const schedule11 = (state.schedule as Array<Record<string, unknown>>) ?? [];
          for (const game of schedule11) {
            if (typeof game.id === 'string') {
              game.id = game.id.replace('super-bowl', 'championship');
            }
          }
        }
        if (version < 12) {
          // Add achievements array
          if (!state.achievements) state.achievements = [];
        }
        if (version < 13) {
          // Add revenue to teams
          const teams13 = (state.teams as Array<Record<string, unknown>>) ?? [];
          for (const team of teams13) {
            if (!team.revenue) {
              team.revenue = { tickets: 0, merchandise: 0, tvDeal: 0, total: 0 };
            }
          }
        }
        if (version < 14) {
          // Add source + season to existing dead cap entries
          const teams14 = (state.teams as Array<Record<string, unknown>>) ?? [];
          for (const team of teams14) {
            const deadCap = (team.deadCap as Array<Record<string, unknown>>) ?? [];
            for (const dc of deadCap) {
              if (!dc.source) dc.source = 'release';
              if (dc.season === undefined) dc.season = (state.season as number) ?? 1;
            }
          }
        }
        if (version < 15) {
          // Add holdoutDemands to state
          if (!state.holdoutDemands) state.holdoutDemands = [];
        }
        if (version < 16) {
          // Add tradeRumors and rivalries to state
          if (!state.tradeRumors) state.tradeRumors = [];
          if (!state.rivalries) state.rivalries = [];
        }
        if (version < 17) {
          // Ensure all three arrays exist after migration
          if (!state.holdoutDemands) state.holdoutDemands = [];
          if (!state.tradeRumors) state.tradeRumors = [];
          if (!state.rivalries) state.rivalries = [];
        }
        if (version < 18) {
          // Generate coaching staff for teams that don't have one
          for (const team of (state as any).teams ?? []) {
            if (!team.coaches || team.coaches.length === 0) {
              team.coaches = generateCoachingStaff();
            }
          }
        }
        if (version < 19) {
          // Ensure all teams have draft picks for current season + next 2 years
          const currentSeason = (state as any).season ?? 2026;
          const yearsNeeded = [currentSeason, currentSeason + 1, currentSeason + 2];
          for (const team of (state as any).teams ?? []) {
            if (!team.draftPicks) team.draftPicks = [];
            for (const yr of yearsNeeded) {
              const hasPicksForYear = team.draftPicks.some(
                (pk: any) => pk.year === yr && pk.originalTeamId === team.id
              );
              if (!hasPicksForYear) {
                for (let round = 1; round <= 7; round++) {
                  team.draftPicks.push({
                    id: uuid(),
                    year: yr,
                    round,
                    originalTeamId: team.id,
                    ownerTeamId: team.id,
                  });
                }
              }
            }
          }
        }
        if (version < 20) {
          // Backfill detailed sub-position on every player (Phase 1).
          const players20 = (state as any).players as Array<Record<string, unknown>> | undefined;
          if (Array.isArray(players20)) {
            for (const p of players20) {
              if (!p.subPosition) {
                p.subPosition = deriveSubPosition(p as Parameters<typeof deriveSubPosition>[0]);
              }
            }
          }
        }
        if (version < 21) {
          // Backfill position coaches for existing teams that only have HC/OC/DC
          for (const team of (state as any).teams ?? []) {
            if (team.coaches && team.coaches.length > 0 && team.coaches.length <= 3) {
              team.coaches = [...team.coaches, ...generatePositionCoaches()];
            }
          }
        }
        if (version < 22) {
          // Retroactively reconcile injury timers for saves currently in the
          // playoffs. Prior to this version, playoff rounds didn't decrement
          // injury weeksLeft, so players healing during playoffs stayed stuck.
          // Infer elapsed weeks from the furthest advanced round in the bracket.
          const phase = (state as any).phase;
          if (phase === 'playoffs') {
            const bracket = ((state as any).playoffBracket as Array<Record<string, unknown>> | null) ?? [];
            let maxStartedRound = 0;
            for (const m of bracket) {
              const round = (m.round as number) ?? 0;
              if (m.winnerId && round > maxStartedRound) maxStartedRound = round;
            }
            // Weeks elapsed since regular-season end:
            //   advanceToPlayoffs → 1 (bye before wild card)
            //   round 1 started  → 1  (wild card weekend = the advance week)
            //   round 2 started  → 2
            //   round 3 started  → 3
            //   round 4 started  → 5  (extra bye between conf champ and championship)
            const weeksElapsed =
              maxStartedRound >= 4 ? 5 :
              maxStartedRound >= 1 ? maxStartedRound :
              1;
            const players = (state as any).players as Array<Record<string, unknown>> | undefined;
            if (Array.isArray(players)) {
              for (const p of players) {
                const inj = p.injury as { weeksLeft?: number } | null | undefined;
                if (inj && typeof inj.weeksLeft === 'number' && inj.weeksLeft > 0) {
                  const newLeft = inj.weeksLeft - weeksElapsed;
                  if (newLeft <= 0) {
                    p.injury = null;
                  } else {
                    p.injury = { ...inj, weeksLeft: newLeft };
                  }
                }
              }
            }
            (state as any).playoffInjuryRound = maxStartedRound >= 4 ? 5 : Math.max(1, maxStartedRound);
          }
        }
        if (version < 23) {
          // Roll an owner personality for any team that doesn't have one.
          for (const team of (state as any).teams ?? []) {
            if (!team.ownerPersonality) {
              team.ownerPersonality = rollOwnerPersonality();
            }
          }
        }
        if (version < 24) {
          // Repair SEA/SF player assignments that were baked into saves
          // before the roster JSON was corrected (tofftanaut Discord report).
          // Matches by (firstName, lastName) → correct team abbreviation.
          const ROSTER_CORRECTIONS: Record<string, string> = {
            'Leonard|Williams': 'SEA',
            'AJ|Barner': 'SEA',
            'Tyrice|Knight': 'SEA',
            'Nehemiah|Pritchett': 'SEA',
            'Chris|Paul Jr.': 'SEA',
            'Byron|Murphy II': 'SEA',
            'Alex|Leatherwood': 'SF',
            'Yetur|Gross-Matos': 'SF',
          };
          const teams24 = ((state as any).teams ?? []) as Array<Record<string, unknown>>;
          const abbrToId24 = new Map<string, string>();
          for (const t of teams24) {
            abbrToId24.set(t.abbreviation as string, t.id as string);
          }
          const players24 = ((state as any).players ?? []) as Array<Record<string, unknown>>;
          for (const p of players24) {
            const key = `${p.firstName}|${p.lastName}`;
            const targetAbbr = ROSTER_CORRECTIONS[key];
            if (!targetAbbr) continue;
            const targetTeamId = abbrToId24.get(targetAbbr);
            if (!targetTeamId) continue;
            const oldTeamId = p.teamId as string | null;
            if (oldTeamId === targetTeamId) continue;
            p.teamId = targetTeamId;
            for (const t of teams24) {
              const rosterArr = t.roster as string[] | undefined;
              if (rosterArr && rosterArr.includes(p.id as string) && t.id !== targetTeamId) {
                t.roster = rosterArr.filter(rid => rid !== (p.id as string));
              }
            }
            const newTeam = teams24.find(t => t.id === targetTeamId);
            if (newTeam) {
              const rosterArr = (newTeam.roster as string[] | undefined) ?? [];
              if (!rosterArr.includes(p.id as string)) {
                newTeam.roster = [...rosterArr, p.id as string];
              }
            }
          }
        }
        if (version < 25) {
          // Backfill college stats + Heisman flags on draft prospects in
          // existing saves. Without this, leagues created before the Apr 16
          // college-stats feature shipped would never see the badges
          // (305mike Discord report).
          const players25 = ((state as any).players ?? []) as Array<Record<string, unknown>>;
          const prospects = players25.filter(p =>
            (p.experience as number) === 0 &&
            !p.draftYear &&
            !p.retired
          );
          for (const p of prospects) {
            if (!p.collegeStats) {
              const seed = (p.scoutingSeed as number) ?? Math.floor(Math.random() * 10000);
              p.collegeStats = generateCollegeStats(
                p.position as Parameters<typeof generateCollegeStats>[0],
                ((p.ratings as { overall?: number })?.overall) ?? 60,
                seed,
              );
            }
          }
          // Heisman: top 3 skill-position prospects flagged as finalists,
          // top one as winner.
          const skillCandidates = prospects
            .filter(p => ['QB', 'RB', 'WR', 'TE'].includes(p.position as string))
            .sort((a, b) => ((b.ratings as { overall: number })?.overall ?? 0) - ((a.ratings as { overall: number })?.overall ?? 0))
            .slice(0, 3);
          for (const p of skillCandidates) {
            p.heismanFinalist = true;
          }
          if (skillCandidates[0]) skillCandidates[0].heismanWinner = true;
        }
        if (version < 26) {
          // Phase 2 depth chart: assign per-team OL slots (LT/LG/C/RG/RT) and
          // a default base formation. TimNation/Kidcoffeyblack feature requests.
          const teams26 = ((state as any).teams ?? []) as Array<Record<string, unknown>>;
          const players26 = ((state as any).players ?? []) as Array<Record<string, unknown>>;
          for (const team of teams26) {
            if (!team.baseFormation) team.baseFormation = '4-3';
            const teamRoster = players26.filter(p =>
              p.teamId === team.id && !p.retired && p.position === 'OL',
            );
            const slotMap = assignOlSlots(teamRoster as Parameters<typeof assignOlSlots>[0]);
            for (const p of teamRoster) {
              const slot = slotMap.get(p.id as string);
              if (slot) p.olSlot = slot;
            }
          }
        }
        if (version < 27) {
          // Fix teams whose primaryColor is white (#ffffff or near-white).
          // FBGM rosters sometimes list white as the primary for Colts/Dolphins,
          // which renders invisible against the light page bg.
          const teams27 = ((state as any).teams ?? []) as Array<Record<string, unknown>>;
          const lum = (hex: string): number => {
            const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
            if (!m) return 0.5;
            const r = parseInt(m[1].slice(0, 2), 16) / 255;
            const g = parseInt(m[1].slice(2, 4), 16) / 255;
            const b = parseInt(m[1].slice(4, 6), 16) / 255;
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          for (const t of teams27) {
            const primary = (t.primaryColor as string | undefined) ?? '';
            const secondary = (t.secondaryColor as string | undefined) ?? '';
            if (primary && lum(primary) > 0.85) {
              if (secondary && lum(secondary) < 0.85) {
                t.primaryColor = secondary;
                t.secondaryColor = primary;
              } else {
                t.primaryColor = '#1E3A8A';
              }
            }
          }
        }
        if (version < 28) {
          // Initialize retiredNumbers + practiceSquad structures on teams.
          // Jersey assignment itself runs through the v29 reconcile below so
          // both freshly-upgraded saves and imports with partial data land in
          // a fully-numbered state.
          const teams28 = ((state as any).teams ?? []) as Array<Record<string, unknown>>;
          for (const t of teams28) {
            if (!t.retiredNumbers) t.retiredNumbers = [];
            if (!t.practiceSquad) t.practiceSquad = [];
          }
        }
        if (version < 29) {
          // Defensive re-pass over jersey numbers. v28 only handled players
          // present at migration time — saves created between v28 and v29 can
          // have fresh rookies / UDFAs / generated roster players with no
          // jersey set, plus duplicate numbers across traded players.
          // reconcileJerseys preserves valid existing numbers and fills the
          // gaps.
          const stateObj = state as Record<string, unknown>;
          const players29 = (stateObj.players ?? []) as Array<Record<string, unknown>>;
          const teams29 = (stateObj.teams ?? []) as Array<Record<string, unknown>>;
          const byTeam = new Map<string, Array<Record<string, unknown>>>();
          for (const p of players29) {
            const tid = p.teamId as string | null;
            if (!tid) continue;
            if (!byTeam.has(tid)) byTeam.set(tid, []);
            byTeam.get(tid)!.push(p);
          }
          for (const [tid, teamPlayers] of byTeam) {
            const team = teams29.find(t => t.id === tid);
            const retired = new Set<number>(
              ((team?.retiredNumbers as Array<{ number: number }> | undefined) ?? []).map(r => r.number),
            );
            const taken = new Set<number>();
            const sorted = [...teamPlayers].sort((a, b) => {
              const ap = (a.draftPick as number | null) ?? 9999;
              const bp = (b.draftPick as number | null) ?? 9999;
              if (ap !== bp) return ap - bp;
              return String(a.lastName).localeCompare(String(b.lastName));
            });
            for (const p of sorted) {
              const num = p.jerseyNumber as number | undefined;
              if (typeof num === 'number' && !taken.has(num) && !retired.has(num)) {
                taken.add(num);
                continue;
              }
              const n = assignJerseyNumber(p.position as Position, taken, retired);
              p.jerseyNumber = n;
              taken.add(n);
            }
          }
        }
        if (version < 31) {
          // Default isSpectator to false for any pre-spectator-mode save.
          if ((state as Record<string, unknown>).isSpectator === undefined) {
            (state as Record<string, unknown>).isSpectator = false;
          }
        }
        if (version < 32) {
          // Backfill coach.guaranteed for every coach on every team. Existing
          // coaches generated before the contract-economics change have only
          // salary + contractYears; without guaranteed, coachDeadCapOnFire
          // falls back to ~60% of remaining contract value, but it's cleaner
          // to materialize the field so the Finances card reads cleanly.
          const teams32 = ((state as Record<string, unknown>).teams ?? []) as Array<Record<string, unknown>>;
          for (const t of teams32) {
            const coaches = (t.coaches ?? []) as Array<Record<string, unknown>>;
            for (const c of coaches) {
              if (c.guaranteed === undefined) {
                const sal = (c.salary as number) ?? 0;
                const yrs = (c.contractYears as number) ?? 1;
                c.guaranteed = Math.round(sal * yrs * 0.6 * 10) / 10;
              }
            }
          }
        }
        if (version < 30) {
          // Introduce injuredReserve on every team. Existing saves that have
          // onIR=true players keep them on team.roster (legacy behavior —
          // they were double-counted against 53). Move them out into
          // team.injuredReserve so the slot frees up. Depth chart is pruned
          // in the same pass.
          const teams30 = ((state as any).teams ?? []) as Array<Record<string, unknown>>;
          const players30 = ((state as any).players ?? []) as Array<Record<string, unknown>>;
          const irByTeam = new Map<string, string[]>();
          for (const p of players30) {
            if (p.onIR && p.teamId) {
              const tid = p.teamId as string;
              if (!irByTeam.has(tid)) irByTeam.set(tid, []);
              irByTeam.get(tid)!.push(p.id as string);
            }
          }
          for (const t of teams30) {
            if (!t.injuredReserve) t.injuredReserve = [];
            const irIds = irByTeam.get(t.id as string) ?? [];
            if (irIds.length > 0) {
              const existingIR = new Set((t.injuredReserve as string[]) ?? []);
              for (const id of irIds) existingIR.add(id);
              t.injuredReserve = [...existingIR];
              t.roster = ((t.roster as string[]) ?? []).filter(id => !existingIR.has(id));
              const chart = (t.depthChart ?? {}) as Record<string, string[]>;
              for (const pos of Object.keys(chart)) {
                chart[pos] = (chart[pos] ?? []).filter(id => !existingIR.has(id));
              }
            }
          }
        }
        if (version < 31) {
          // Realign draft year to NFL convention: the post-season offseason
          // draft is for the upcoming year (2026 season → 2027 draft), not
          // the just-completed year. Cleans up:
          //  • leftover R2-R7 picks from imported NFL post-draft variants
          //    (year=season, no playerId, no R1 → orphan artifacts)
          //  • UDFA prospects with draftYear=season that linger as
          //    "draftable" but aren't part of any upcoming class
          //  • broken draft state where currentDraftYear=season but the
          //    season is already in champions (mid-2026-draft after sim).
          const season31 = (state as any).season as number | undefined;
          const teams31 = ((state as any).teams ?? []) as Array<Record<string, unknown>>;
          const players31 = ((state as any).players ?? []) as Array<Record<string, unknown>>;
          const champions31 = ((state as any).champions ?? []) as Array<{ season: number }>;
          if (typeof season31 === 'number') {
            const seasonAlreadyPlayed31 = champions31.some(c => c.season === season31);
            // Detect post-draft import leftover: any team has year=season picks
            // but no R1 pick for that year (R1 was applied in the source).
            const isPostDraftLeftover = teams31.some(t => {
              const picks = (t.draftPicks as Array<{ year: number; round: number; playerId?: string }>) ?? [];
              const seasonPicks = picks.filter(pk => pk.year === season31 && !pk.playerId);
              if (seasonPicks.length === 0) return false;
              return !seasonPicks.some(pk => pk.round === 1);
            });
            if (isPostDraftLeftover || seasonAlreadyPlayed31) {
              // Strip orphan year=season picks
              for (const t of teams31) {
                const picks = (t.draftPicks as Array<{ year: number; playerId?: string }>) ?? [];
                t.draftPicks = picks.filter(pk => !(pk.year === season31 && !pk.playerId));
              }
              // Demote leftover year=season prospects to FA pool by clearing draftYear
              const leftoverIds31 = new Set<string>();
              for (const p of players31) {
                if (
                  p.teamId === null &&
                  p.experience === 0 &&
                  p.draftYear === season31 &&
                  ((p.contract as { yearsLeft?: number })?.yearsLeft ?? 0) === 0
                ) {
                  p.draftYear = null;
                  leftoverIds31.add(p.id as string);
                }
              }
              const fa31 = (((state as any).freeAgents ?? []) as string[]).slice();
              const faSet = new Set(fa31);
              for (const id of leftoverIds31) {
                if (!faSet.has(id)) fa31.push(id);
              }
              (state as any).freeAgents = fa31;
            }
            // If we're stuck in a broken draft (phase=draft AND
            // currentDraftYear matches a season that's already been played),
            // bounce back to freeAgency so the user can re-enter the draft
            // with the corrected target year.
            if (
              (state as any).phase === 'draft' &&
              (state as any).currentDraftYear === season31 &&
              seasonAlreadyPlayed31
            ) {
              (state as any).phase = 'freeAgency';
              (state as any).draftOrder = [];
              (state as any).draftPickOrder = undefined;
              (state as any).draftResults = [];
              (state as any).currentDraftYear = undefined;
              (state as any).draftScoutingData = {};
              (state as any).nflMockDraft = undefined;
              (state as any).draftLotteryResults = undefined;
            }
          }
        }
        if (version < 33) {
          // Repair duplicate draft picks. The pre-v33 startNewSeason regen
          // checked only the originating team's own draftPicks array for a
          // year, so a pick traded to another team could be regenerated and
          // the trade undone — leaving TWO picks with the same
          // (originalTeamId, year, round) but different ownerTeamIds.
          // Tyler 4/30: ARI's 2028 R1 was traded to NYG in the 2027 draft,
          // then duplicated by the rollover. Dedupe: if multiple picks
          // share an (originalTeamId, year, round) key, keep the one that
          // is NOT held by the original team (the traded copy is the real
          // one). If none differs, keep the first.
          const teams33 = (state as any).teams as Array<{
            id: string;
            draftPicks: Array<{ id: string; year: number; round: number; originalTeamId: string; ownerTeamId: string; playerId?: string }>;
          }> | undefined;
          if (Array.isArray(teams33)) {
            const groups = new Map<string, Array<{ teamId: string; pick: { id: string; year: number; round: number; originalTeamId: string; ownerTeamId: string; playerId?: string } }>>();
            for (const t of teams33) {
              const picks = t.draftPicks ?? [];
              for (const pk of picks) {
                if (pk.playerId) continue;
                const key = `${pk.originalTeamId}|${pk.year}|${pk.round}`;
                const list = groups.get(key) ?? [];
                list.push({ teamId: t.id, pick: pk });
                groups.set(key, list);
              }
            }
            const idsToDrop = new Set<string>();
            for (const [, entries] of groups) {
              if (entries.length <= 1) continue;
              // Prefer the pick whose ownerTeamId differs from originalTeamId
              // (the traded copy). If all match, keep the first.
              const traded = entries.find(e => e.pick.ownerTeamId !== e.pick.originalTeamId);
              const keep = traded ?? entries[0];
              for (const e of entries) {
                if (e.pick.id !== keep.pick.id) idsToDrop.add(e.pick.id);
              }
            }
            if (idsToDrop.size > 0) {
              for (const t of teams33) {
                t.draftPicks = (t.draftPicks ?? []).filter(pk => !idsToDrop.has(pk.id));
              }
            }
          }
        }
        if (version < 34) {
          // Re-derive detailed sub-positions per team. The v20 backfill (and
          // generation) used deriveSubPosition() in isolation, whose thresholds
          // collapsed almost every OL to OG and every DL to DT (bryangrove,
          // 5/29). Re-run the team-relative classifier so OL splits OT/OG/C, DL
          // splits EDGE/DT, LB splits OLB/MLB, S splits FS/SS. Overwrites the
          // stale labels rather than only filling blanks, since the prior values
          // were wrong. Free agents / draft prospects (no team) are classified
          // individually via the per-player fallback.
          const teams34 = ((state as any).teams ?? []) as Array<{ id: string }>;
          const players34 = ((state as any).players ?? []) as Array<Record<string, unknown>>;
          if (Array.isArray(players34) && players34.length > 0) {
            type Classifiable = Parameters<typeof backfillTeamSubPositions>[0][number];
            const byTeam = new Map<string, Classifiable[]>();
            const orphans: Classifiable[] = [];
            for (const p of players34) {
              const tid = p.teamId as string | null | undefined;
              if (tid) {
                const list = byTeam.get(tid) ?? [];
                list.push(p as unknown as Classifiable);
                byTeam.set(tid, list);
              } else {
                orphans.push(p as unknown as Classifiable);
              }
            }
            for (const team of teams34) {
              const roster = byTeam.get(team.id);
              // Load-time reclassify — honor curated OL overrides so imported
              // saves migrating through this pass pick up the real labels.
              if (roster && roster.length > 0) backfillTeamSubPositions(roster, true);
            }
            for (const p of orphans) {
              (p as Record<string, unknown>).subPosition =
                deriveSubPosition(p as Parameters<typeof deriveSubPosition>[0]);
            }
          }
        }
        if (version < 35) {
          // Remove duplicate-player junk stubs that the 2026 source roster
          // shipped with: a real player plus a second undrafted stub for the
          // same person on the same team (e.g. two "Michael Penix Jr." on ATL
          // — the real #8/2024 pick plus a bogus 46-OVR "Original Roster"
          // twin). PR #111 fixed the source file; this repairs leagues already
          // seeded from the old file.
          //
          // Tight rule so legit same-name teammates survive (there are two
          // real "Connor McGovern" OL on one team): only drop a player that
          // (a) shares a teammate's last name AND a first-name prefix — to
          // also catch the Micheal/Michael spelling split — AND (b) looks like
          // a junk stub (undrafted: round 0/null, and no career stats) while
          // (c) that same-name teammate is real (drafted or has stats). Both
          // McGoverns are drafted with stats, so neither is junk → both kept.
          const players35 = ((state as any).players ?? []) as Array<{
            id: string;
            firstName?: string;
            lastName?: string;
            teamId?: string | null;
            draftRound?: number | null;
            stats?: unknown[];
          }>;
          if (Array.isArray(players35) && players35.length > 0) {
            const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();
            const isStub = (p: { draftRound?: number | null; stats?: unknown[] }) =>
              (p.draftRound == null || p.draftRound === 0) && (p.stats?.length ?? 0) === 0;
            const isReal = (p: { draftRound?: number | null; stats?: unknown[] }) =>
              (p.draftRound != null && p.draftRound >= 1) || (p.stats?.length ?? 0) > 0;
            // Group by (lastName, teamId) on real teams only.
            const groups = new Map<string, typeof players35>();
            for (const p of players35) {
              if (!p.teamId) continue;
              const key = `${norm(p.lastName)}|${p.teamId}`;
              const list = groups.get(key) ?? [];
              list.push(p);
              groups.set(key, list);
            }
            const dropIds = new Set<string>();
            for (const [, grp] of groups) {
              if (grp.length < 2) continue;
              for (const p of grp) {
                if (!isStub(p)) continue;
                const pf = norm(p.firstName).slice(0, 4);
                const hasRealTwin = grp.some(
                  q => q.id !== p.id && isReal(q) && norm(q.firstName).slice(0, 4) === pf && pf.length > 0,
                );
                if (hasRealTwin) dropIds.add(p.id);
              }
            }
            if (dropIds.size > 0) {
              (state as any).players = players35.filter(p => !dropIds.has(p.id));
              // Scrub dropped ids from team depth charts so no slot references
              // a player that no longer exists.
              const teams35 = ((state as any).teams ?? []) as Array<{
                depthChart?: Record<string, string[]>;
              }>;
              for (const t of teams35) {
                const dc = t.depthChart;
                if (!dc) continue;
                for (const pos of Object.keys(dc)) {
                  dc[pos] = (dc[pos] ?? []).filter(id => !dropIds.has(id));
                }
              }
            }
          }
        }
        if (version < 36) {
          // Adds Player.subPositionOverride (user-pinned OT/OG/C etc.). Purely
          // additive + optional: absent = no override = prior ratings-derived
          // behavior, so no data transform is needed. The bump just versions
          // the new field so saves round-trip cleanly.
        }
        if (version < 37) {
          // v37 is the first version that writes compact stat lines (zero
          // stat fields left out on disk — saveStatCompaction.ts). There is
          // nothing to transform: storage.getItem expands every save before
          // it gets here, whatever version wrote it, so the state is already
          // full. The bump marks saves that code from before v37 cannot read
          // correctly (it would see the omitted fields as undefined).
        }
        if (version < 38) {
          // Repair players stranded on IR. Season rollover used to clear the
          // onIR flag without moving the player from team.injuredReserve back
          // to team.roster, so he stayed on the team by teamId but counted
          // nowhere (roster count, position breakdown, depth chart, payroll).
          // Put every such player back on the active roster and drop IR ids
          // of players who have since left the team. Players whose onIR flag
          // is still set are really on IR and stay there.
          const s38 = state as { teams?: Team[]; players?: Player[] };
          if (Array.isArray(s38.teams) && Array.isArray(s38.players)) {
            const players38 = s38.players;
            s38.teams = s38.teams.map(t =>
              returnInjuredReserveToRoster(t, players38, { onlyCleared: true }).team,
            );
          }
        }
        return state;
      },
    },
  ),
);

// ---------------------------------------------------------------------------
// flushToStorage: force-write current state to IndexedDB
// ---------------------------------------------------------------------------

/**
 * Write the current league to IndexedDB now, superseding any queued autosave,
 * and resolve once the write has landed.
 *
 * Call this before router.push() after any store mutation to guarantee the
 * navigation target will rehydrate fresh data.
 */
export async function flushToStorage(): Promise<boolean> {
  // Same rule as the persist storage: never write the empty pre-load state,
  // nor an exhibition league over the player's real save.
  if (saveLoadStatus !== 'ready' || savesSuspended) return true;
  const { partialize } = useGameStore.persist.getOptions();
  const state = useGameStore.getState();
  const envelope = { state: partialize ? partialize(state) : state, version: SAVE_VERSION };
  queueWrite(AUTOSAVE_KEY, envelope, serializeSave);
  await flushPendingWrites();
  // Mirror the autosave to the user's account when cloud sync is on (no-op
  // otherwise). Fire-and-forget + debounced so it never blocks the local save;
  // compressed, and sent to its own cloud slot (see cloudAutosave.ts).
  // The cloud copy is the same compact form as the local one; every restore
  // goes through the persist getItem, which expands it.
  if (isCloudSyncEnabled()) scheduleCloudAutosavePush(serializeSave(envelope));
  // False when the browser refused the write: what is on disk is still the
  // previous save, so a caller about to reload the page would lose progress.
  return getWriteFailure(AUTOSAVE_KEY) === null;
}

// ---------------------------------------------------------------------------
// Market scale (pay by rank): see MarketScale in salary.ts
// ---------------------------------------------------------------------------

/**
 * The scale the league should be on right now, or the one it has if that is still right.
 *  - none yet (a new league, or a save from before 12/30): measure the active rosters and use that as both the
 *    start and the present. An old save is anchored to where it is today rather than where it began.
 *  - a new season has started: keep the start, re-measure the present.
 * Only measured in preseason and the regular season, when rosters are full. Through the playoffs and the
 * offseason the season's scale stands, so an ask does not move as rosters empty into free agency.
 */
export function nextMarketScale(state: Pick<LeagueState, 'marketScale' | 'season' | 'phase' | 'teams' | 'players'>): MarketScale | null {
  const current = state.marketScale ?? null;
  if (state.teams.length === 0) return current;
  // A scale from another league (a different size, or seasons away) is not this league's.
  const foreign = current && (current.teamCount !== state.teams.length || current.season > state.season || current.season < state.season - 1);
  const usable = current && !foreign ? current : null;
  if (usable && usable.season === state.season) return usable;
  if (state.phase !== 'preseason' && state.phase !== 'regular') return usable;
  const byId = new Map(state.players.map(p => [p.id, p]));
  // `roster ?? []`: a damaged save can hold a team with no roster list, and this runs on every store change.
  const active = state.teams.flatMap(t => (t.roster ?? []).map(id => byId.get(id)).filter((p): p is Player => !!p && !p.retired));
  const now = ratingsAtReferenceRanks(active, state.teams.length);
  if (Object.keys(now).length === 0) return usable;
  return { season: state.season, teamCount: state.teams.length, base: usable?.base ?? now, now };
}

// Keep the league's scale current and hand it to the salary model. Runs on every store change, so the checks
// that decide nothing has changed (same season, same scale object) come first and are cheap.
{
  let applied: MarketScale | null | undefined;
  let appliedCap: number | undefined;
  const syncMarketScale = (state: LeagueState) => {
    const cap = state.teams[0]?.salaryCap;
    if (cap !== appliedCap) {
      appliedCap = cap;
      setLeagueCap(cap);
    }
    const next = nextMarketScale(state);
    if (next !== (state.marketScale ?? null)) {
      useGameStore.setState({ marketScale: next });
      return; // the setState above re-enters with the new scale in place
    }
    if (next !== applied) {
      applied = next;
      setMarketScale(next);
    }
  };
  useGameStore.subscribe(syncMarketScale);
  syncMarketScale(useGameStore.getState());
}

// Autosave failures: wake the UI, and report the first one of this page load
// (name + size tell a full store from a blocked one).
onWriteResult((key, failure) => {
  if (key !== AUTOSAVE_KEY) return;
  saveWriteListeners.forEach(l => l());
  if (!failure || saveWriteFailureReported) return;
  saveWriteFailureReported = true;
  const { season, week, phase } = useGameStore.getState();
  trackEvent('save_write_failed', {
    name: failure.name,
    message: failure.message.slice(0, 200),
    mb: Math.round(failure.bytes / 1e5) / 10,
    season,
    week,
    phase,
  });
});

/**
 * Start writing any queued autosave without waiting on it — for pagehide and
 * visibilitychange handlers, where the page may not get to finish async work.
 */
export function flushPendingSave(): void {
  void flushPendingWrites();
}
