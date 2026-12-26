/**
 * Free agency (Phase 2D-5).
 *
 * Pure functions over league state. The free-agent pool is `league.freeAgentIds`
 * (draft-overflow waivers + any unsigned). A signing is the user (or a competing
 * AI team) winning a player with a contract built from years × salary.
 *
 * "Multi-team bidding (simplified)": when the user makes an offer we compute the
 * single best competing AI offer (a team with cap room + positional need willing
 * to pay market). The player takes the larger total — ties go to the user. The
 * displayed "projected acceptance" is a heuristic estimate to guide the offer.
 *
 * Contracts only exist on drafted rookies + FA signings in v1, so cap room is
 * effectively the full cap for most teams — we still compute + show it.
 */

import {
  basketballMarketSalary,
  basketballMarketContractYears,
  basketballSalaryCap,
  basketballTeamPayroll,
  basketballTeamCapStatus,
  basketballMaxSalary,
  minimumSalary,
  LEAGUE_MINIMUM_SALARY,
  type BasketballPlayer,
} from '@bs/sport-basketball';
import type { BaseContract, BaseLeagueState, PlayerId, TeamId } from '@bs/core/adapter';
import type { BasketballRatings, BasketballStats } from '@bs/sport-basketball';
import { appendTransaction } from '../transactions';
import { upcomingSeason } from '../draft/draft';
import { channelForSalary, consumeChannel, signingChannels } from './exceptions';
import { lastSeasonLog } from '../stats/statLine';
import { teamDeadCap } from '../roster/deadCap';
import { getMaxRoster, getAiRosterTarget } from '../rules/leagueRules';

type LeagueState = BaseLeagueState<BasketballRatings, BasketballStats>;

function teamLabel(league: LeagueState, teamId: TeamId): string {
  const t = league.teams.find(x => x.id === teamId);
  return t ? `${t.city} ${t.name}` : teamId;
}
function playerLabel(league: LeagueState, playerId: PlayerId): string {
  const p = league.players[playerId] as BasketballPlayer | undefined;
  return p ? `${p.firstName} ${p.lastName}` : playerId;
}

/** DEFAULT max roster. A league can change it (League Rules) — every gate reads
 *  `getMaxRoster(league)`; this constant is only the stock value. */
export const MAX_ROSTER = 15;
export { getMaxRoster };
/** AI teams keep signing the best-available depth until they reach this many
 *  men, even without a strict positional need — so the free-agent pool actually
 *  drains each offseason and the user can't scoop a full bench of unsigned
 *  65–74 OVR players (the core reason the league played too easy). */
export const TARGET_ROSTER = 14;
/** Players won't take less than this fraction of their market total. */
const LOWBALL_FLOOR = 0.7;

interface LeagueSportData {
  freeAgentLastTeam?: Record<string, TeamId>;
  /** Current day of the free-agency window (0..FA_DAYS). Drives price decay. */
  faDay?: number;
  /** Set once the user tips off the regular season from the FA window. Until
   *  then the preseason steers to free agency even though a schedule exists;
   *  after it, Day 1 is live and unplayed (we do NOT auto-sim game 1). */
  seasonStarted?: boolean;
  [key: string]: unknown;
}

/** Length of the free-agency window, in days. */
export const FA_DAYS = 30;

/** Current FA day (0 = market just opened). */
export function getFaDay(league: LeagueState): number {
  const d = (league.sportData as LeagueSportData | undefined)?.faDay ?? 0;
  return Math.max(0, Math.min(FA_DAYS, d));
}

/** True once the user has tipped off the regular season from the FA window.
 *  Distinguishes "still in the preseason FA window" (free agents linger in the
 *  pool all season) from "season is live, Day 1 unplayed". */
export function isSeasonUnderway(league: LeagueState): boolean {
  return (league.sportData as LeagueSportData | undefined)?.seasonStarted === true;
}

/** Market price multiplier as the window ages: 1.0 on day 0 → 0.5 by day 30.
 *  Unsigned players grow cheaper, so late shopping lands bargains. The floor was
 *  0.6, which left expensive stars (an 83-OVR asking ~$30M → $18M at day 30)
 *  above what any full-roster team can pay with its MLE-sized budget, so they sat
 *  unsigned all window. Dropping to 0.5 lets the bargain bin actually clear. */
export function faPriceDecay(day: number): number {
  const d = Math.max(0, Math.min(FA_DAYS, day));
  return Math.max(0.5, 1 - d * (0.5 / FA_DAYS));
}

/** Phase label/color for the current FA day (UI). */
export function faPhase(day: number): { label: string; color: string } {
  if (day <= 7) return { label: 'Full Market', color: '#10b981' };
  if (day <= 15) return { label: 'Cooling', color: '#3b82f6' };
  if (day <= 23) return { label: 'Dropping', color: '#f59e0b' };
  return { label: 'Bargain Bin', color: '#dc2626' };
}

export interface FreeAgentInfo {
  player: BasketballPlayer;
  /** Asking salary, $/year (deterministic per player+season). */
  marketSalary: number;
  /** His max starting salary, $/year (25/30/35% of cap by service). No demand —
   *  ask, acceptance bar or counter — may exceed it. */
  maxSalary?: number;
  desiredYears: number;
  lastTeamId: TeamId | null;
  birdRights: 'full' | 'early' | 'none';
}

export interface Offer {
  years: number;
  salaryPerYear: number;
}

export interface OfferResult {
  outcome: 'signed' | 'signed_elsewhere' | 'rejected';
  league: LeagueState;
  signedTeamId: TeamId | null;
  competingTeamId: TeamId | null;
  competingOfferTotal: number;
  message: string;
}

// ===========================================================================
// Pool + cap
// ===========================================================================

function lastTeamMap(league: LeagueState): Record<string, TeamId> {
  return (league.sportData as LeagueSportData | undefined)?.freeAgentLastTeam ?? {};
}

/**
 * FA-ASK adjustment, applied ON TOP of basketballMarketSalary for the asking
 * price only — never to the trade-value benchmark (the trade engine calls
 * basketballMarketSalary directly, so it's untouched). Two pieces:
 *
 *  1. Production: basketballMarketSalary prices on OVR alone, so a low-usage
 *     role player (a 6.7-ppg center) asked the same as a 20-point scorer at the
 *     same OVR — which looked absurd on the board. Discount the ask by recent
 *     box production (PPG-led, with credit for boards + playmaking), neutral for
 *     real starters and down to ~0.65 for spot players. Small samples (< 15 GP:
 *     rookies, vets who sat) stay neutral — we can't judge them.
 *  2. Center premium: basketballMarketSalary gives centers a +8% positional
 *     premium (C = 1.08). That made bigs the priciest position on the board even
 *     when their box scores were modest, so the ask drops it back to neutral.
 */
const C_ASK_NEUTRALIZER = 1 / 1.08; // undo marketSalary's C=1.08 premium for the ask
function faAskFactor(player: BasketballPlayer): number {
  let factor = player.sportData.position === 'C' ? C_ASK_NEUTRALIZER : 1;
  const s = lastSeasonLog(player);
  if (s && s.gamesPlayed >= 15) {
    const box = s.ppg + 0.4 * s.rpg + 0.5 * s.apg; // mirrors trade-value's box weighting
    let prod: number;
    if (box >= 24) prod = 1.0;                              // bona fide starter
    else if (box >= 16) prod = 0.85 + ((box - 16) / 8) * 0.15; // role-starter
    else if (box >= 10) prod = 0.70 + ((box - 10) / 6) * 0.15; // rotation
    else prod = Math.max(0.65, 0.70 - (10 - box) * 0.01);  // spot minutes
    factor *= prod;
  }
  return factor;
}

export function freeAgentInfo(league: LeagueState, playerId: PlayerId): FreeAgentInfo | null {
  const player = league.players[playerId] as BasketballPlayer | undefined;
  if (!player) return null;
  const decay = faPriceDecay(getFaDay(league));
  // The FA ask is clamped to the player's service-time band: never below his
  // league minimum ($1.35M rookie → $3.87M 10-yr vet, even after price decay) and
  // never above his max salary (25/30/35% of cap). Both are FA-path-only so the
  // shared trade-value benchmark stays OVR-driven.
  const yos = player.sportData.yearsInLeague;
  const maxSalary = basketballMaxSalary(yos, league.currentSeason);
  const minSalary = minimumSalary(yos);
  const computed = Math.round(basketballMarketSalary(player, {
    season: league.currentSeason,
    noiseSeed: `fa-${player.id}-${league.currentSeason}`,
  }) * decay * faAskFactor(player));
  return {
    player,
    marketSalary: Math.min(maxSalary, Math.max(minSalary, computed)),
    maxSalary,
    desiredYears: basketballMarketContractYears(player),
    lastTeamId: lastTeamMap(league)[playerId] ?? null,
    birdRights: (player.sportData as { birdRights: 'full' | 'early' | 'none' }).birdRights,
  };
}

/** The free-agent pool, richest-talent first. */
export function freeAgentPool(league: LeagueState): FreeAgentInfo[] {
  return league.freeAgentIds
    .map(id => freeAgentInfo(league, id))
    .filter((f): f is FreeAgentInfo => !!f)
    .sort((a, b) => b.player.ratings.overall - a.player.ratings.overall);
}

export function rosterCount(league: LeagueState, teamId: TeamId): number {
  return league.teams.find(t => t.id === teamId)?.playerIds.length ?? 0;
}

export function capRoom(league: LeagueState, teamId: TeamId): number {
  const team = league.teams.find(t => t.id === teamId);
  if (!team) return 0;
  // Price the UPCOMING season (BUG-29) — the same year the Re-sign window uses —
  // so the cap-space figure doesn't lurch between Re-sign and Free Agency when
  // FA is opened during the offseason before the year has rolled.
  const season = upcomingSeason(league);
  const players = team.playerIds
    .map(id => league.players[id] as BasketballPlayer | undefined)
    .filter((p): p is BasketballPlayer => !!p);
  const payroll = basketballTeamPayroll(players, season, teamDeadCap(team as Parameters<typeof teamDeadCap>[0], season));
  return basketballSalaryCap(season) - payroll;
}

/**
 * The most a team can realistically commit to a SINGLE free agent this offseason
 * — the key to a live market. Cap room alone makes almost no one a bidder
 * (most rosters are over the cap), which is why competition used to read "none."
 * Over-cap teams get a Mid-Level-style exception instead, scaled down past the
 * tax/apron and gone above the second apron (where only minimums remain). Every
 * team can always offer at least the league minimum to fill out a roster.
 */
export function signingBudget(league: LeagueState, teamId: TeamId): number {
  const team = league.teams.find(t => t.id === teamId);
  if (!team) return 0;
  // Upcoming season (BUG-29) — consistent with capRoom + the Re-sign window.
  const season = upcomingSeason(league);
  const players = team.playerIds
    .map(id => league.players[id] as BasketballPlayer | undefined)
    .filter((p): p is BasketballPlayer => !!p);
  const status = basketballTeamCapStatus(players, season, teamDeadCap(team as Parameters<typeof teamDeadCap>[0], season));
  // Floor: the minimum exception is always available and covers ANY player's
  // service-scaled minimum, up to the 10-yr-vet minimum ($3.87M). Flooring at that
  // (not the rookie minimum) is what lets an over-cap team still read as able to
  // sign a veteran to his own minimum — otherwise every vet looks unaffordable.
  const MIN_FLOOR = minimumSalary(10);
  // Under the cap → that room, but always at least a minimum deal.
  if (status.capRoom > 0) return Math.max(MIN_FLOOR, status.capRoom);

  // Over the cap: largest available exception, scaled by how deep into the tax
  // a team is, and hard-stopped at the second apron.
  const cap = status.cap;
  let exception: number;
  if (status.isOverSecondApron) exception = 0; // only minimum deals remain
  else if (status.isOverTax || status.isOverFirstApron) exception = cap * 0.0368; // taxpayer MLE (~$6.06M)
  else exception = cap * 0.094; // full non-tax MLE (~$15.04M)
  // Don't let an exception signing punch through the second apron — but a minimum
  // deal is always allowed, so never floor below the vet-minimum ceiling.
  const apronHeadroom = Math.max(0, status.secondApron - status.payroll);
  return Math.max(MIN_FLOOR, Math.min(exception, apronHeadroom));
}

// ===========================================================================
// Offer math
// ===========================================================================

/** Projected chance the user's offer wins the player (heuristic, for the UI). */
/** A team's pull on free agents, 0..1, from its winning %. Contenders are a
 *  draw (players take a touch less); cellar teams must pay a premium. */
export function teamAppeal(league: LeagueState, teamId: TeamId): number {
  const t = league.teams.find(x => x.id === teamId);
  if (!t) return 0.5;
  const gp = t.record.wins + t.record.losses;
  return gp > 0 ? clamp(t.record.wins / gp, 0, 1) : 0.5;
}

/**
 * The minimum CONTRACT TOTAL a free agent will accept from a team — the real
 * gate (BUG-18). It's a fraction of his market ask, shaped by his tier (stars
 * demand market+, depth pieces flex down) and the team's appeal (contenders get
 * a discount, also-rans pay up), and never below a competing offer. A player
 * with Bird rights gives his own team a small loyalty discount.
 */
export function acceptanceThreshold(
  info: FreeAgentInfo,
  appeal: number,
  competingTotal: number,
  isOwnBirdTeam = false,
): number {
  const marketTotal = info.marketSalary * info.desiredYears;
  const ovr = info.player.ratings.overall;
  let frac = ovr >= 80 ? 1.02 : ovr >= 74 ? 0.96 : ovr >= 68 ? 0.9 : 0.82;
  frac += (0.5 - appeal) * 0.18; // appeal 1.0 → −0.09, appeal 0 → +0.09
  if (isOwnBirdTeam && info.birdRights !== 'none') frac -= 0.04;
  frac = clamp(frac, 0.72, 1.2);
  const bar = Math.max(competingTotal, Math.round(marketTotal * frac));
  // A max-salary player can't hold out for more than the max: the star / weak-team
  // premium would otherwise push the bar past what the max-salary rule lets anyone
  // offer, so the agent countered at a number that was then rejected as illegal.
  // Floored to the $100K offer grid so a max typed into the offer box clears it.
  if (info.maxSalary == null) return bar;
  const maxOnGrid = Math.floor(info.maxSalary / 100_000) * 100_000;
  return Math.min(bar, maxOnGrid * info.desiredYears);
}

/** Projected chance the offer is accepted (for the UI), honest to the gate:
 *  ~0 well below the acceptance threshold, exactly 1 at/above it. */
export function acceptanceProbability(
  info: FreeAgentInfo,
  offer: Offer,
  competingTotal: number,
  appeal = 0.5,
): number {
  const userTotal = offer.salaryPerYear * offer.years;
  const threshold = acceptanceThreshold(info, appeal, competingTotal);
  // The acceptance gate (`resolveUserOffer`) is deterministic: `userTotal >=
  // threshold` accepts, anything below rejects. The probability bar exists to
  // guide the user toward that gate, so it should read 100% the moment the
  // offer crosses it — not 99% forever (BUG-22). Below the gate, it decays
  // linearly to 0 at 80% of threshold.
  if (userTotal >= threshold) return 1;
  return clamp((userTotal / threshold - 0.8) / 0.25, 0.02, 0.99);
}

/** One AI team that would bid on a free agent, with the interest score
 *  `bestCompetingOffer` ranks by (need·100 + OVR, +250 for the Bird team). */
export interface AiSuitor {
  teamId: TeamId;
  score: number;
  /** Position need at the team: 2 = glaring, 1 = moderate, 0 = none. */
  need: number;
  /** How the team would fit him in. */
  via: 'open_spot' | 'waive_upgrade' | 'bird_rights';
}

/** Every AI team that would bid on the player: it can afford him (cap room or an
 *  exception) and either has an open spot at a need or would waive its weakest
 *  player to add a clear upgrade — plus his Bird-rights team, which can exceed the
 *  cap to keep him. League team order. Mirrors `runAiFreeAgency`, and is the
 *  single source for both `bestCompetingOffer` and the FA intel report. */
export function aiSuitors(league: LeagueState, info: FreeAgentInfo): AiSuitor[] {
  const pos = info.player.sportData.position;
  const ovr = info.player.ratings.overall;
  const out: AiSuitor[] = [];
  for (const team of league.teams) {
    if (team.id === league.userTeamId) continue;
    const roster = team.playerIds
      .map(id => league.players[id] as BasketballPlayer | undefined)
      .filter((p): p is BasketballPlayer => !!p);
    const atPos = roster.filter(p => p.sportData.position === pos).length;
    const need = atPos <= 1 ? 2 : atPos === 2 ? 1 : 0;

    let affordable: boolean;
    let via: AiSuitor['via'];
    if (team.playerIds.length < getMaxRoster(league)) {
      // Open spot: afford straight from the budget; bid on a need, clear talent,
      // or — below a full roster — the best available depth (mirrors runAiFreeAgency).
      const needsDepth = team.playerIds.length < getAiRosterTarget(league);
      if (need === 0 && ovr < 75 && !(needsDepth && atPos < 3)) continue;
      affordable = signingBudget(league, team.id) >= info.marketSalary;
      via = 'open_spot';
    } else {
      // Full roster: a contender waives its weakest player for a clear upgrade.
      const worst = roster.length ? Math.min(...roster.map(p => p.ratings.overall)) : 99;
      if (ovr < worst + 4) continue; // not enough of an upgrade to bother
      const worstSalary = [...roster].sort((a, b) => a.ratings.overall - b.ratings.overall)[0]?.contract?.years[0]?.baseSalary ?? 0;
      affordable = signingBudget(league, team.id) + worstSalary >= info.marketSalary;
      via = 'waive_upgrade';
    }
    if (!affordable) continue;

    let score = need * 100 + ovr;
    // Bird rights: a player's former team can exceed the cap to keep him, and
    // fights to do so. Give that team a strong re-sign edge regardless of budget.
    if (info.birdRights !== 'none' && team.id === info.lastTeamId) { score += 250; via = 'bird_rights'; }
    out.push({ teamId: team.id, score, need, via });
  }

  // Even a capped-out former team with Bird rights stays in the hunt — model it
  // as a competitor at market (score 250 + OVR beats any non-Bird suitor's
  // max of 200 + OVR, so it is always the best offer when present).
  if (info.birdRights !== 'none' && info.lastTeamId && info.lastTeamId !== league.userTeamId
      && !out.some(s => s.teamId === info.lastTeamId)) {
    const holder = league.teams.find(t => t.id === info.lastTeamId);
    if (holder && holder.playerIds.length < getMaxRoster(league)) {
      out.push({ teamId: info.lastTeamId, score: 250 + ovr, need: 0, via: 'bird_rights' });
    }
  }
  return out;
}

/** The best competing AI offer — the highest-interest suitor from `aiSuitors`
 *  (first in league order on ties). Null if no one is interested, so the
 *  displayed "Competition" matches who would sign. */
export function bestCompetingOffer(
  league: LeagueState,
  info: FreeAgentInfo,
): { teamId: TeamId; total: number } | null {
  const total = info.marketSalary * info.desiredYears;
  let best: AiSuitor | null = null;
  for (const s of aiSuitors(league, info)) {
    if (!best || s.score > best.score) best = s;
  }
  return best ? { teamId: best.teamId, total } : null;
}

// ===========================================================================
// Signing
// ===========================================================================

export function buildContract(offer: Offer, signedSeason: number): BaseContract {
  const years = [];
  for (let i = 0; i < offer.years; i++) {
    years.push({
      season: signedSeason + i,
      baseSalary: offer.salaryPerYear,
      proratedBonus: 0,
      guaranteed: true,
    });
  }
  return {
    years,
    signedSeason,
    guaranteedAtSigning: offer.salaryPerYear * offer.years,
    modifications: [],
    sportData: { contractType: 'free_agent' },
  };
}

function addToTeam(
  league: LeagueState,
  playerId: PlayerId,
  teamId: TeamId,
  contract: BaseContract,
): LeagueState {
  const team = league.teams.find(t => t.id === teamId)!;
  const players = { ...league.players };
  const prev = players[playerId] as BasketballPlayer;
  players[playerId] = {
    ...prev,
    contract,
    rosterSlot: { teamId, bucket: 'active', index: team.playerIds.length },
    sportData: { ...prev.sportData, acquiredVia: 'free-agency', acquiredSeason: league.currentSeason },
  };
  const teams = league.teams.map(t =>
    t.id === teamId
      ? {
          ...t,
          playerIds: [...t.playerIds, playerId],
          rosterBuckets: { ...t.rosterBuckets, active: [...(t.rosterBuckets.active ?? []), playerId] },
        }
      : t,
  );
  const lastTeam = { ...lastTeamMap(league) };
  delete lastTeam[playerId];
  const signed: LeagueState = {
    ...league,
    players,
    teams,
    freeAgentIds: league.freeAgentIds.filter(id => id !== playerId),
    sportData: { ...(league.sportData as LeagueSportData), freeAgentLastTeam: lastTeam },
  };
  const yearly = contract.years[0]?.baseSalary ?? 0;
  return appendTransaction(signed, {
    kind: 'signing',
    season: league.currentSeason,
    teamIds: [teamId],
    summary: `${teamLabel(league, teamId)} sign ${playerLabel(league, playerId)}`,
    detail: `${playerLabel(league, playerId)} — ${contract.years.length}yr, $${(yearly / 1_000_000).toFixed(1)}M/yr.`,
  });
}

/** Release a rostered player back into free agency (opens a roster spot). */
export function releasePlayer(league: LeagueState, playerId: PlayerId): LeagueState {
  const player = league.players[playerId] as BasketballPlayer | undefined;
  const teamId = player?.rosterSlot?.teamId;
  if (!player || !teamId) return league;
  const players = { ...league.players };
  players[playerId] = { ...player, rosterSlot: null };
  const teams = league.teams.map(t =>
    t.id === teamId
      ? {
          ...t,
          playerIds: t.playerIds.filter(id => id !== playerId),
          rosterBuckets: Object.fromEntries(
            Object.entries(t.rosterBuckets).map(([k, ids]) => [k, ids.filter(id => id !== playerId)]),
          ),
        }
      : t,
  );
  const lastTeam = { ...lastTeamMap(league), [playerId]: teamId };
  const released: LeagueState = {
    ...league,
    players,
    teams,
    freeAgentIds: [...league.freeAgentIds, playerId],
    sportData: { ...(league.sportData as LeagueSportData), freeAgentLastTeam: lastTeam },
  };
  return appendTransaction(released, {
    kind: 'release',
    season: league.currentSeason,
    teamIds: [teamId],
    summary: `${teamLabel(league, teamId)} waive ${playerLabel(league, playerId)}`,
    detail: `${playerLabel(league, playerId)} released to free agency.`,
  });
}

/**
 * Resolve a user offer for a free agent. The player signs with the larger total
 * (user vs best competing AI), provided it clears the lowball floor; ties go to
 * the user. If signing to a full user roster, `releaseId` must name the player
 * to waive first.
 */
export function resolveUserOffer(
  league: LeagueState,
  playerId: PlayerId,
  offer: Offer,
  releaseId?: PlayerId,
): OfferResult {
  const info = freeAgentInfo(league, playerId);
  const userTeamId = league.userTeamId;
  if (!info || !userTeamId) {
    return { outcome: 'rejected', league, signedTeamId: null, competingTeamId: null, competingOfferTotal: 0, message: 'No team to sign for.' };
  }

  const marketTotal = info.marketSalary * info.desiredYears;
  const userTotal = offer.salaryPerYear * offer.years;
  const competing = bestCompetingOffer(league, info);
  const competingTotal = competing?.total ?? 0;
  const name = `${info.player.firstName} ${info.player.lastName}`;

  // The player's real bar: tier + team appeal + any competing offer (BUG-18).
  const appeal = teamAppeal(league, userTeamId);
  const isBird = info.birdRights !== 'none' && info.lastTeamId === userTeamId;
  const threshold = acceptanceThreshold(info, appeal, competingTotal, isBird);

  // Max-salary ceiling — a contract's starting salary can't exceed 25/30/35% of
  // the cap by the signee's years of service. The user plays by the same rule the
  // AI does (its offers come pre-clamped via freeAgentInfo). Tolerate the $100K
  // offer grid so a value that rounds up to just past the max isn't false-rejected.
  const maxSalary = basketballMaxSalary(info.player.sportData.yearsInLeague, league.currentSeason);
  if (offer.salaryPerYear > maxSalary + 100_000) {
    return {
      outcome: 'rejected', league, signedTeamId: null,
      competingTeamId: null, competingOfferTotal: 0,
      message: `That's above the max salary for ${name} — the most he can start at is ${faMoney(maxSalary)}/yr.`,
    };
  }

  // Cap / exception enforcement — the user plays by the same rules the AI does.
  // You CAN sign over the cap, but only through a specific, mostly once-per-year
  // exception (cap room → Room Exception → the right Mid-Level flavor → Bi-Annual
  // → minimum). channelForSalary picks the cheapest-impact channel that covers
  // the offer, respecting exceptions already spent this offseason and the first-
  // apron hard cap. Bird rights are the carve-out: re-sign your OWN free agent
  // over the cap, capped at his market price.
  const channel = channelForSalary(league, userTeamId, offer.salaryPerYear, { isBird, birdMax: info.marketSalary });
  if (!channel) {
    const room = capRoom(league, userTeamId);
    const best = signingChannels(league, userTeamId)
      .filter(c => !c.used)
      .reduce((m, c) => Math.max(m, c.max), 0);
    return {
      outcome: 'rejected', league, signedTeamId: null,
      competingTeamId: null, competingOfferTotal: 0,
      message: room > 0
        ? `That's above your cap room — the most you can offer ${name} is ${faMoney(best)}/yr. Clear more room or lower the offer.`
        : `Over the cap, your remaining exceptions top out at ${faMoney(best)}/yr for ${name}. Offer that or less, use a different exception, or free up cap room.`,
    };
  }

  // Vet-minimum safety valve (BUG-30): a team with an open roster spot can always
  // sign an UNCONTESTED free agent to a one-year minimum, regardless of his market
  // value — so a short-handed team can always get back to a legal roster off the
  // available pool. A contested player (someone else is bidding) still won't take
  // the minimum, so this can't be used to poach stars on the cheap.
  const playerMin = minimumSalary(info.player.sportData.yearsInLeague);
  const isMinOffer = offer.years <= 1
    && offer.salaryPerYear >= playerMin        // a real (service-scaled) minimum, not a sub-min lowball
    && offer.salaryPerYear <= playerMin * 1.5;
  const hasOpenSpot = rosterCount(league, userTeamId) < getMaxRoster(league);
  const minSigning = isMinOffer && hasOpenSpot && competingTotal === 0;
  const userWins = userTotal >= threshold || minSigning;

  // Offer falls short and nobody else is bidding → he holds out for more.
  if (!userWins && competingTotal === 0) {
    return {
      outcome: 'rejected', league, signedTeamId: null,
      competingTeamId: null, competingOfferTotal: 0,
      message: userTotal < marketTotal * LOWBALL_FLOOR
        ? `${name} turned that down flat — it's well below market.`
        : `${name} wants closer to ${faMoney(threshold)} total; your ${faMoney(userTotal)} fell short.`,
    };
  }

  if (userWins) {
    let l = league;
    const maxRoster = getMaxRoster(l);
    if (rosterCount(l, userTeamId) >= maxRoster) {
      if (!releaseId) {
        return {
          outcome: 'rejected', league, signedTeamId: null,
          competingTeamId: competing?.teamId ?? null, competingOfferTotal: competingTotal,
          message: `Your roster is full (${maxRoster}/${maxRoster}) — release a player to make room.`,
        };
      }
      l = releasePlayer(l, releaseId);
    }
    l = addToTeam(l, playerId, userTeamId, buildContract(offer, l.currentSeason));
    // Burn the exception this signing spent (no-op for cap room / minimum / Bird)
    // and trip the first-apron hard cap if it was the full MLE or the Bi-Annual.
    l = consumeChannel(l, userTeamId, channel);
    const tail = channel.consumable ? ` (${channel.label})` : '';
    return {
      outcome: 'signed', league: l, signedTeamId: userTeamId,
      competingTeamId: competing?.teamId ?? null, competingOfferTotal: competingTotal,
      message: `${name} signed with your team!${tail}`,
    };
  }

  // Otherwise the competing team lands them (it had room + need by construction).
  const l = addToTeam(league, playerId, competing!.teamId, buildContract(
    { years: info.desiredYears, salaryPerYear: info.marketSalary },
    league.currentSeason,
  ));
  const team = league.teams.find(t => t.id === competing!.teamId);
  return {
    outcome: 'signed_elsewhere', league: l, signedTeamId: competing!.teamId,
    competingTeamId: competing!.teamId, competingOfferTotal: competingTotal,
    message: `${name} signed elsewhere — ${team?.city ?? 'another team'} offered more.`,
  };
}

// ===========================================================================
// Negotiation (counter-offers)
// ===========================================================================

/** Below this fraction of market, the agent won't even engage. */
const ENGAGE_FLOOR = 0.45;

export interface CounterOffer {
  years: number;
  salaryPerYear: number;
  total: number;
  /** The competing total the player is weighing, if any. */
  competingTotal: number;
  message: string;
}

export type Negotiation =
  | { kind: 'resolved'; result: OfferResult }
  | { kind: 'counter'; counter: CounterOffer };

function faMoney(n: number): string {
  return n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : `$${Math.round(n / 1000)}K`;
}

/**
 * A negotiating layer over resolveUserOffer. An offer that clears the bar (beats
 * any rival + clears the lowball floor) signs immediately; a fair-but-short
 * offer draws a COUNTER with the agent's number (so the user can raise instead
 * of instantly losing the player); an insulting offer is brushed off. The
 * competing-team note surfaces who else is bidding.
 */
export function negotiateOffer(
  league: LeagueState,
  playerId: PlayerId,
  offer: Offer,
  releaseId?: PlayerId,
): Negotiation {
  const info = freeAgentInfo(league, playerId);
  if (!info || !league.userTeamId) {
    return { kind: 'resolved', result: resolveUserOffer(league, playerId, offer, releaseId) };
  }
  const name = `${info.player.firstName} ${info.player.lastName}`;
  const marketTotal = info.marketSalary * info.desiredYears;
  const userTotal = offer.salaryPerYear * offer.years;
  const competing = bestCompetingOffer(league, info);
  const competingTotal = competing?.total ?? 0;
  const appeal = teamAppeal(league, league.userTeamId);
  const isBird = info.birdRights !== 'none' && info.lastTeamId === league.userTeamId;
  const winBar = acceptanceThreshold(info, appeal, competingTotal, isBird);

  // Clears the bar → sign (resolveUserOffer handles roster-full / releaseId).
  if (userTotal >= winBar) {
    return { kind: 'resolved', result: resolveUserOffer(league, playerId, offer, releaseId) };
  }

  // Insulting → the camp won't engage (but the player stays available).
  if (userTotal < marketTotal * ENGAGE_FLOOR) {
    return {
      kind: 'resolved',
      result: {
        outcome: 'rejected', league, signedTeamId: null,
        competingTeamId: competing?.teamId ?? null, competingOfferTotal: competingTotal,
        message: `${name}'s camp won't take that call — it's nowhere near market.`,
      },
    };
  }

  // Fair-but-short → counter at the number it takes to win (≥ market).
  // Round UP to the nearest $100K (BUG-22): rounding to nearest caused the
  // displayed counter to land just below the real `winBar` whenever
  // targetTotal/years fell into the lower half of a $100K bucket, so matching
  // the counter exactly still failed `userTotal >= winBar` and negotiateOffer
  // re-countered at the same number — an infinite loop the user could only
  // escape by offering more than the displayed ask. ceiling guarantees the
  // counter total is at least `targetTotal`, so an exact-match offer closes.
  const targetTotal = Math.max(winBar, marketTotal);
  const years = info.desiredYears;
  let perYear = Math.max(LEAGUE_MINIMUM_SALARY, Math.ceil(targetTotal / years / 100_000) * 100_000);
  // Never counter above his max salary (the $100K ceiling can overshoot it).
  if (info.maxSalary != null) perYear = Math.min(perYear, Math.max(LEAGUE_MINIMUM_SALARY, info.maxSalary));
  const compNote = competingTotal > 0
    ? ` ${teamLabel(league, competing!.teamId)} is in at ~${faMoney(competingTotal)}.`
    : '';
  return {
    kind: 'counter',
    counter: {
      years, salaryPerYear: perYear, total: perYear * years, competingTotal,
      message: `${name}'s agent counters: ${years}yr at ${faMoney(perYear)}/yr.${compNote}`,
    },
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

// ===========================================================================
// AI free agency — CPU teams sign / upgrade from the pool
// ===========================================================================

/** Waive a player to the free-agent pool (no dead cap — AI churn is simple). */
function waivePlayer(league: LeagueState, teamId: TeamId, playerId: PlayerId): LeagueState {
  const players = { ...league.players };
  players[playerId] = { ...(players[playerId] as BasketballPlayer), contract: null, rosterSlot: null };
  const teams = league.teams.map(t =>
    t.id === teamId
      ? {
          ...t,
          playerIds: t.playerIds.filter(id => id !== playerId),
          rosterBuckets: { ...t.rosterBuckets, active: (t.rosterBuckets.active ?? []).filter(id => id !== playerId) },
        }
      : t,
  );
  const lastTeam = { ...lastTeamMap(league), [playerId]: teamId };
  return {
    ...league,
    players,
    teams,
    freeAgentIds: [...league.freeAgentIds, playerId],
    sportData: { ...(league.sportData as LeagueSportData), freeAgentLastTeam: lastTeam },
  };
}

function ovr(p: BasketballPlayer): number { return p.ratings.overall; }
function rosterPlayers(league: LeagueState, teamId: TeamId): BasketballPlayer[] {
  const t = league.teams.find(x => x.id === teamId);
  return (t?.playerIds ?? []).map(id => league.players[id] as BasketballPlayer | undefined).filter((p): p is BasketballPlayer => !!p);
}
function countAtPos(roster: BasketballPlayer[], pos: string): number {
  return roster.filter(p => p.sportData.position === pos).length;
}

export interface AiFreeAgencyResult { league: LeagueState; signings: { teamId: TeamId; playerId: PlayerId }[] }

/**
 * One pass of CPU free agency: each non-user team fills open roster spots at
 * positions of need, then makes at most one upgrade (waive its weakest player
 * for a clearly-better, affordable free agent). Bounded + deterministic — no
 * RNG — so it's safe to run on demand. The user's team is never touched.
 */
export function runAiFreeAgency(league: LeagueState, opts?: { rounds?: number; fillOnly?: boolean }): AiFreeAgencyResult {
  let l = league;
  const signings: { teamId: TeamId; playerId: PlayerId }[] = [];
  const rounds = opts?.rounds ?? 3;
  const fillOnly = opts?.fillOnly ?? false;
  const UPGRADE_GAP = 4;

  for (let round = 0; round < rounds; round++) {
    let progressed = false;
    for (const team of l.teams) {
      const teamId = team.id;
      if (teamId === l.userTeamId) continue;
      if (l.freeAgentIds.length === 0) break;

      // 1) Fill an open spot with the best affordable FA. Genuine positional need
      //    (fewer than 2 at the spot) and clear talent (75+ OVR anywhere) always
      //    qualify; below a full roster the team also keeps adding the best
      //    available depth (up to 3 deep at a position) so the pool drains instead
      //    of leaving a benchful of useful veterans for the user to scoop.
      if (rosterCount(l, teamId) < getMaxRoster(l)) {
        const budget = signingBudget(l, teamId);
        const roster = rosterPlayers(l, teamId);
        const needsDepth = rosterCount(l, teamId) < getAiRosterTarget(l);
        const fill = freeAgentPool(l).find(f => {
          if (f.marketSalary > budget) return false;
          const atPos = countAtPos(roster, f.player.sportData.position);
          if (atPos < 2 || f.player.ratings.overall >= 75) return true; // need, or a clear talent add
          return needsDepth && atPos < 3; // round out the bench with the best affordable depth
        });
        if (fill) {
          l = addToTeam(l, fill.player.id, teamId, buildContract({ years: fill.desiredYears, salaryPerYear: fill.marketSalary }, l.currentSeason));
          signings.push({ teamId, playerId: fill.player.id });
          progressed = true;
          continue;
        }
      }

      // 2) One upgrade: swap the weakest rostered player for a notably better,
      //    affordable free agent (room frees up once the weak player is waived).
      //    Never waive a team's LAST player at a position — a real GM keeps
      //    positional coverage, and dropping the only C/PG would leave a hole the
      //    next sim can't fill (also kept the multi-season roster invariant safe).
      //    Skipped in fill-only mode (in-season backfill) to avoid waive churn.
      if (fillOnly) continue;
      const roster = rosterPlayers(l, teamId);
      if (roster.length === 0) continue;
      const posCount: Record<string, number> = {};
      for (const p of roster) posCount[p.sportData.position] = (posCount[p.sportData.position] ?? 0) + 1;
      // BUG-28: choose the "worst" player by keep value, not raw current OVR.
      // The old sort dumped freshly-drafted high-potential rookies (a 64-OVR
      // 92-potential SF reads as worse than a 70-OVR 70-potential bench vet
      // by overall alone, even though no NBA team waives a 92-upside 20-year-
      // old). That was the path putting 2026 draftees (and undrafted-prospects
      // signed off the pool) back in the FA pool the next offseason.
      const kvWaive = (p: BasketballPlayer): number => {
        const pot = p.development?.potential ?? 0;
        const base = Math.max(p.ratings.overall, Math.round(pot * 0.9));
        const youngUpside = p.age <= 22 && pot >= 75;
        return youngUpside ? Math.max(base, pot) : base;
      };
      const worst = [...roster]
        .filter(p => (posCount[p.sportData.position] ?? 0) > 1)
        .sort((a, b) => kvWaive(a) - kvWaive(b))[0];
      if (!worst) continue; // can't waive anyone without opening a positional hole
      const budgetAfterWaive = signingBudget(l, teamId) + (worst.contract?.years[0]?.baseSalary ?? 0);
      // Replace like-for-like at the freed position so coverage is preserved.
      const upgrade = freeAgentPool(l).find(f =>
        f.player.sportData.position === worst.sportData.position &&
        f.player.ratings.overall >= ovr(worst) + UPGRADE_GAP && f.marketSalary <= budgetAfterWaive,
      );
      if (upgrade) {
        l = waivePlayer(l, teamId, worst.id);
        l = addToTeam(l, upgrade.player.id, teamId, buildContract({ years: upgrade.desiredYears, salaryPerYear: upgrade.marketSalary }, l.currentSeason));
        signings.push({ teamId, playerId: upgrade.player.id });
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  return { league: l, signings };
}

// ===========================================================================
// Preseason window
// ===========================================================================

/** Rounds of CPU free agency run as the preseason window closes. */
export const TIP_OFF_AI_ROUNDS = 8;

/** True while the preseason free-agency window is open: the new season's
 *  schedule is out, nobody has tipped off and no game has been played. */
export function isPreseasonWindowOpen(league: LeagueState): boolean {
  return !isSeasonUnderway(league) && !league.games.some(g => g.status === 'played');
}

/**
 * Close the preseason window and tip the season off: AI teams finish their
 * offseason — re-absorbing good walked players and upgrading off what is left
 * of the pool — the FA clock runs out, and the season is marked underway.
 *
 * Every path that plays the first game runs this ("Start the Season", Watch
 * Live, the sim buttons), so the league is as strong on opening night whichever
 * button tips it off. Without it ~57 quality free agents sat unsigned for the
 * user to scoop uncontested — the core reason the league played too easy
 * (BUG-13).
 */
export function closePreseasonWindow(league: LeagueState): AiFreeAgencyResult {
  const { league: afterAi, signings } = runAiFreeAgency(league, { rounds: TIP_OFF_AI_ROUNDS });
  return {
    league: {
      ...afterAi,
      sportData: { ...(afterAi.sportData as LeagueSportData), faDay: FA_DAYS, seasonStarted: true },
    },
    signings,
  };
}

export { LEAGUE_MINIMUM_SALARY };
