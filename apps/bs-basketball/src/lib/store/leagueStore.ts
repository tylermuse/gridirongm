/**
 * BS Hoops league store.
 *
 * Zustand store holding the active BaseLeagueState. The state is large
 * (1+ MB serialized for a fresh league), so we intentionally do NOT use the
 * persist middleware — that would slam localStorage on every update. We
 * persist explicitly via the Dexie helpers in ../persistence/db.
 *
 * Flow:
 *   - newLeague(opts)        → createNewBasketballLeague + save to Dexie
 *   - loadLeague(id)         → fetch from Dexie + load into store
 *   - continueLatest()       → load most recent save
 *   - clearActive()          → drop active league from memory (saves stay)
 *
 * Saving is automatic-on-creation in v1. Later we'll add per-tick autosave
 * once we have a calendar advance flow (2C-4).
 */

'use client';

import { create } from 'zustand';
import {
  createNewBasketballLeague,
  type CreateBasketballLeagueOptions,
} from '../league/createLeague';
import {
  convertBbgmLeague,
  loadHoopsLeagueFromUrl,
} from '../data/leagueImport';
import { leagueFromImport } from '../league/fromImport';
import { backfillPlayerPhotos } from '../data/photoBackfill';
import {
  saveLeague,
  LeagueSaveError,
  loadLeague as loadLeagueFromDb,
  mostRecentLeague,
  type BasketballLeagueState,
} from '../persistence/db';
import { simNextGameForTeam } from '../sim/runNextGame';
import { simNextDay } from '../sim/runSimDay';
import { simRangeStep, scheduledDaysThrough } from '../sim/simRange';
import {
  initializePlayoffs,
  simPlayoffDay,
  currentPlayoffRound,
  isRegularSeasonComplete,
  getBracket,
} from '../playoffs';
import { enterOffseason, startNextSeason, canAdvanceSeason } from '../season';
import {
  makeDraftPick,
  autoPickCurrent,
  autoPickUntilUser,
  revealLottery as revealLotteryState,
  getDraft,
  currentSlot,
} from '../draft';
import { pickKey } from '../trade/picks';
import { basketballPickTradeValue, basketballTradeValue } from '@bs/sport-basketball';
import {
  applyCapRules,
  getMaxRoster,
  getTradeDeadlineDay,
  withCommissionerSettings,
  resetCommissionerSettings,
  type CommissionerSettings,
} from '../rules/leagueRules';
import { resolveUserOffer, negotiateOffer, releasePlayer as releasePlayerState, runAiFreeAgency, closePreseasonWindow, isPreseasonWindowOpen, FA_DAYS, type Offer, type OfferResult, type Negotiation } from '../freeAgency';
import { applyRelease, applyWalk } from '../roster/release';
import { playThroughInjury as playThroughInjuryState } from '../injuries';
import { extensionMarket, extensionAccepted, buildExtension } from '../roster/extension';
import { negotiateExtension, acceptExtensionAsk, getTalk, openTalk, currentAsk, type OfferResponse } from '../roster/negotiation';
import { executeTrade, proposeTrade as proposeTradeLib, type TradeSideInput, type ProposeResult } from '../trade';
import { acceptTradeProposal, declineTradeProposal, counterTradeProposal, setTradeBlock as setTradeBlockLib, newProposalNote, type ProposalResponse, type CounterResult } from '../trade/proposals';
import type { DealSuggestion } from '../trade/finder';
import { tradeGradeRevealFromValues } from '../trade/gradeReveal';
import { addPendingArrivals, clearPendingArrivals as clearPendingArrivalsLib } from '../trade/arrivals';
import { useTradeReveal } from './tradeReveal';
import { setTeamLineup } from '../lineup';
import { installCoach, fireCoach as fireCoachLib, extendCoach as extendCoachLib, type ExtensionResult } from '../coaching/contracts';
import { userExpiringCoaches } from '../coaching/carousel';
import type { StaffRole } from '../coaching/coaches';
import { createRng } from '@bs/sport-basketball';
import { clearGmFired, getGmFired } from '../approval';
import { trackEvent } from '@bs/core/analytics/track';
import { trackFeature } from '@bs/core/analytics/feature';
import {
  daySimmedProps,
  rosterFileName,
  seasonCompletedProps,
  seasonsCompleted,
  startMode,
  type DaySimMode,
} from '../telemetry/gameplay';
import { setGodMode as setGodModeLib, editPlayer as editPlayerLib, createPlayer as createPlayerLib, editCoachRatings as editCoachRatingsLib, setAwardOverride as setAwardOverrideLib, type PlayerEdit, type CreatePlayerOpts, type CoachRatingsEdit, type AwardOverrideKey } from '../godMode/godMode';
import { revealFaIntel } from '../freeAgency/intel';
import { forceUserGameResult } from '../godMode/forceGame';
import { relocateTeam as relocateTeamLib, type FranchiseEdit } from '../godMode/relocate';
import {
  startExpansion as startExpansionLib,
  setUserProtection,
  beginExpansionDraft as beginExpansionDraftLib,
  makeExpansionPick,
  autoExpansionUntilUser,
  finishExpansion as finishExpansionLib,
  type ExpansionTeamConfig,
  type RealignmentPlan,
} from '../expansion';
import { buildGmSyncPayload, syncGmStats, computeUserDraftGrade } from '../gm/gmSync';
import { scoutProspect as scoutProspectState, scoutMany as scoutManyState, toggleWatchlist as toggleWatchlistState } from '../scouting';
import type { ScoutLevel } from '../draft/types';
import { markChangelogSeen as markChangelogSeenState } from '../ui/changelog';
import { allStarNote, getAllStarDay } from '../allStar/allStar';
import { celebrateSim } from '../moments/celebrate';
import type { TeamId, BaseCoach, PlayerId } from '@bs/core/adapter';
import type { BasketballLineup, BasketballPlayer, BasketballTeam, BasketballGamePlan } from '@bs/sport-basketball';

interface LeagueStore {
  /** Currently loaded league, or null if user hasn't started one. */
  league: BasketballLeagueState | null;
  /** True while an async load/create is in flight. */
  loading: boolean;
  /** A restore of the latest save has been attempted since the app loaded
   *  (or since the league was last cleared). Lets useLeagueOrHydrate ask once
   *  instead of every time a page mounts with no league. */
  restoreTried: boolean;
  /** Last error message, or null. */
  error: string | null;
  /** Transient sim-result toast (new object each sim → re-triggers display). */
  simToast: { text: string } | null;
  /** Live progress of a bulk sim (Sim Week / to Deadline / Rest of Season),
   *  updated as each day is simmed; null when no bulk sim is running. */
  simProgress: { done: number; total: number } | null;
  /** Dismiss the sim toast. */
  dismissToast: () => void;
  /** Clear the current error message (dismisses the error banner). */
  clearError: () => void;

  /** Mark the current changelog version as seen (persisted on the league). */
  markChangelogSeen: () => Promise<void>;

  /** Create a fresh league and persist it. */
  newLeague: (opts?: CreateBasketballLeagueOptions) => Promise<void>;

  /** Import a BBGM/ZenGM roster file from a URL, build a league, and persist it.
   *  Returns true on success. The new league has no user team yet — call
   *  pickUserTeam next. */
  importLeagueFromUrl: (url: string) => Promise<boolean>;

  /** Import from already-parsed BBGM JSON (the file-upload path). */
  importLeagueFromData: (raw: unknown) => Promise<boolean>;

  /** Load an existing league by id. */
  loadLeague: (id: string) => Promise<void>;

  /** Continue the most recently saved league. */
  continueLatest: () => Promise<void>;

  /** Persist current in-memory league. No-op if none loaded. */
  saveActive: () => Promise<void>;

  /** Commissioner setting: set a flat salary cap for the league (null clears it,
   *  reverting to the standard inflation-based cap). Persisted on the league. */
  setCommissionerSalaryCap: (cap: number | null) => Promise<void>;

  /** League Rules: merge a patch into sportData.commissionerSettings (undefined
   *  = back to default) and persist. */
  updateLeagueRules: (patch: Partial<CommissionerSettings>) => Promise<void>;

  /** League Rules: clear every commissioner rule back to stock. */
  resetLeagueRules: () => Promise<void>;

  /** Drop the active league from memory (does NOT delete the save). */
  clearActive: () => void;

  /** Set which team the user is GMing. Persisted via Dexie. */
  pickUserTeam: (teamId: TeamId) => Promise<void>;

  /** God Mode (save-level): toggle, and edit a player's overall/age/potential. */
  setGodMode: (on: boolean) => Promise<void>;
  godEditPlayer: (playerId: string, patch: PlayerEdit) => Promise<void>;
  /** God Mode: set a head coach's ratings (clamped 0-99). No-op when off. */
  godEditCoachRatings: (coachId: string, patch: CoachRatingsEdit) => Promise<void>;
  /** God Mode: pick this season's winner of an award (null = back to the vote). */
  godSetAwardWinner: (award: AwardOverrideKey, playerId: string | null) => Promise<void>;
  /** God Mode: generate a new player onto a team or into free agency. */
  godCreatePlayer: (opts: CreatePlayerOpts) => Promise<string | null>;
  /** FA intel: spend one of this window's intel reports on a free agent. */
  revealFaIntel: (playerId: string) => Promise<void>;
  /** God Mode: force the user's next scheduled game to a win/loss. */
  forceUserGame: (win: boolean) => Promise<boolean>;
  /** God Mode: relocate / rebrand a franchise (city, name, abbrev, colors). */
  relocateTeam: (teamId: string, edit: FranchiseEdit) => Promise<void>;

  /** Finish an imported league's inaugural draft → tip into the current
   *  season's preseason (no year roll); undrafted prospects become free agents. */
  finishInauguralDraft: () => Promise<void>;

  /** Sim the next scheduled game involving the user's team. Returns the
   *  played game's id on success, or null if there's no game to sim. */
  simNextUserGame: () => Promise<string | null>;

  /** Sim every scheduled game on the next day-of-season. Returns the day
   *  + number of games on success. */
  simDay: () => Promise<{ day: number; gamesSimmed: number } | null>;

  /** Advance day-by-day until the user team plays, then return that game (for
   *  the live viewer) plus the rest of the day's slate. No spoiler toast. */
  watchNextUserGame: () => Promise<{ userGameId: string; dayGameIds: string[]; day: number } | null>;
  /** Sim playoff days until the user's team plays, then return that game to watch. */
  watchNextPlayoffGame: () => Promise<{ userGameId: string; dayGameIds: string[]; day: number } | null>;

  /** Bulk-sim to a milestone: a week ahead, the trade deadline, or the end of
   *  the regular season. Returns days + games simmed. */
  simRange: (target: 'week' | 'deadline' | 'allstar' | 'season') => Promise<{ daysSimmed: number; gamesSimmed: number } | null>;

  /** Seed + generate the playoff bracket once the regular season is done.
   *  Returns true if playoffs were started (or already running). */
  startPlayoffs: () => Promise<boolean>;

  /** Sim one playoff "day" — the next game of every active series. Returns
   *  the games simmed + champion id (set only when the Finals finish). */
  simPlayoffDay: () => Promise<{ gamesSimmed: number; champion: string | null } | null>;

  /** Sim until the current playoff round resolves. */
  simPlayoffRound: () => Promise<{ gamesSimmed: number; champion: string | null } | null>;

  /** Sim the rest of the postseason to a champion. */
  simAllPlayoffs: () => Promise<{ gamesSimmed: number; champion: string | null } | null>;

  /** Enter the offseason once a champion is crowned: age/retire players and
   *  set up the draft. Returns true on success (or if already in offseason). */
  enterOffseason: () => Promise<boolean>;

  /** Make the user team's current draft pick. */
  draftPick: (prospectId: string) => Promise<boolean>;
  /** Trade picks (and players) within the current draft (updates the live order). */
  tradeDraftPicks: (partnerId: string, sendOveralls: number[], getOveralls: number[], sendPlayerIds?: string[], getPlayerIds?: string[]) => Promise<{ accepted: boolean; reason: string }>;

  /** Auto-make the pick currently on the clock (AI). */
  simDraftPick: () => Promise<boolean>;

  /** Auto-pick until the user team is on the clock or the draft ends. */
  simDraftToUser: () => Promise<boolean>;

  /** Auto-pick every remaining selection, including the user's. */
  simDraftAll: () => Promise<boolean>;

  /** Reveal the lottery order (cosmetic gate). */
  revealLottery: () => Promise<void>;

  /** Scout a draft prospect up to a tier (default full evaluation), spending points. */
  scoutProspect: (prospectId: string, level?: Exclude<ScoutLevel, 0>) => Promise<void>;

  /** Scout several prospects to one tier in a single save (auto-scout). */
  scoutProspects: (prospectIds: string[], level: Exclude<ScoutLevel, 0>) => Promise<void>;

  /** Star / unstar a prospect on the draft watchlist. */
  toggleWatchlist: (prospectId: string) => Promise<void>;

  /** Finalize the offseason and tip off the next season. Returns the new
   *  season number, or null if the draft isn't complete. */
  startNextSeason: () => Promise<number | null>;

  /** Make a free-agent offer for the user team. Optionally release a player to
   *  open a roster spot. Returns the resolution (signed / elsewhere / rejected). */
  signFreeAgent: (playerId: string, offer: Offer, releaseId?: string) => Promise<OfferResult | null>;
  /** Run CPU free agency (other teams sign/upgrade); rounds controls how far. Returns count. */
  simFreeAgency: (rounds?: number) => Promise<number>;
  /** Advance the FA day clock by `days` (price decay applies) + run CPU FA. */
  advanceFreeAgency: (days: number) => Promise<number>;
  /** Tip off the regular season from the FA window: closes free agency and marks
   *  the season underway WITHOUT simming Day 1 (the first game stays unplayed). */
  beginRegularSeason: () => Promise<boolean>;

  /** Negotiate a free-agent offer: signs if it clears the bar, otherwise
   *  returns the agent's counter (no state change). */
  negotiateFreeAgent: (playerId: string, offer: Offer, releaseId?: string) => Promise<Negotiation | null>;

  /** Execute a (pre-validated) two-team trade. Returns true on success. */
  executeTrade: (sides: TradeSideInput[]) => Promise<boolean>;
  proposeTrade: (sides: TradeSideInput[]) => Promise<ProposeResult | null>;
  /** Accept / decline a persisted AI trade proposal. */
  respondToProposal: (id: string, action: 'accept' | 'decline') => Promise<ProposalResponse | null>;
  /** Counter an AI proposal with an edited (user-perspective) package. */
  counterProposal: (id: string, deal: DealSuggestion) => Promise<CounterResult | null>;
  /** Persist the user's trading block (AI offers target these players). */
  setTradeBlock: (playerIds: string[]) => Promise<void>;
  /** The dashboard has shown the players who arrived by trade: drop the queue. */
  clearPendingArrivals: () => Promise<void>;

  /** Persist a team's lineup (the sim uses it when valid). Returns true on success. */
  saveLineup: (teamId: string, lineup: BasketballLineup) => Promise<boolean>;

  /** Persist a team's pre-game plan (the sim biases the box score by it). */
  saveGamePlan: (teamId: string, plan: BasketballGamePlan) => Promise<boolean>;

  /** Hire a coach (head or dev) for a team on a market deal. An incumbent in
   *  that role is fired — his remaining guaranteed salary becomes dead money. */
  hireCoach: (teamId: string, coach: BaseCoach) => Promise<boolean>;
  /** Fire a team's coach (dead money = remaining salary). A fired head coach is
   *  replaced by an interim until a hire. */
  fireCoach: (teamId: string, role: StaffRole) => Promise<boolean>;
  /** Offer an extension of `years`; returns the coach's verdict. */
  extendCoach: (teamId: string, role: StaffRole, years: number) => Promise<ExtensionResult | null>;

  /** Waive a rostered player to free agency (opens a roster spot). */
  releasePlayer: (playerId: string, stretch?: boolean) => Promise<boolean>;
  /** Re-sign window "Let Walk": an expiring player leaves with no dead cap
   *  (anyone still under contract past this season is a normal release). */
  walkPlayer: (playerId: string) => Promise<boolean>;
  playThroughInjury: (playerId: string) => Promise<boolean>;

  /** Negotiate a contract extension. The player accepts a fair offer (a touch
   *  under market, for loyalty) and the years append to the end of the deal. */
  extendPlayer: (playerId: string, offer: Offer) => Promise<{ accepted: boolean; message: string } | null>;

  /** R2-1: batch-extend N players in a single state update + single save. Used
   *  by Re-sign All so we don't fire N sequential extendPlayer calls (each
   *  rebuilds + persists league state, visibly stalling on a full class). */
  /** Multi-round re-sign/extension talks: one offer = one round (accept /
   *  counter / offended / walks). Persists the talk state per player. */
  negotiateExtension: (playerId: string, offer: Offer) => Promise<OfferResponse | null>;
  /** "Offer what he wants" — sign at his current ask (always cap-legal). */
  acceptExtensionAsk: (playerId: string) => Promise<OfferResponse | null>;
  extendPlayersBulk: (signings: { playerId: string; offer: Offer }[]) => Promise<{ accepted: number; declined: number }>;

  /** R2-1: batch-release N players in one pass — pair to extendPlayersBulk for
   *  the "Let All Walk" action (walk semantics: expiring players leave with no
   *  dead cap, see walkPlayer). Returns the count released. */
  releasePlayersBulk: (playerIds: string[]) => Promise<number>;

  /** Expansion (offseason, after the draft): create 1-2 franchises with the
   *  accepted realignment; optionally take over one of them. */
  startExpansion: (configs: ExpansionTeamConfig[], plan: RealignmentPlan, takeOverIndex: number | null) => Promise<boolean>;
  /** Submit the user team's protected list (≤ 8). */
  protectPlayers: (playerIds: string[]) => Promise<boolean>;
  /** Lock protections and open the expansion draft. */
  beginExpansionDraft: () => Promise<boolean>;
  /** User's pick for their (taken-over) expansion team. */
  expansionPick: (playerId: string) => Promise<boolean>;
  /** Sim expansion picks until the user is on the clock (or `all` to the end). */
  simExpansionDraft: (all?: boolean) => Promise<boolean>;
  /** Fill new rosters to the minimum and close the expansion. */
  finishExpansion: () => Promise<boolean>;
}

/** Shared wrapper for the pure expansion transitions: apply, persist, report. */
async function applyLeague(
  get: () => LeagueStore,
  set: (p: Partial<LeagueStore>) => void,
  label: string,
  fn: (league: BasketballLeagueState) => BasketballLeagueState,
): Promise<boolean> {
  const current = get().league;
  if (!current) { set({ error: 'No league loaded.' }); return false; }
  try {
    const league = fn(current);
    await saveLeague(league);
    set({ league, error: null });
    return true;
  } catch (err) {
    console.error(`[bs-hoops] ${label} failed:`, err);
    set({ error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

/** The last "your change is not saved" error shown, so the save that fixes it can take it down. */
let unsavedError: string | null = null;

/** Save a change that is already on screen. A refused save can't undo it, so tell
 *  the player a reload will lose it; the next save that lands includes it. */
async function saveApplied(
  get: () => LeagueStore,
  set: (p: Partial<LeagueStore>) => void,
  label: string,
  league: BasketballLeagueState,
): Promise<boolean> {
  try {
    await saveLeague(league);
    if (unsavedError && get().error === unsavedError) set({ error: null });
    unsavedError = null;
    return true;
  } catch (err) {
    console.error(`[bs-hoops] ${label} save failed:`, err);
    unsavedError = err instanceof LeagueSaveError ? err.appliedMessage : err instanceof Error ? err.message : String(err);
    set({ error: unsavedError });
    return false;
  }
}

/** Error text for a sim that shows its progress as it runs. Days already on
 *  screen can't be held back like a one-day sim, so say a reload will lose them. */
function longSimError(err: unknown, showing: boolean): string {
  if (showing && err instanceof LeagueSaveError) return (unsavedError = err.appliedMessage);
  return err instanceof Error ? err.message : String(err);
}

/** One-line summary for the sim toast: games simmed + the user team's most
 *  recent result. */
/** Push the league's commissioner salary-cap override into the engine's module
 *  cache (§1.5). Called on every load/create so the pure basketballSalaryCap()
 *  honors it, and cleared (null) for a league that hasn't set one. */
function syncCapOverride(league: BasketballLeagueState | null): void {
  // League Rules: the flat cap override plus cap growth, tax line/rate, aprons,
  // max-contract % and minimum-salary scale — all through one resolver.
  applyCapRules(league);
}

function simSummary(league: BasketballLeagueState, gamesSimmed: number): string {
  const base = `${gamesSimmed} game${gamesSimmed === 1 ? '' : 's'} simmed`;
  const uid = league.userTeamId;
  if (!uid) return base;
  let latest: (typeof league.games)[number] | null = null;
  let latestDay = -1;
  for (const g of league.games) {
    if (g.status !== 'played' || !g.finalScore) continue;
    if (g.homeTeamId !== uid && g.awayTeamId !== uid) continue;
    const d = (g.sportData as { dayOfSeason?: number } | undefined)?.dayOfSeason ?? 0;
    if (d > latestDay) { latestDay = d; latest = g; }
  }
  if (!latest || !latest.finalScore) return base;
  const isHome = latest.homeTeamId === uid;
  const us = isHome ? latest.finalScore.home : latest.finalScore.away;
  const them = isHome ? latest.finalScore.away : latest.finalScore.home;
  const oppId = isHome ? latest.awayTeamId : latest.homeTeamId;
  const opp = league.teams.find(t => t.id === oppId);
  return `${base} · You ${us > them ? 'won' : 'lost'} ${us}–${them} ${isHome ? 'vs' : '@'} ${opp?.abbreviation ?? ''}`.trim();
}

/**
 * True when `read` is still the live league, i.e. nothing else committed since
 * this action took its snapshot. Actions read `current`, await (paint yield +
 * Dexie save), then commit, so a double-clicked Sim / Enter Offseason runs the
 * same transition twice from one snapshot. Only the first commit actually
 * advanced the save; gameplay telemetry reports just that one so each event
 * fires once per real occurrence.
 */
function isLiveSnapshot(get: () => LeagueStore, read: BasketballLeagueState): boolean {
  return get().league === read;
}

/** Emit `day_simmed` for a regular-season sim that committed from `read`. */
function trackDaySimmed(
  get: () => LeagueStore,
  read: BasketballLeagueState,
  mode: DaySimMode,
  days: number,
  games: number,
): void {
  if (days > 0 && isLiveSnapshot(get, read)) trackEvent('day_simmed', daySimmedProps(read, mode, days, games));
}

/** Leagues a bulk sim has already reported from. */
const reportedRanges = new WeakSet<BasketballLeagueState>();

/** Emit `day_simmed` for a bulk sim. It repaints as it runs, so the live league
 *  is no longer `read` by the end; a double click is caught by the snapshot
 *  both runs started from instead. */
function trackRangeSimmed(read: BasketballLeagueState, mode: DaySimMode, days: number, games: number): void {
  if (days <= 0 || reportedRanges.has(read)) return;
  reportedRanges.add(read);
  trackEvent('day_simmed', daySimmedProps(read, mode, days, games));
}

/** Friendly error copy for a failed import. */
function importErrorMessage(err: unknown): string {
  // The file was fine; the browser had no room for the new league.
  if (err instanceof LeagueSaveError) return err.message;
  const msg = err instanceof Error ? err.message : String(err);
  return `Couldn't import that roster file. ${msg}`;
}

/** Yield a frame so the browser can paint the loading state before a heavy,
 *  synchronous sim blocks the main thread — keeps clicking Sim responsive (INP).
 *  No-op-safe on the server. */
function yieldToPaint(): Promise<void> {
  return new Promise(resolve => {
    if (typeof window === 'undefined') { resolve(); return; }
    window.setTimeout(resolve, 0);
  });
}

/**
 * Sim playoff days one at a time until the bracket completes or `stopAfter`
 * says so, handing the league to `onProgress` every ~150ms so the bracket and
 * ticker update live (same treatment as the regular-season bulk sims).
 */
async function stepPlayoffDays(
  start: BasketballLeagueState,
  stopAfter: (league: BasketballLeagueState) => boolean,
  onProgress: (league: BasketballLeagueState, days: number) => void,
): Promise<{ league: BasketballLeagueState; gamesSimmed: number; champion: string | null } | null> {
  let league = start;
  let gamesSimmed = 0;
  let champion: string | null = null;
  let days = 0;
  let lastPublish = Date.now();
  for (let guard = 0; guard < 160; guard++) {
    const r = simPlayoffDay(league);
    if (!r) break;
    league = r.league;
    gamesSimmed += r.gamesSimmed;
    champion = r.champion ?? champion;
    days += 1;
    const bracket = getBracket(league);
    if (!bracket || bracket.complete || stopAfter(league)) break;
    if (Date.now() - lastPublish >= 150) {
      onProgress(league, days);
      await nextFrame();
      lastPublish = Date.now();
    }
  }
  return gamesSimmed === 0 ? null : { league, gamesSimmed, champion };
}

/** Wait for the browser to actually paint (rAF → next task), with a timer
 *  fallback for background tabs where rAF is paused. Used between days of a
 *  bulk sim so each published day renders. */
function nextFrame(): Promise<void> {
  return new Promise(resolve => {
    if (typeof window === 'undefined') { resolve(); return; }
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    window.requestAnimationFrame(() => window.setTimeout(finish, 0));
    window.setTimeout(finish, 60);
  });
}

/**
 * After the user signs a free agent during the preseason window, the market
 * should move: advance the FA clock one day and run a round of CPU free agency
 * so rivals compete for (and sometimes sign away) the remaining pool. No-op once
 * the regular season is underway (mid-season signings don't burn an offseason
 * day). Returns the updated league and how many league-wide moves happened.
 */
function advanceMarketAfterSigning(league: BasketballLeagueState): { league: BasketballLeagueState; aiSignings: number; day: number } {
  const sd = league.sportData as { faDay?: number };
  const day = sd.faDay ?? 0;
  // Only during the open preseason FA window.
  if (!isPreseasonWindowOpen(league) || day >= FA_DAYS) {
    return { league, aiSignings: 0, day };
  }
  const newDay = Math.min(FA_DAYS, day + 1);
  const withDay = { ...league, sportData: { ...(league.sportData as object), faDay: newDay } } as BasketballLeagueState;
  const { league: after, signings } = runAiFreeAgency(withDay, { rounds: 1 });
  return { league: after as BasketballLeagueState, aiSignings: signings.length, day: newDay };
}

/**
 * Whichever button plays the first game of a season, the preseason free-agency
 * window closes first and AI teams finish their offseason shopping — exactly
 * what "Start the Season" does. Watch Live (offered in the preseason) and the
 * sim actions used to go straight to the games, so a season tipped off that way
 * skipped the AI's tip-off signings and left the best free agents on the market
 * all year. A no-op once the season is underway.
 */
function tipOffIfPreseason(league: BasketballLeagueState): BasketballLeagueState {
  return isPreseasonWindowOpen(league) ? (closePreseasonWindow(league).league as BasketballLeagueState) : league;
}

export const useLeagueStore = create<LeagueStore>((set, get) => ({
  league: null,
  loading: false,
  restoreTried: false,
  error: null,
  simToast: null,
  simProgress: null,
  dismissToast() { set({ simToast: null }); },
  clearError() { set({ error: null }); },

  async markChangelogSeen() {
    const current = get().league;
    if (!current) return;
    const league = markChangelogSeenState(current);
    set({ league });
    try { await saveLeague(league); } catch (err) { console.error('[bs-hoops] markChangelogSeen failed:', err); }
  },

  async newLeague(opts) {
    set({ loading: true, error: null });
    try {
      const league = createNewBasketballLeague(opts);
      await saveLeague(league);
      set({ league, loading: false });
      // Each call creates (and saves) a distinct league, so each one counts.
      // No `team`: Hoops picks the team AFTER creation (see team_picked).
      trackEvent('league_created', {
        source: 'generated',
        roster_file: null,
        start_mode: startMode(league),
        season: league.currentSeason,
      });
    } catch (err) {
      console.error('[bs-hoops] newLeague failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
    }
  },

  async importLeagueFromUrl(url) {
    set({ loading: true, error: null });
    try {
      const imported = await loadHoopsLeagueFromUrl(url);
      const league = leagueFromImport(imported);
      await saveLeague(league);
      set({ league, loading: false });
      trackEvent('league_created', {
        source: 'import',
        roster_file: rosterFileName(url),
        upload: false,
        start_mode: startMode(league),
        season: league.currentSeason,
      });
      return true;
    } catch (err) {
      console.error('[bs-hoops] importLeagueFromUrl failed:', err);
      set({ loading: false, error: importErrorMessage(err) });
      return false;
    }
  },

  async importLeagueFromData(raw) {
    set({ loading: true, error: null });
    try {
      const imported = convertBbgmLeague(raw as Parameters<typeof convertBbgmLeague>[0]);
      const league = leagueFromImport(imported);
      await saveLeague(league);
      set({ league, loading: false });
      trackEvent('league_created', {
        source: 'import',
        roster_file: null,
        upload: true,
        start_mode: startMode(league),
        season: league.currentSeason,
      });
      return true;
    } catch (err) {
      console.error('[bs-hoops] importLeagueFromData failed:', err);
      set({ loading: false, error: importErrorMessage(err) });
      return false;
    }
  },

  async loadLeague(id) {
    set({ loading: true, error: null });
    try {
      const league = await loadLeagueFromDb(id);
      if (!league) {
        set({ loading: false, error: 'League not found.' });
        return;
      }
      set({ league, loading: false });
    } catch (err) {
      console.error('[bs-hoops] loadLeague failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
    }
  },

  async continueLatest() {
    set({ loading: true, error: null, restoreTried: true });
    try {
      const meta = await mostRecentLeague();
      if (!meta) {
        // EPIC-A — "no saved leagues" is a normal first-run state, not an
        // error. Surfacing it as `error: '...'` made the ErrorBanner render
        // a red 'Something went wrong' toast that persisted across pages on
        // first load. Just complete silently; pages that need to react to
        // "no league loaded" check `!league && !loading` directly.
        set({ loading: false });
        return;
      }
      const loaded = await loadLeagueFromDb(meta.id);
      if (!loaded) {
        set({ loading: false, error: 'Most recent save was corrupted.' });
        return;
      }
      // BUG-31b: pre-fix saves don't have photoUrl on existing players. Run
      // the one-shot photo backfill (fetches the bundled NBA roster, matches
      // by first+last, patches sportData.photoUrl). Persists the patched
      // league back to Dexie so we don't repeat the fetch on next hydrate.
      // If the photo backfill (network fetch of the bundled roster) stalls, the
      // store would never leave loading:true and pages like /buzz hang on an
      // infinite skeleton. The league is already loaded here — the backfill only
      // enriches photos — so bound it to 5s and fall back to the un-enriched
      // league rather than hanging forever.
      const league = await Promise.race<typeof loaded>([
        backfillPlayerPhotos(loaded),
        new Promise<typeof loaded>(resolve => setTimeout(() => resolve(loaded), 5000)),
      ]);
      if (league !== loaded) {
        try { await saveLeague(league); } catch (err) { console.warn('[bs-hoops] photo backfill save failed', err); }
      }
      set({ league, loading: false });
    } catch (err) {
      console.error('[bs-hoops] continueLatest failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
    }
  },

  async saveActive() {
    const league = get().league;
    if (!league) return;
    await saveApplied(get, set, 'saveActive', league);
  },

  async setCommissionerSalaryCap(cap) {
    await get().updateLeagueRules({ salaryCap: typeof cap === 'number' && cap > 0 ? cap : undefined });
  },

  async updateLeagueRules(patch) {
    const current = get().league;
    if (!current) return;
    // Pure merge (+ cap-growth re-anchoring) lives in lib/rules; the store
    // subscription pushes the cap rules into the engine. Just set + save.
    const league = withCommissionerSettings(current, patch) as BasketballLeagueState;
    set({ league });
    await saveApplied(get, set, 'updateLeagueRules', league);
  },

  async resetLeagueRules() {
    const current = get().league;
    if (!current) return;
    const league = resetCommissionerSettings(current) as BasketballLeagueState;
    set({ league });
    await saveApplied(get, set, 'resetLeagueRules', league);
  },

  clearActive() {
    set({ league: null, error: null, restoreTried: false });
  },

  async pickUserTeam(teamId) {
    const current = get().league;
    if (!current) return;
    // Taking over a team clears any prior "fired" state and starts a fresh GM
    // tenure — anchoring the firing grace period and zeroing the bad-season run
    // (BUG-22) so a new hire gets full runway, even after inheriting a loser.
    const withTenure = {
      ...current,
      userTeamId: teamId,
      sportData: {
        ...(current.sportData as Record<string, unknown>),
        gmTenureStartSeason: current.currentSeason,
        gmConsecutiveBadSeasons: 0,
      },
    };
    const updated = clearGmFired(withTenure);
    set({ league: updated });
    // The league_created team dimension: Hoops creates the league first and
    // picks the team after. Re-picking the team you already run isn't a pick.
    if (current.userTeamId !== teamId) {
      trackEvent('team_picked', {
        team: current.teams.find(t => t.id === teamId)?.abbreviation ?? null,
        season: current.currentSeason,
        phase: current.currentPhase,
        fired_takeover: !!getGmFired(current),
      });
    }
    await saveApplied(get, set, 'pickUserTeam', updated);
  },

  async setGodMode(on) {
    const current = get().league;
    if (!current) return;
    const league = setGodModeLib(current, on);
    set({ league });
    await saveApplied(get, set, 'setGodMode', league);
  },

  async godEditPlayer(playerId, patch) {
    const current = get().league;
    if (!current) return;
    const league = editPlayerLib(current, playerId, patch);
    set({ league });
    await saveApplied(get, set, 'godEditPlayer', league);
  },

  async godEditCoachRatings(coachId, patch) {
    const current = get().league;
    if (!current) return;
    const league = editCoachRatingsLib(current, coachId, patch);
    if (league === current) return;
    set({ league });
    await saveApplied(get, set, 'godEditCoachRatings', league);
  },

  async godSetAwardWinner(award, playerId) {
    const current = get().league;
    if (!current) return;
    const league = setAwardOverrideLib(current, award, playerId);
    if (league === current) return;
    set({ league });
    await saveApplied(get, set, 'godSetAwardWinner', league);
  },

  async godCreatePlayer(opts) {
    const current = get().league;
    if (!current) return null;
    const { league, playerId } = createPlayerLib(current, opts);
    if (!playerId) return null;
    set({ league });
    await saveApplied(get, set, 'godCreatePlayer', league);
    return playerId;
  },

  async revealFaIntel(playerId) {
    const current = get().league;
    if (!current) return;
    const league = revealFaIntel(current, playerId);
    if (league === current) return;
    set({ league });
    trackFeature('fa_intel');
    await saveApplied(get, set, 'revealFaIntel', league);
  },

  async forceUserGame(win) {
    const current = get().league;
    if (!current) return false;
    const forced = forceUserGameResult(tipOffIfPreseason(current), win);
    if (!forced) { set({ error: 'No upcoming game to force (God Mode off, spectating, or season over).' }); return false; }
    const league = celebrateSim(current, forced, 'day');
    set({ league, simToast: { text: win ? 'God Mode: forced a win 🛠️' : 'God Mode: forced a loss 🛠️' } });
    await saveApplied(get, set, 'forceUserGame', league);
    return true;
  },

  startExpansion: (configs, plan, takeOverIndex) =>
    applyLeague(get, set, 'startExpansion', l => startExpansionLib(l, configs, plan, { takeOverIndex })),
  protectPlayers: (playerIds) =>
    applyLeague(get, set, 'protectPlayers', l => setUserProtection(l, playerIds as PlayerId[])),
  beginExpansionDraft: () =>
    applyLeague(get, set, 'beginExpansionDraft', l => autoExpansionUntilUser(beginExpansionDraftLib(l), l.userTeamId)),
  expansionPick: (playerId) =>
    applyLeague(get, set, 'expansionPick', l => autoExpansionUntilUser(makeExpansionPick(l, playerId as PlayerId), l.userTeamId)),
  simExpansionDraft: (all) =>
    applyLeague(get, set, 'simExpansionDraft', l => autoExpansionUntilUser(l, all ? null : l.userTeamId)),
  finishExpansion: () =>
    applyLeague(get, set, 'finishExpansion', l => finishExpansionLib(l)),

  async relocateTeam(teamId, edit) {
    const current = get().league;
    if (!current) return;
    const league = relocateTeamLib(current, teamId, edit);
    set({ league });
    await saveApplied(get, set, 'relocateTeam', league);
  },

  async finishInauguralDraft() {
    const current = get().league;
    if (!current) return;
    const draft = getDraft(current);
    // Undrafted prospects fall to free agency.
    const undrafted = (draft?.poolIds ?? []).filter(id => {
      const p = current.players[id] as BasketballPlayer | undefined;
      return p && !p.rosterSlot;
    });
    const sd = { ...(current.sportData as Record<string, unknown>) };
    delete sd.draft;
    const league = {
      ...current,
      sportData: sd,
      currentPhase: 'preseason' as const,
      freeAgentIds: [...current.freeAgentIds, ...undrafted],
    } as BasketballLeagueState;
    set({ league });
    await saveApplied(get, set, 'finishInauguralDraft', league);
  },

  async simDay() {
    const current = get().league;
    if (!current) {
      set({ error: 'No league loaded.' });
      return null;
    }
    set({ loading: true, error: null });
    try {
      await yieldToPaint();
      const outcome = simNextDay(tipOffIfPreseason(current));
      if (!outcome) {
        set({ loading: false, error: 'No more scheduled games to sim.' });
        return null;
      }
      // Celebration cards for what this day did; never part of the sim itself.
      const league = celebrateSim(current, outcome.league, 'day');
      await saveLeague(league);
      trackDaySimmed(get, current, 'day', 1, outcome.gamesSimmed);
      set({ league, loading: false, simToast: { text: simSummary(outcome.league, outcome.gamesSimmed) + newProposalNote(current, outcome.league) + allStarNote(current, outcome.league) } });
      return { day: outcome.day, gamesSimmed: outcome.gamesSimmed };
    } catch (err) {
      console.error('[bs-hoops] simDay failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  async watchNextUserGame() {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return null; }
    const uid = current.userTeamId;
    if (!uid) { set({ error: 'Pick a team first.' }); return null; }
    set({ loading: true, error: null });
    await yieldToPaint();
    try {
      let league = tipOffIfPreseason(current);
      let result: { userGameId: string; dayGameIds: string[]; day: number } | null = null;
      let daysSimmed = 0;
      let gamesSimmed = 0;
      for (let guard = 0; guard < 200; guard++) {
        const outcome = simNextDay(league);
        if (!outcome) break;
        league = outcome.league;
        daysSimmed++;
        gamesSimmed += outcome.gamesSimmed;
        const day = outcome.day;
        const dayGames = league.games.filter(
          g => g.status === 'played' && (g.sportData as { dayOfSeason?: number } | undefined)?.dayOfSeason === day,
        );
        const userGame = dayGames.find(g => g.homeTeamId === uid || g.awayTeamId === uid);
        if (userGame) {
          result = { userGameId: userGame.id, dayGameIds: dayGames.map(g => g.id), day };
          break;
        }
      }
      if (!result) { set({ loading: false, error: 'No upcoming game to watch.' }); return null; }
      // Cards wait until the live viewer closes, so they can't spoil the game.
      league = celebrateSim(current, league, 'week', { live: true });
      await saveLeague(league);
      // Watch Live sims every day up to (and incl.) the user's game day.
      trackDaySimmed(get, current, 'watch_game', daysSimmed, gamesSimmed);
      // Deliberately no sim toast — it would spoil the score before the watch.
      set({ league, loading: false });
      return result;
    } catch (err) {
      console.error('[bs-hoops] watchNextUserGame failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  async watchNextPlayoffGame() {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return null; }
    const uid = current.userTeamId;
    if (!uid) { set({ error: 'Pick a team first.' }); return null; }
    set({ loading: true, error: null });
    await yieldToPaint();
    try {
      let league = current;
      let result: { userGameId: string; dayGameIds: string[]; day: number } | null = null;
      for (let guard = 0; guard < 60; guard++) {
        const before = new Set(league.games.filter(g => g.status === 'played').map(g => g.id));
        const outcome = simPlayoffDay(league);
        if (!outcome) break;
        league = outcome.league;
        // Games newly played this day (avoids depending on day-index math).
        const dayGames = league.games.filter(g => g.status === 'played' && !before.has(g.id));
        const userGame = dayGames.find(g => g.homeTeamId === uid || g.awayTeamId === uid);
        if (userGame) {
          result = { userGameId: userGame.id, dayGameIds: dayGames.map(g => g.id), day: outcome.day };
          break;
        }
      }
      if (!result) { set({ loading: false, error: "Your team has no upcoming playoff game (eliminated or out)." }); return null; }
      league = celebrateSim(current, league, 'week', { live: true });
      await saveLeague(league);
      // No sim toast — it would spoil the score before the watch.
      set({ league, loading: false });
      return result;
    } catch (err) {
      console.error('[bs-hoops] watchNextPlayoffGame failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  async startPlayoffs() {
    const current = get().league;
    if (!current) {
      set({ error: 'No league loaded.' });
      return false;
    }
    if (getBracket(current)) return true; // already started
    if (!isRegularSeasonComplete(current)) {
      set({ error: 'Finish the regular season before starting the playoffs.' });
      return false;
    }
    set({ loading: true, error: null });
    try {
      const league = initializePlayoffs(current);
      await saveLeague(league);
      set({ league, loading: false });
      return true;
    } catch (err) {
      console.error('[bs-hoops] startPlayoffs failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async simPlayoffDay() {
    const current = get().league;
    if (!current) {
      set({ error: 'No league loaded.' });
      return null;
    }
    set({ loading: true, error: null });
    try {
      await yieldToPaint();
      const outcome = simPlayoffDay(current);
      if (!outcome) {
        set({ loading: false, error: 'No playoff games left to sim.' });
        return null;
      }
      const league = celebrateSim(current, outcome.league, 'day');
      await saveLeague(league);
      set({ league, loading: false, simToast: { text: simSummary(outcome.league, outcome.gamesSimmed) } });
      return { gamesSimmed: outcome.gamesSimmed, champion: outcome.champion };
    } catch (err) {
      console.error('[bs-hoops] simPlayoffDay failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  async enterOffseason() {
    const current = get().league;
    if (!current) {
      set({ error: 'No league loaded.' });
      return false;
    }
    if (getDraft(current)) return true; // already in the offseason/draft
    if (!canAdvanceSeason(current)) {
      set({ error: 'Finish the playoffs before entering the offseason.' });
      return false;
    }
    set({ loading: true, error: null });
    try {
      // Sync the just-completed season to the global GM board before rollover
      // (current still holds the final bracket + records). Fire-and-forget.
      const payload = buildGmSyncPayload(current);
      if (payload) syncGmStats(payload);

      // Season-end telemetry is built from the pre-rollover snapshot (final
      // records + completed bracket; null if this season is already history).
      const completed = seasonCompletedProps(current);
      const league = enterOffseason(current);
      await saveLeague(league);
      // Immediate heads-up if ownership just fired the GM (userTeamId cleared).
      const justFired = !!current.userTeamId && !league.userTeamId;
      const fired = (league.sportData as { gmFired?: { teamName: string } }).gmFired;
      // enterOffseason is the only way out of a finished season (every playoff
      // sim path just completes the bracket; this rolls it into history), so
      // it's the single choke point for season_completed + gm_fired. Repeat
      // calls return early above (draft already set up); a concurrent double
      // click is dropped by the live-snapshot check.
      if (isLiveSnapshot(get, current)) {
        if (completed) trackEvent('season_completed', completed);
        if (justFired) {
          trackEvent('gm_fired', {
            season: current.currentSeason,
            // Fired at season end, so the season just played counts (same
            // number as the season_completed sent alongside it).
            seasons_completed: seasonsCompleted(current) + 1,
            team: current.teams.find(t => t.id === current.userTeamId)?.abbreviation ?? null,
          });
        }
      }
      // Contract-expiry prompt: the user's coaches whose deals are up.
      const expiringStaff = userExpiringCoaches(league, league.currentSeason + 1);
      const staffToast = expiringStaff.length
        ? { text: `📋 ${expiringStaff.map(c => `${c.firstName} ${c.lastName}`).join(' & ')}'s contract${expiringStaff.length > 1 ? 's are' : ' is'} up — extend or replace on the Staff page.` }
        : undefined;
      set({
        league,
        loading: false,
        simToast: justFired && fired ? { text: `📉 You've been fired by the ${fired.teamName}. Pick a new GM job from Home.` } : staffToast,
      });
      return true;
    } catch (err) {
      console.error('[bs-hoops] enterOffseason failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async draftPick(prospectId) {
    const current = get().league;
    if (!current) return false;
    const draft = getDraft(current);
    const slot = draft ? currentSlot(draft) : null;
    if (!slot) {
      set({ error: 'The draft is not in progress.' });
      return false;
    }
    if (slot.teamId !== current.userTeamId) {
      set({ error: 'It is not your pick.' });
      return false;
    }
    // EPIC-F: capture the prospect before the pick mutates state so we can
    // toast "Drafted X" instead of silently advancing the clock. The original
    // critique called out that drafting was "the single most satisfying
    // action in a draft has zero payoff."
    const prospect = (current.players as Record<string, BasketballPlayer>)[prospectId as string];
    const name = prospect ? `${prospect.firstName} ${prospect.lastName}` : 'your pick';
    const posStr = prospect?.sportData.position ? ` (${prospect.sportData.position})` : '';
    set({ loading: true, error: null });
    try {
      const league = makeDraftPick(current, prospectId as Parameters<typeof makeDraftPick>[1]);
      await saveLeague(league);
      set({
        league,
        loading: false,
        simToast: { text: `🎉 Drafted ${name}${posStr} · pick #${slot.overall}` },
      });
      return true;
    } catch (err) {
      console.error('[bs-hoops] draftPick failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async tradeDraftPicks(partnerId, sendOveralls, getOveralls, sendPlayerIds = [], getPlayerIds = []) {
    const current = get().league;
    const draft = current ? getDraft(current) : null;
    if (!current || !draft) return { accepted: false, reason: 'No draft in progress.' };
    const userTeamId = current.userTeamId;
    if (!userTeamId) return { accepted: false, reason: 'You are spectating.' };
    if (sendOveralls.length + getOveralls.length + sendPlayerIds.length + getPlayerIds.length === 0) {
      return { accepted: false, reason: 'Add assets to both sides.' };
    }

    // Value everything on the same PTS scale as the main trade center (picks by
    // their exact slot, players by trade value), so picks + players mix fairly.
    const srcPlayers = current.players as Record<string, BasketballPlayer>;
    const pickVal = (os: number[]) => os.reduce((s, o) => s + basketballPickTradeValue(o), 0);
    const playerVal = (ids: string[]) => ids.reduce((s, id) => s + (srcPlayers[id] ? basketballTradeValue(srcPlayers[id], { season: current.currentSeason }) : 0), 0);
    const sendVal = pickVal(sendOveralls) + playerVal(sendPlayerIds);
    const getVal = pickVal(getOveralls) + playerVal(getPlayerIds);
    // Teams trading down value accumulating picks, so each extra pick you send
    // widens their tolerance — a normal package-to-move-up goes through.
    const quantityBonus = Math.max(0, sendOveralls.length - getOveralls.length) * 250;
    if (sendVal + quantityBonus < getVal * 0.9) {
      return { accepted: false, reason: 'They want more value — add a pick or player.' };
    }

    set({ loading: true, error: null });
    try {
      // 1) Move players (mirrors executeTrade's roster re-slotting).
      const moveTo = new Map<string, TeamId>();
      for (const id of sendPlayerIds) moveTo.set(id, partnerId as TeamId);
      for (const id of getPlayerIds) moveTo.set(id, userTeamId);
      const arriving: Record<string, string[]> = {};
      for (const [pid, to] of moveTo) (arriving[to] ??= []).push(pid);
      const players = { ...current.players } as Record<string, BasketballPlayer>;
      const teams = current.teams.map(t => {
        const incoming = arriving[t.id as string] ?? [];
        const keep = (ids: string[]) => ids.filter(id => !moveTo.has(id));
        const playerIds = [...keep(t.playerIds as unknown as string[]), ...incoming];
        const rosterBuckets: Record<string, string[]> = {};
        for (const [name, ids] of Object.entries(t.rosterBuckets)) {
          rosterBuckets[name] = name === 'active' ? [...keep(ids as unknown as string[]), ...incoming] : keep(ids as unknown as string[]);
        }
        return { ...t, playerIds, rosterBuckets };
      }) as typeof current.teams;
      for (const team of teams) {
        (team.playerIds as unknown as string[]).forEach((pid, index) => {
          if (moveTo.has(pid)) {
            const prev = players[pid];
            players[pid] = { ...prev, rosterSlot: { teamId: team.id, bucket: 'active', index }, sportData: { ...prev.sportData, acquiredVia: 'trade', acquiredSeason: current.currentSeason } };
          }
        });
      }

      // 2) Reassign each traded pick's slot directly (handles the imported draft
      //    where a team can hold multiple firsts) + mirror into the registry so a
      //    normal draft's re-resolution agrees.
      const send = new Set(sendOveralls);
      const recv = new Set(getOveralls);
      const sd = current.sportData as { pickOwnership?: Record<string, TeamId> };
      const pickOwnership = { ...(sd.pickOwnership ?? {}) };
      const picks = draft.picks.map(p => {
        if (send.has(p.overall)) { pickOwnership[pickKey(draft.season, p.round, p.originalTeamId)] = partnerId as TeamId; return { ...p, teamId: partnerId as TeamId }; }
        if (recv.has(p.overall)) { pickOwnership[pickKey(draft.season, p.round, p.originalTeamId)] = userTeamId; return { ...p, teamId: userTeamId }; }
        return p;
      });

      // Record the swap for the post-draft report's Trade Activity panel.
      const partnerTeam = current.teams.find(t => t.id === partnerId);
      const partnerLabel = partnerTeam ? `${partnerTeam.city} ${partnerTeam.name}` : String(partnerId);
      const nameOf = (id: string) => {
        const p = srcPlayers[id];
        return p ? `${p.firstName} ${p.lastName} (${p.sportData.position})` : 'Player';
      };
      const tradeRecord = {
        partnerId: partnerId as TeamId,
        partnerLabel,
        sentPicks: [...sendOveralls].sort((a, b) => a - b),
        receivedPicks: [...getOveralls].sort((a, b) => a - b),
        sentPlayers: sendPlayerIds.map(nameOf),
        receivedPlayers: getPlayerIds.map(nameOf),
      };
      const trades = [...(draft.trades ?? []), tradeRecord];

      const swapped = { ...current, teams, players, sportData: { ...(current.sportData as object), draft: { ...draft, picks, trades }, pickOwnership } };
      // Players coming in get the dashboard's arrival note, like any other trade.
      const league = addPendingArrivals(swapped, getPlayerIds.map(playerId => ({ playerId, fromTeamId: partnerId, day: current.currentTick })));
      await saveLeague(league);
      set({ league, loading: false });
      // Graded on the values this swap was just judged by (picks by slot, players by trade value).
      useTradeReveal.getState().show(tradeGradeRevealFromValues(current, partnerId, getVal, sendVal));
      return { accepted: true, reason: 'Trade accepted! Assets swapped.' };
    } catch (err) {
      console.error('[bs-hoops] tradeDraftPicks failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return { accepted: false, reason: 'Trade failed to save.' };
    }
  },

  async simDraftPick() {
    const current = get().league;
    if (!current || !getDraft(current)) return false;
    set({ loading: true, error: null });
    try {
      const league = autoPickCurrent(current);
      await saveLeague(league);
      set({ league, loading: false });
      return true;
    } catch (err) {
      console.error('[bs-hoops] simDraftPick failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async simDraftToUser() {
    const current = get().league;
    if (!current || !getDraft(current)) return false;
    set({ loading: true, error: null });
    try {
      const league = autoPickUntilUser(current, current.userTeamId);
      await saveLeague(league);
      set({ league, loading: false });
      return true;
    } catch (err) {
      console.error('[bs-hoops] simDraftToUser failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async simDraftAll() {
    const current = get().league;
    if (!current || !getDraft(current)) return false;
    set({ loading: true, error: null });
    try {
      const league = autoPickUntilUser(current, null); // null → picks everyone
      await saveLeague(league);
      set({ league, loading: false });
      return true;
    } catch (err) {
      console.error('[bs-hoops] simDraftAll failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async scoutProspect(prospectId, level) {
    const current = get().league;
    if (!current || !getDraft(current)) return;
    try {
      const league = scoutProspectState(current, prospectId, level);
      if (league === current) return;
      await saveLeague(league);
      set({ league });
      trackFeature('scouting', { level });
    } catch (err) {
      console.error('[bs-hoops] scoutProspect failed:', err);
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  async scoutProspects(prospectIds, level) {
    const current = get().league;
    if (!current || !getDraft(current)) return;
    try {
      const league = scoutManyState(current, prospectIds, level);
      if (league === current) return;
      await saveLeague(league);
      set({ league });
    } catch (err) {
      console.error('[bs-hoops] scoutProspects failed:', err);
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  async toggleWatchlist(prospectId) {
    const current = get().league;
    if (!current || !getDraft(current)) return;
    try {
      const league = toggleWatchlistState(current, prospectId);
      await saveLeague(league);
      set({ league });
    } catch (err) {
      console.error('[bs-hoops] toggleWatchlist failed:', err);
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  async revealLottery() {
    const current = get().league;
    if (!current || !getDraft(current)) return;
    try {
      const league = revealLotteryState(current);
      await saveLeague(league);
      set({ league });
    } catch (err) {
      console.error('[bs-hoops] revealLottery failed:', err);
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  async startNextSeason() {
    const current = get().league;
    if (!current) {
      set({ error: 'No league loaded.' });
      return null;
    }
    const draft = getDraft(current);
    // A post-draft roster import opens straight at the re-sign window with NO
    // draft state (the rookies are already on their teams). It tips into the
    // CURRENT season with no year roll — exactly like finishing an inaugural
    // draft — so it must not demand a completed draft. Without this it threw the
    // misleading "Finish the draft before starting the season." with no draft to
    // finish. Delegate to the inaugural-finish path (preseason, no re-age).
    const postDraftImport = (current.sportData as { postDraftImport?: boolean } | undefined)?.postDraftImport;
    if (!draft && postDraftImport) {
      await get().finishInauguralDraft();
      return get().league?.currentSeason ?? null;
    }
    if (!draft || !draft.complete) {
      set({ error: 'Finish the draft before starting the season.' });
      return null;
    }
    // Hard 15-man roster gate (cuts are folded into the re-sign window). Inaugural
    // (imported) drafts roster-balance differently and are exempt.
    if (!draft.inaugural && current.userTeamId) {
      const userTeam = current.teams.find(t => t.id === current.userTeamId);
      const n = userTeam?.playerIds.length ?? 0;
      const maxRoster = getMaxRoster(current);
      if (n > maxRoster) {
        set({ error: `Trim your roster to ${maxRoster} before starting the season (currently ${n}). Cut players in the Re-sign window.` });
        return null;
      }
    }
    set({ loading: true, error: null });
    try {
      // Stamp the user's draft grade (the draft is complete here) keyed to the
      // season the rookies enter, so the GM board's Best Draft award can rank it.
      const grade = computeUserDraftGrade(current);
      let league = startNextSeason(current);
      // The market opens with EVERY free agent still on it: the new class, and
      // the players the user just let walk. AI teams used to run two signing
      // rounds right here, before the Free Agency page had ever been shown —
      // about 45 of the best 50 free agents (usually including the player the
      // user had just let walk) left a market nobody had seen, so free agency
      // looked bare on day 0.
      // Rivals still contest every player (BUG-13): each offer the user makes is
      // weighed against the best AI bid, a round of AI signings follows every
      // signing and every skipped day, and the AI finishes its shopping when the
      // season tips off (closePreseasonWindow) — the league is as strong on
      // opening night as it was with the early pass.
      if (grade) {
        const sd = league.sportData as { draftGradeBySeason?: Record<number, { score: number; grade: string }> };
        league = { ...league, sportData: { ...sd, draftGradeBySeason: { ...(sd?.draftGradeBySeason ?? {}), [grade.season]: { score: grade.score, grade: grade.grade } } } };
      }
      await saveLeague(league);
      set({ league, loading: false });
      return league.currentSeason;
    } catch (err) {
      console.error('[bs-hoops] startNextSeason failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  async simFreeAgency(rounds?: number) {
    const current = get().league;
    if (!current) return 0;
    set({ loading: true, error: null });
    try {
      const { league, signings } = runAiFreeAgency(current, rounds !== undefined ? { rounds } : undefined);
      await saveLeague(league);
      set({
        league,
        loading: false,
        simToast: { text: signings.length ? `🖊️ ${signings.length} free-agent signing${signings.length === 1 ? '' : 's'} across the league` : 'No free-agent moves this round' },
      });
      return signings.length;
    } catch (err) {
      console.error('[bs-hoops] simFreeAgency failed:', err);
      set({ loading: false });
      return 0;
    }
  },

  async advanceFreeAgency(days) {
    const current = get().league;
    if (!current) return 0;
    set({ loading: true, error: null });
    try {
      const sd = current.sportData as { faDay?: number };
      const newDay = Math.min(FA_DAYS, (sd.faDay ?? 0) + days);
      // Bump the day first so the price decay applies to this round's signings.
      const withDay = { ...current, sportData: { ...(current.sportData as object), faDay: newDay } };
      const { league, signings } = runAiFreeAgency(withDay, { rounds: Math.max(1, days) });
      await saveLeague(league);
      set({
        league,
        loading: false,
        simToast: { text: `Day ${newDay} of ${FA_DAYS} · ${signings.length} signing${signings.length === 1 ? '' : 's'} league-wide` },
      });
      return signings.length;
    } catch (err) {
      console.error('[bs-hoops] advanceFreeAgency failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return 0;
    }
  },

  async beginRegularSeason() {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return false; }
    set({ loading: true, error: null });
    try {
      // AI teams finish their offseason shopping, the FA window closes and the
      // season is marked underway (closePreseasonWindow). We deliberately do NOT
      // sim Day 1 — the user lands on an unplayed Day 1 to set their lineup.
      const closed = closePreseasonWindow(current);
      const league = closed.league as BasketballLeagueState;
      const signings = closed.signings;
      await saveLeague(league);
      set({
        league,
        loading: false,
        simToast: {
          text: signings.length
            ? `Season tipped off — ${signings.length} late free-agent signing${signings.length === 1 ? '' : 's'} around the league.`
            : 'Season tipped off — Day 1 is live.',
        },
      });
      return true;
    } catch (err) {
      console.error('[bs-hoops] beginRegularSeason failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async signFreeAgent(playerId, offer, releaseId) {
    const current = get().league;
    if (!current) {
      set({ error: 'No league loaded.' });
      return null;
    }
    if (!current.userTeamId) {
      set({ error: 'Pick a team first.' });
      return null;
    }
    set({ loading: true, error: null });
    try {
      const result = resolveUserOffer(
        current,
        playerId as Parameters<typeof resolveUserOffer>[1],
        offer,
        releaseId as Parameters<typeof resolveUserOffer>[3],
      );
      if (result.outcome !== 'rejected') {
        // A signing moves the market: advance a day + let rivals respond.
        const prevDay = (current.sportData as { faDay?: number }).faDay ?? 0;
        const moved = advanceMarketAfterSigning(result.league as BasketballLeagueState);
        await saveLeague(moved.league);

        // EPIC-F: the previous toast text mentioned the day + rival signings
        // but NOT the player you actually signed (or lost). Lead with the
        // outcome — that's the verb the user just performed.
        const player = (current.players as Record<string, BasketballPlayer>)[playerId as string];
        const name = player ? `${player.firstName} ${player.lastName}` : 'the free agent';
        const advanced = moved.day > prevDay;
        const dayTail = advanced ? ` · Day ${moved.day}/${FA_DAYS}` : '';
        const rivalsTail = moved.aiSignings > 0
          ? ` · ${moved.aiSignings} rival signing${moved.aiSignings === 1 ? '' : 's'}`
          : '';
        const text = result.outcome === 'signed'
          ? `✅ Signed ${name}${dayTail}${rivalsTail}`
          : `❌ ${name} signed elsewhere${dayTail}${rivalsTail}`;

        set({
          league: moved.league,
          loading: false,
          simToast: { text },
        });
        return { ...result, league: moved.league };
      }
      set({ loading: false });
      return result;
    } catch (err) {
      console.error('[bs-hoops] signFreeAgent failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  async negotiateFreeAgent(playerId, offer, releaseId) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return null; }
    if (!current.userTeamId) { set({ error: 'Pick a team first.' }); return null; }
    set({ loading: true, error: null });
    try {
      const neg = negotiateOffer(
        current,
        playerId as Parameters<typeof negotiateOffer>[1],
        offer,
        releaseId as Parameters<typeof negotiateOffer>[3],
      );
      if (neg.kind === 'resolved' && neg.result.outcome !== 'rejected') {
        const prevDay = (current.sportData as { faDay?: number }).faDay ?? 0;
        const moved = advanceMarketAfterSigning(neg.result.league as BasketballLeagueState);
        await saveLeague(moved.league);
        const advanced = moved.day > prevDay;
        set({
          league: moved.league,
          loading: false,
          ...(advanced
            ? { simToast: { text: `Day ${moved.day} of ${FA_DAYS}${moved.aiSignings > 0 ? ` · ${moved.aiSignings} rival signing${moved.aiSignings === 1 ? '' : 's'}` : ''}` } }
            : {}),
        });
        return { ...neg, result: { ...neg.result, league: moved.league } };
      }
      set({ loading: false });
      return neg;
    } catch (err) {
      console.error('[bs-hoops] negotiateFreeAgent failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  async executeTrade(sides) {
    const current = get().league;
    if (!current) {
      set({ error: 'No league loaded.' });
      return false;
    }
    set({ loading: true, error: null });
    try {
      const league = executeTrade(current, sides);
      await saveLeague(league);
      set({ league, loading: false });
      return true;
    } catch (err) {
      console.error('[bs-hoops] executeTrade failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async proposeTrade(sides) {
    const current = get().league;
    if (!current) {
      set({ error: 'No league loaded.' });
      return null;
    }
    set({ loading: true, error: null });
    try {
      const result = proposeTradeLib(current, sides);
      await saveLeague(result.league);
      set({ league: result.league, loading: false });
      if (result.reveal) useTradeReveal.getState().show(result.reveal);
      return result;
    } catch (err) {
      console.error('[bs-hoops] proposeTrade failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  async respondToProposal(id, action) {
    const current = get().league;
    if (!current) return null;
    const result = action === 'accept' ? acceptTradeProposal(current, id) : declineTradeProposal(current, id);
    set({ league: result.league });
    if (result.reveal) useTradeReveal.getState().show(result.reveal);
    await saveApplied(get, set, 'respondToProposal', result.league);
    return result;
  },

  async counterProposal(id, deal) {
    const current = get().league;
    if (!current) return null;
    const result = counterTradeProposal(current, id, deal);
    set({ league: result.league });
    if (result.reveal) useTradeReveal.getState().show(result.reveal);
    await saveApplied(get, set, 'counterProposal', result.league);
    return result;
  },

  async setTradeBlock(playerIds) {
    const current = get().league;
    if (!current) return;
    const league = setTradeBlockLib(current, playerIds);
    set({ league });
    await saveApplied(get, set, 'setTradeBlock', league);
  },

  async clearPendingArrivals() {
    const current = get().league;
    if (!current) return;
    const league = clearPendingArrivalsLib(current);
    if (league === current) return;
    set({ league });
    await saveApplied(get, set, 'clearPendingArrivals', league);
  },

  async saveLineup(teamId, lineup) {
    const current = get().league;
    if (!current) {
      set({ error: 'No league loaded.' });
      return false;
    }
    // A sim or trade is mid-flight and will write back the league it started from.
    if (get().loading) return false;
    // The roster page saves on every move, so the store changes first and the
    // write follows: moves made in a row build on each other, and an action
    // started during the write reads the new lineup instead of undoing it.
    const league = setTeamLineup(current, teamId as TeamId, lineup);
    set({ league, error: null });
    return saveApplied(get, set, 'saveLineup', league);
  },

  async hireCoach(teamId, coach) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return false; }
    set({ loading: true, error: null });
    try {
      const rng = createRng(`${current.id}-hire-${teamId}-${coach.id}-${current.currentSeason}`);
      const league = installCoach(current, teamId, coach, rng);
      await saveLeague(league);
      set({ league, loading: false });
      return true;
    } catch (err) {
      console.error('[bs-hoops] hireCoach failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async fireCoach(teamId, role) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return false; }
    set({ loading: true, error: null });
    try {
      const { league } = fireCoachLib(current, teamId, role);
      await saveLeague(league);
      set({ league, loading: false });
      return true;
    } catch (err) {
      console.error('[bs-hoops] fireCoach failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async extendCoach(teamId, role, years) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return null; }
    set({ loading: true, error: null });
    try {
      const { league, result } = extendCoachLib(current, teamId, role, years);
      if (league !== current) await saveLeague(league);
      set({ league, loading: false });
      return result;
    } catch (err) {
      console.error('[bs-hoops] extendCoach failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  async saveGamePlan(teamId, plan) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return false; }
    set({ loading: true, error: null });
    try {
      const teams = current.teams.map(t =>
        t.id === teamId
          ? ({ ...t, sportData: { ...(t as BasketballTeam).sportData, gamePlan: plan } } as typeof t)
          : t,
      );
      const league = { ...current, teams };
      await saveLeague(league);
      set({ league, loading: false });
      return true;
    } catch (err) {
      console.error('[bs-hoops] saveGamePlan failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async releasePlayer(playerId, stretch = false) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return false; }
    set({ loading: true, error: null });
    try {
      const league = applyRelease(current, playerId, stretch) as typeof current;
      await saveLeague(league);
      set({ league, loading: false });
      return true;
    } catch (err) {
      console.error('[bs-hoops] releasePlayer failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async walkPlayer(playerId) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return false; }
    set({ loading: true, error: null });
    try {
      const league = applyWalk(current, playerId) as typeof current;
      await saveLeague(league);
      set({ league, loading: false });
      return true;
    } catch (err) {
      console.error('[bs-hoops] walkPlayer failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async playThroughInjury(playerId) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return false; }
    try {
      const league = playThroughInjuryState(current, playerId, current.currentTick) as typeof current;
      await saveLeague(league);
      set({ league });
      return true;
    } catch (err) {
      console.error('[bs-hoops] playThroughInjury failed:', err);
      set({ error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  },

  async extendPlayer(playerId, offer) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return null; }
    const player = current.players[playerId as Parameters<typeof releasePlayerState>[1]] as BasketballPlayer | undefined;
    if (!player) { set({ error: 'Player not found.' }); return null; }

    const market = extensionMarket(player, current.currentSeason);
    if (!extensionAccepted(market, offer)) {
      const ask = `$${(market.marketSalary / 1e6).toFixed(1)}M/yr over ${market.desiredYears}y`;
      return { accepted: false, message: `${player.firstName} ${player.lastName} turned it down — he's looking for closer to ${ask}.` };
    }

    set({ loading: true, error: null });
    try {
      const contract = buildExtension(player, offer, market);
      const players = { ...current.players, [playerId]: { ...player, contract } };
      const league = { ...current, players };
      await saveLeague(league);
      const message = `${player.firstName} ${player.lastName} signed a ${offer.years}-year, $${(offer.salaryPerYear / 1e6).toFixed(1)}M/yr extension.`;
      set({ league, loading: false, simToast: { text: `✅ ${message}` } });
      return { accepted: true, message };
    } catch (err) {
      console.error('[bs-hoops] extendPlayer failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  async negotiateExtension(playerId, offer) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return null; }
    const out = negotiateExtension(current, playerId, offer);
    if (!out) { set({ error: 'Player not found.' }); return null; }
    if (out.league === current) return out.response; // invalid offer — nothing changed
    try {
      await saveLeague(out.league);
      set({ league: out.league, ...(out.response.kind === 'accepted' ? { simToast: { text: `✅ ${out.response.message}` } } : {}) });
      return out.response;
    } catch (err) {
      console.error('[bs-hoops] negotiateExtension failed:', err);
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  async acceptExtensionAsk(playerId) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return null; }
    const out = acceptExtensionAsk(current, playerId);
    if (!out) { set({ error: 'Player not found.' }); return null; }
    if (out.league === current) return out.response;
    try {
      await saveLeague(out.league);
      set({ league: out.league, simToast: { text: `✅ ${out.response.message}` } });
      return out.response;
    } catch (err) {
      console.error('[bs-hoops] acceptExtensionAsk failed:', err);
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  // R2-1: batch-extend N players in one in-memory pass + a single save. The
  // re-sign page's old "Re-sign All" loop awaited extendPlayer per player —
  // each call rebuilt + persisted the full league state, visibly stalling
  // through a class of 8+ expiring contracts. Now one immutable update +
  // one Dexie write.
  async extendPlayersBulk(signings) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return { accepted: 0, declined: 0 }; }
    set({ loading: true, error: null });
    try {
      let league = current;
      let accepted = 0;
      let declined = 0;
      for (const { playerId, offer } of signings) {
        // An offer at (or above) his negotiated ask goes through the same
        // "Offer what he wants" path as the modal — so a player who ended talks
        // or is mid-negotiation is priced consistently. Other offers keep the
        // legacy market-acceptance check.
        const talk = getTalk(league, playerId);
        const player = league.players[playerId as Parameters<typeof releasePlayerState>[1]] as BasketballPlayer | undefined;
        if (!player) { declined++; continue; }
        const ask = currentAsk(talk ?? openTalk(league, player));
        if (offer.salaryPerYear >= ask.salaryPerYear && offer.years === ask.years) {
          const out = acceptExtensionAsk(league, playerId);
          if (out && out.response.kind === 'accepted') { league = out.league; accepted++; } else declined++;
          continue;
        }
        const market = extensionMarket(player, current.currentSeason);
        if (!extensionAccepted(market, offer)) { declined++; continue; }
        const contract = buildExtension(player, offer, market);
        league = { ...league, players: { ...league.players, [playerId]: { ...player, contract } } };
        accepted++;
      }
      await saveLeague(league);
      set({
        league,
        loading: false,
        simToast: { text: `✅ Re-signed ${accepted} player${accepted === 1 ? '' : 's'}${declined ? ` · ${declined} declined` : ''}.` },
      });
      return { accepted, declined };
    } catch (err) {
      console.error('[bs-hoops] extendPlayersBulk failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return { accepted: 0, declined: signings.length };
    }
  },

  // R2-1: pair to extendPlayersBulk for the "Let All Walk" action.
  async releasePlayersBulk(playerIds) {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return 0; }
    set({ loading: true, error: null });
    try {
      let league = current;
      let count = 0;
      for (const playerId of playerIds) {
        league = applyWalk(league, playerId) as typeof current;
        count++;
      }
      await saveLeague(league);
      set({
        league,
        loading: false,
        simToast: { text: `👋 ${count} player${count === 1 ? '' : 's'} walked to free agency.` },
      });
      return count;
    } catch (err) {
      console.error('[bs-hoops] releasePlayersBulk failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return 0;
    }
  },

  async simPlayoffRound() {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return null; }
    const startRound = currentPlayoffRound(getBracket(current));
    set({ loading: true, error: null, simProgress: { done: 0, total: 0 } });
    try {
      await yieldToPaint();
      const outcome = await stepPlayoffDays(
        current,
        l => currentPlayoffRound(getBracket(l)) > startRound, // advanced to the next round
        (league, days) => set({ league, simProgress: { done: days, total: 0 } }),
      );
      if (!outcome) { set({ loading: false, simProgress: null, error: 'No playoff games left to sim.' }); return null; }
      // Series wins and a title are never rationed, whatever the scope.
      const league = celebrateSim(current, outcome.league, 'week');
      await saveLeague(league);
      set({ league, loading: false, simProgress: null, simToast: { text: simSummary(outcome.league, outcome.gamesSimmed) } });
      return { gamesSimmed: outcome.gamesSimmed, champion: outcome.champion };
    } catch (err) {
      console.error('[bs-hoops] simPlayoffRound failed:', err);
      set({ loading: false, simProgress: null, error: longSimError(err, get().league !== current) });
      return null;
    }
  },

  async simAllPlayoffs() {
    const current = get().league;
    if (!current) { set({ error: 'No league loaded.' }); return null; }
    set({ loading: true, error: null, simProgress: { done: 0, total: 0 } });
    try {
      await yieldToPaint();
      const outcome = await stepPlayoffDays(
        current,
        () => false,
        (league, days) => set({ league, simProgress: { done: days, total: 0 } }),
      );
      if (!outcome) { set({ loading: false, simProgress: null, error: 'No playoff games left to sim.' }); return null; }
      // Series wins and a title are never rationed, whatever the scope.
      const league = celebrateSim(current, outcome.league, 'week');
      await saveLeague(league);
      set({ league, loading: false, simProgress: null, simToast: { text: simSummary(outcome.league, outcome.gamesSimmed) } });
      return { gamesSimmed: outcome.gamesSimmed, champion: outcome.champion };
    } catch (err) {
      console.error('[bs-hoops] simAllPlayoffs failed:', err);
      set({ loading: false, simProgress: null, error: longSimError(err, get().league !== current) });
      return null;
    }
  },

  async simRange(target) {
    const current = get().league;
    if (!current) {
      set({ error: 'No league loaded.' });
      return null;
    }
    const targetDay =
      target === 'week' ? current.currentTick + 7 :
      target === 'deadline' ? getTradeDeadlineDay(current) :
      target === 'allstar' ? getAllStarDay(current) :
      null;
    const total = scheduledDaysThrough(current, targetDay);
    set({ loading: true, error: null, simProgress: { done: 0, total } });
    try {
      await yieldToPaint();
      // Sim day by day (football parity): publish the league every ~150ms so
      // the ticker, standings and the "Day 12/40" readout move while it runs,
      // instead of freezing the page for the whole range and jumping at the
      // end. Checkpoint the save every two weeks so a closed tab mid-sim keeps
      // most of the progress.
      let league = tipOffIfPreseason(current);
      let daysSimmed = 0;
      let gamesSimmed = 0;
      let lastPublish = Date.now();
      let lastSaveDay = 0;
      // Hard cap well above a 170-day season — a runaway-loop backstop.
      for (let guard = 0; guard < 400; guard++) {
        const step = simRangeStep(league, targetDay);
        if (!step) break;
        league = step.league;
        daysSimmed += 1;
        gamesSimmed += step.gamesSimmed;
        if (daysSimmed - lastSaveDay >= 14) {
          await saveLeague(league);
          lastSaveDay = daysSimmed;
        }
        if (Date.now() - lastPublish >= 150) {
          set({ league, simProgress: { done: daysSimmed, total: Math.max(total, daysSimmed) } });
          await nextFrame();
          lastPublish = Date.now();
        }
      }
      if (gamesSimmed === 0) {
        set({ loading: false, simProgress: null, error: 'No games left to sim in that range.' });
        return null;
      }
      // After the whole batch: up to three cards for a week, one for anything longer.
      league = celebrateSim(current, league, target === 'week' ? 'week' : 'long');
      await saveLeague(league);
      trackRangeSimmed(current, target, daysSimmed, gamesSimmed);
      set({ league, loading: false, simProgress: null, simToast: { text: simSummary(league, gamesSimmed) + newProposalNote(current, league) + allStarNote(current, league) } });
      return { daysSimmed, gamesSimmed };
    } catch (err) {
      console.error('[bs-hoops] simRange failed:', err);
      set({ loading: false, simProgress: null, error: longSimError(err, get().league !== current) });
      return null;
    }
  },

  async simNextUserGame() {
    const current = get().league;
    if (!current) {
      set({ error: 'No league loaded.' });
      return null;
    }
    if (!current.userTeamId) {
      set({ error: 'Pick a team first.' });
      return null;
    }
    set({ loading: true, error: null });
    try {
      await yieldToPaint();
      const outcome = simNextGameForTeam(tipOffIfPreseason(current), current.userTeamId);
      if (!outcome) {
        set({ loading: false, error: 'No more scheduled games for this team.' });
        return null;
      }
      const league = celebrateSim(current, outcome.league, 'day');
      await saveLeague(league);
      // Plays only the user's next game (other teams' games that day stay
      // scheduled), so it counts as one game day.
      trackDaySimmed(get, current, 'next_game', 1, 1);
      set({ league, loading: false, simToast: { text: simSummary(outcome.league, 1) } });
      return outcome.gameId;
    } catch (err) {
      console.error('[bs-hoops] simNextUserGame failed:', err);
      set({ loading: false, error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },
}));

// Keep the engine's salary-cap override (§1.5) in sync with the active league's
// commissioner setting on every store update. Cheap + idempotent — reads
// sportData.commissionerSettings.salaryCap and pushes it into capRules, or clears
// it for a league that hasn't set one.
useLeagueStore.subscribe((state) => syncCapOverride(state.league));
