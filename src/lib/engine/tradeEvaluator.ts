/**
 * Trade evaluation, separate from trade execution (GM Trade Calls spec §5.1).
 *
 * `evaluateTradeOffer` is the judging half of the store's `executeTrade`: the
 * same checks, in the same order, with the same reason strings and the same
 * 0.95 value threshold. `executeTrade` calls it and then makes the trade, so a
 * GM on a phone call can react to an offer without anything changing hands.
 *
 * `suggestCounter` builds a package from the user's assets that the evaluator
 * accepts. It values assets exactly as the evaluator does (through the AI
 * team's positional need), so every counter it suggests is one the AI takes.
 *
 * This file also holds the trade value formula the evaluator uses. It moved
 * here from store.ts unchanged; store.ts re-exports it.
 */
import type { DraftPick, LeagueSettings, LeagueState, Player, Team } from '@/types';
import { DEFAULT_LEAGUE_SETTINGS, type Position } from '@/types';
import { isDraftPickSpent, type DraftPickContext } from './draftPicks';
import { salaryOnBooks } from './roster';
import { basePlayerTradeValue, draftPickPointValue, needMultiplierFromShare, positionalStrength } from './tradeValue';

// ---------------------------------------------------------------------------
// Trade value formula (PRD-04)
// ---------------------------------------------------------------------------

// The pick value chart (draftPickPointValue) lives in ./tradeValue.

// Estimate overall pick number from round + team record.
//
// Two things this has to get right (it did neither before Nov 2026):
//  - Tied teams share a slot. Sorting put tied teams in list order, so at 0-0
//    (every preseason, and week 1) the first team in the league file had the
//    "#1 pick" worth 3000 and the last had "#32" worth 400. Same round, same
//    record, 7.5x apart, and the AI traded on those numbers.
//  - A thin record says little. One game moved a first-round pick from 3000 to
//    1060. The estimate now starts at the middle of the round and moves out to
//    the standings as games are played: a tenth of the way per game, all the way
//    by ten games. From then on, and all offseason, it is the standings order.
function estimateOverallPick(round: number, teams: Team[], originalTeamId: string): number {
  const numTeams = teams.length || 32;
  const mid = (numTeams - 1) / 2;
  const games = (t: Team) => t.record.wins + t.record.losses + (t.record.ties ?? 0);
  const winPct = (t: Team) => (t.record.wins + 0.5 * (t.record.ties ?? 0)) / Math.max(1, games(t));
  const me = teams.find(t => t.id === originalTeamId);
  if (!me) return (round - 1) * numTeams + Math.floor(numTeams / 2) + 1; // unknown team: middle of the round
  const myPct = winPct(me);
  // Rank from the bottom of the standings; a tie takes the middle of the tied group.
  let worse = 0, tied = 0;
  for (const t of teams) {
    const d = winPct(t) - myPct;
    if (d < -1e-9) worse++;
    else if (Math.abs(d) <= 1e-9) tied++;
  }
  const rank = worse + (tied - 1) / 2;
  const avgGames = teams.reduce((s, t) => s + games(t), 0) / Math.max(1, teams.length);
  const trust = Math.min(1, avgGames / 10);
  const slot = mid + (rank - mid) * trust;
  return (round - 1) * numTeams + slot + 1;
}

export function playerTradeValue(player: Player): number {
  // The formula lives in ./tradeValue so the public trade machine uses the same one.
  return basePlayerTradeValue({
    age: player.age,
    position: player.position,
    isOT: player.subPosition === 'OT',
    overall: player.ratings.overall,
    potential: player.potential,
    yearsLeft: player.contract.yearsLeft,
  });
}

/** A team's strength at a position: the average of its top-2 OVRs there (a thin
 *  or empty position scores low). Used to gauge positional need for trades. */
function teamPositionalStrength(team: Team, position: Position, playersById: Map<string, Player>): number {
  return positionalStrength(
    team.roster
      .map(id => playersById.get(id))
      .filter((p): p is Player => !!p && p.position === position)
      .map(p => p.ratings.overall),
  );
}

/** How much a team values acquiring/keeping a player at `position`, from how its
 *  positional strength ranks league-wide: STACKED at the spot → ~0.85x (won't
 *  overpay for a redundant body), in NEED → ~1.25x (bids up to fill a hole).
 *  §1.4 (yo46363): the Dolphins (#1 LBs) and Rams (#32 LBs) used to value Roquan
 *  Smith identically. */
export function positionalNeedMultiplier(
  team: Team,
  position: Position,
  allTeams: Team[],
  playersById: Map<string, Player>,
): number {
  if (allTeams.length <= 1) return 1.0;
  const mine = teamPositionalStrength(team, position, playersById);
  const weaker = allTeams.filter(
    t => t.id !== team.id && teamPositionalStrength(t, position, playersById) < mine,
  ).length;
  const pct = weaker / (allTeams.length - 1); // 0 = weakest (need) .. 1 = strongest (stacked)
  return needMultiplierFromShare(pct); // need 1.25 → stacked 0.85
}

/** Player trade value from a specific team's perspective — base value scaled by
 *  that team's positional need. */
export function playerTradeValueForTeam(
  player: Player,
  team: Team,
  allTeams: Team[],
  playersById: Map<string, Player>,
): number {
  return playerTradeValue(player) * positionalNeedMultiplier(team, player.position, allTeams, playersById);
}

/** Pick value based on estimated overall pick number.
 *  Chart (./tradeValue): pick #1 = 3000, #10 ≈ 1300, #20 ≈ 833, #32 ≈ 593, #64 ≈ 265, #100 ≈ 108. */
export function pickTradeValue(pick: DraftPick, teams?: Team[], draftPickOrder?: string[]): number {
  if (draftPickOrder && draftPickOrder.length > 0) {
    const idx = draftPickOrder.indexOf(pick.id);
    if (idx >= 0) return draftPickPointValue(idx + 1);
  }
  if (teams && teams.length > 0) {
    const overallPick = estimateOverallPick(pick.round, teams, pick.originalTeamId);
    return draftPickPointValue(overallPick);
  }
  // Fallback: no draftPickOrder match and no teams list. This path values every
  // pick in a round identically (round-midpoint, assumes 32 teams), which makes
  // AI pick-for-pick trades exploitable (a round-1 #1 and #16 would score the same).
  // Every real caller passes state.teams, so this should not run in practice —
  // warn (in dev) so a future caller that forgets `teams` is caught before it ships.
  if (process.env.NODE_ENV !== 'production') {
    console.warn(
      `[pickTradeValue] fallback hit — no draftPickOrder match and empty/undefined teams; ` +
      `all round-${pick.round} picks collapse to the same value. Pass state.teams to fix.`,
      { pickId: pick.id, round: pick.round, originalTeamId: pick.originalTeamId },
    );
  }
  // Fallback: use round midpoint estimate (assumes 32 teams)
  const midPick = (pick.round - 1) * 32 + 16;
  return draftPickPointValue(midPick);
}

// ---------------------------------------------------------------------------
// Evaluator
// ---------------------------------------------------------------------------

/** The slice of league state the evaluator reads. The store's state fits it. */
export type TradeEvalState = DraftPickContext &
  Pick<LeagueState, 'teams' | 'players' | 'userTeamId' | 'week'> & {
    leagueSettings?: LeagueSettings;
  };

/** A trade seen from the user's side: "send" leaves the user's team. */
export interface TradeOffer {
  counterpartTeamId: string;
  sendPlayerIds: string[];
  sendPickIds: string[];
  receivePlayerIds: string[];
  receivePickIds: string[];
}

export type TradeBlocker = 'deadline' | 'playoffs' | 'spent_pick' | 'value' | 'cap' | 'integrity' | 'not_found';

export interface TradeEvaluation {
  /** Would executeTrade succeed right now. */
  ok: boolean;
  /** The reason string executeTrade returns, when it would not. */
  reason?: string;
  blocker?: TradeBlocker;
  /** What the user sends, valued from the AI team's point of view. 0 if a team is missing. */
  offeredValue: number;
  /** What the user receives, valued from the AI team's point of view. */
  receivedValue: number;
  /** offeredValue / receivedValue. Infinity when the user asks for nothing but sends something; 1 when both are 0. */
  ratio: number;
}

export interface TradeEvalOptions {
  /** Skip the value check (AI-initiated proposals the AI already approved). */
  skipValueCheck?: boolean;
  /** God Mode force: skip the deadline, playoff, value and cap checks. */
  forceGodMode?: boolean;
}

/** The AI accepts when what it gets is worth at least this share of what it gives. */
export const TRADE_ACCEPT_RATIO = 0.95;

/** Values both sides of an offer from the AI team's point of view, the way executeTrade always has. */
function valueOffer(state: TradeEvalState, offer: TradeOffer, userTeam: Team, aiTeam: Team) {
  // The AI values every player through its OWN positional need (§1.4): it pays
  // up for a spot it is thin at, whether acquiring the player or giving one up,
  // and discounts a redundant one. Pick values account for team record.
  const playersById = new Map(state.players.map(p => [p.id, p]));
  const aiValueOf = (p: Player) => playerTradeValueForTeam(p, aiTeam, state.teams, playersById);
  const offeredValue = offer.sendPlayerIds.reduce((sum, id) => {
    const p = state.players.find(pl => pl.id === id);
    return sum + (p ? aiValueOf(p) : 0);
  }, 0) + offer.sendPickIds.reduce((sum, id) => {
    const pick = userTeam.draftPicks.find(pk => pk.id === id);
    return sum + (pick ? pickTradeValue(pick, state.teams, state.draftPickOrder) : 0);
  }, 0);
  const receivedValue = offer.receivePlayerIds.reduce((sum, id) => {
    const p = state.players.find(pl => pl.id === id);
    return sum + (p ? aiValueOf(p) : 0);
  }, 0) + offer.receivePickIds.reduce((sum, id) => {
    const pick = aiTeam.draftPicks.find(pk => pk.id === id);
    return sum + (pick ? pickTradeValue(pick, state.teams, state.draftPickOrder) : 0);
  }, 0);
  return { offeredValue, receivedValue };
}

function ratioOf(offeredValue: number, receivedValue: number): number {
  if (receivedValue > 0) return offeredValue / receivedValue;
  return offeredValue > 0 ? Infinity : 1;
}

/**
 * Judges a trade without making it. Pure: reads `state`, changes nothing.
 * The checks run in executeTrade's order: deadline, playoffs, teams, used
 * picks, value, cap, roster integrity. The first that fails decides `reason`.
 */
export function evaluateTradeOffer(
  state: TradeEvalState,
  offer: TradeOffer,
  opts: TradeEvalOptions = {},
): TradeEvaluation {
  const { skipValueCheck, forceGodMode } = opts;
  const userTeam = state.teams.find(t => t.id === state.userTeamId);
  const aiTeam = state.teams.find(t => t.id === offer.counterpartTeamId);
  const { offeredValue, receivedValue } = userTeam && aiTeam
    ? valueOffer(state, offer, userTeam, aiTeam)
    : { offeredValue: 0, receivedValue: 0 };
  const values = { offeredValue, receivedValue, ratio: ratioOf(offeredValue, receivedValue) };
  const no = (blocker: TradeBlocker, reason: string): TradeEvaluation => ({ ok: false, reason, blocker, ...values });

  // God Mode force: skip deadline and playoff checks
  if (!forceGodMode) {
    const tradeDeadline = (state.leagueSettings ?? DEFAULT_LEAGUE_SETTINGS).tradeDeadlineWeek;
    if (state.phase === 'regular' && state.week > tradeDeadline + 1) return no('deadline', 'Trade deadline has passed');
    if (state.phase === 'playoffs') return no('playoffs', 'No trades during playoffs');
  }

  if (!userTeam || !aiTeam) return no('not_found', 'Team not found');

  // A pick that has already been used (or whose draft is over) is worth
  // nothing to either side, so it can't be part of a trade.
  const sendPickIdSet = new Set(offer.sendPickIds);
  const receivePickIdSet = new Set(offer.receivePickIds);
  const spentPickInTrade =
    userTeam.draftPicks.some(pk => sendPickIdSet.has(pk.id) && isDraftPickSpent(pk, state)) ||
    aiTeam.draftPicks.some(pk => receivePickIdSet.has(pk.id) && isDraftPickSpent(pk, state));
  if (spentPickInTrade) return no('spent_pick', 'That draft pick has already been used');

  // AI accepts if within 5% value (skip for AI-initiated proposals or God Mode force)
  if (!skipValueCheck && !forceGodMode && offeredValue < receivedValue * TRADE_ACCEPT_RATIO) {
    return no('value', 'Trade value too low — AI rejected');
  }

  // Cap check (skipped in God Mode force)
  const offeredSalaryTotal = salaryOnBooks(userTeam, state.players, offer.sendPlayerIds);
  const receivedSalaryTotal = offer.receivePlayerIds.reduce((sum, id) => {
    const p = state.players.find(pl => pl.id === id);
    return sum + (p ? p.contract.salary : 0);
  }, 0);
  const netSalaryChange = receivedSalaryTotal - offeredSalaryTotal;
  if (!forceGodMode) {
    const currentlyOverCap = userTeam.totalPayroll > userTeam.salaryCap;
    const newPayroll = userTeam.totalPayroll + netSalaryChange;
    if (currentlyOverCap) {
      if (netSalaryChange > 0) {
        return no('cap', `Trade adds $${Math.round(netSalaryChange * 10) / 10}M in salary — must shed salary or stay flat when over the cap`);
      }
    } else if (newPayroll > userTeam.salaryCap) {
      return no('cap', `Trade would put you $${Math.round((newPayroll - userTeam.salaryCap) * 10) / 10}M over the cap — send more salary out or receive less`);
    }
  }

  // Roster-integrity guard (P1, reported by tofftanaut): every player id in
  // a trade must resolve to exactly ONE player. If a corrupted save contains
  // two players sharing an id, the id-based roster mutations in executeTrade
  // would pull an unrelated rostered player along with the intended one — the
  // reporter's "put Diggs on the block, lost Milroe instead" bug. Fail safe
  // rather than silently moving a player the user never agreed to trade.
  const involvedPlayerIds = [...offer.sendPlayerIds, ...offer.receivePlayerIds];
  if (involvedPlayerIds.length > 0) {
    const involvedIdSet = new Set(involvedPlayerIds);
    const idOccurrences = new Map<string, number>();
    for (const p of state.players) {
      if (involvedIdSet.has(p.id)) idOccurrences.set(p.id, (idOccurrences.get(p.id) ?? 0) + 1);
    }
    const ambiguousId = involvedPlayerIds.find(id => (idOccurrences.get(id) ?? 0) > 1);
    if (ambiguousId) {
      return no('integrity', 'Roster data error: a player in this trade could not be uniquely identified. Trade blocked to protect your roster.');
    }
  }

  return { ok: true, ...values };
}

// ---------------------------------------------------------------------------
// Counter suggestion
// ---------------------------------------------------------------------------

/** What the user wants from the AI team. */
export interface TradeAsk {
  counterpartTeamId: string;
  receivePlayerIds: string[];
  receivePickIds: string[];
  /** What the user already offers. The counter is then only what to add on top. */
  sendPlayerIds?: string[];
  sendPickIds?: string[];
}

export interface CounterPackage {
  sendPlayerIds: string[];
  sendPickIds: string[];
}

/**
 * A package of the user's own players and picks that the AI team would accept
 * for `ask`, or null when there is none (or the trade is blocked for a reason
 * no package can fix, such as the deadline). Pure.
 *
 * Every asset is valued the way evaluateTradeOffer values it, and the result
 * is checked with evaluateTradeOffer before it is returned, so the AI accepts
 * every package this suggests. A few package shapes are tried (a player
 * anchor topped up with picks, picks only, players only); the one that clears
 * the bar by the least wins, so the counter is not a giveaway. When the user
 * is over the cap (or would go over), it adds salary going out until it fits.
 *
 * When `ask` names what the user already sends, the result is only what to add
 * to it: the gap is what is still missing, and nothing already offered is
 * suggested again.
 */
export function suggestCounter(state: TradeEvalState, ask: TradeAsk): CounterPackage | null {
  if (ask.receivePlayerIds.length === 0 && ask.receivePickIds.length === 0) return null;
  const userTeam = state.teams.find(t => t.id === state.userTeamId);
  const aiTeam = state.teams.find(t => t.id === ask.counterpartTeamId);
  if (!userTeam || !aiTeam || userTeam.id === aiTeam.id) return null;

  const baseP = ask.sendPlayerIds ?? [];
  const baseK = ask.sendPickIds ?? [];
  const asOffer = (pkg: CounterPackage): TradeOffer => ({
    counterpartTeamId: ask.counterpartTeamId,
    sendPlayerIds: [...baseP, ...pkg.sendPlayerIds],
    sendPickIds: [...baseK, ...pkg.sendPickIds],
    receivePlayerIds: ask.receivePlayerIds,
    receivePickIds: ask.receivePickIds,
  });

  // If nothing the user could add would fix it, stop here.
  const bare = evaluateTradeOffer(state, asOffer({ sendPlayerIds: [], sendPickIds: [] }));
  if (bare.ok) return null; // already enough (or asking for nothing of value); there is nothing to counter
  if (bare.blocker !== 'value' && bare.blocker !== 'cap') return null;
  const neededValue = Math.max(0, bare.receivedValue * TRADE_ACCEPT_RATIO - bare.offeredValue);

  const playersById = new Map(state.players.map(p => [p.id, p]));
  const asked = new Set([...ask.receivePlayerIds, ...baseP]);
  const offeredPicks = new Set(baseK);
  const players = state.players
    .filter(p => p.teamId === state.userTeamId && !p.retired && !asked.has(p.id))
    .map(p => ({ id: p.id, value: playerTradeValueForTeam(p, aiTeam, state.teams, playersById), ovr: p.ratings.overall }));
  const picks = userTeam.draftPicks
    .filter(pk => !isDraftPickSpent(pk, state) && !offeredPicks.has(pk.id))
    .map(pk => ({ id: pk.id, value: pickTradeValue(pk, state.teams, state.draftPickOrder), round: pk.round }));

  const candidates: CounterPackage[] = [];

  // 1. A player near the target as the anchor, topped up with picks.
  {
    const anchors = players.filter(p => p.ovr >= 55 && p.value <= neededValue * 1.3).sort((a, b) => b.value - a.value);
    const sendPlayerIds: string[] = [];
    const sendPickIds: string[] = [];
    let total = 0;
    if (anchors.length > 0) { sendPlayerIds.push(anchors[0].id); total += anchors[0].value; }
    for (const pk of [...picks].sort((a, b) => b.value - a.value)) {
      if (total >= neededValue || sendPickIds.length >= 3) break;
      sendPickIds.push(pk.id); total += pk.value;
    }
    for (const p of anchors) {
      if (total >= neededValue) break;
      if (sendPlayerIds.includes(p.id)) continue;
      sendPlayerIds.push(p.id); total += p.value;
    }
    if (total >= neededValue) candidates.push({ sendPlayerIds, sendPickIds: trimFrom(sendPickIds, picks, total, neededValue) });
  }

  // 2. Picks only: the smallest single pick that covers it, else the best few.
  {
    const asc = [...picks].sort((a, b) => a.value - b.value);
    const single = asc.find(pk => pk.value >= neededValue);
    if (single) candidates.push({ sendPlayerIds: [], sendPickIds: [single.id] });
    else {
      const ids: string[] = [];
      let total = 0;
      for (const pk of [...asc].reverse()) {
        if (total >= neededValue || ids.length >= 4) break;
        ids.push(pk.id); total += pk.value;
      }
      if (total >= neededValue) candidates.push({ sendPlayerIds: [], sendPickIds: trimFrom(ids, picks, total, neededValue) });
    }
  }

  // 3. Players only: the smallest single player that covers it, else the best two.
  {
    const asc = [...players].sort((a, b) => a.value - b.value);
    const single = asc.find(p => p.value >= neededValue);
    if (single) candidates.push({ sendPlayerIds: [single.id], sendPickIds: [] });
    else if (asc.length >= 2 && asc[asc.length - 1].value + asc[asc.length - 2].value >= neededValue) {
      candidates.push({ sendPlayerIds: [asc[asc.length - 1].id, asc[asc.length - 2].id], sendPickIds: [] });
    }
  }

  // A package that is worth enough can still fail the cap check: a team over
  // the cap has to send out at least as much salary as it takes in. Top such a
  // package up with salary, adding the players the AI values least first
  // (preferring one whose salary covers the whole gap), at most three of them.
  const salaryOf = new Map(state.players.map(p => [p.id, p.contract.salary]));
  const salaryGap = (pkg: CounterPackage): number => {
    const incoming = ask.receivePlayerIds.reduce((s, id) => s + (salaryOf.get(id) ?? 0), 0);
    const net = incoming - salaryOnBooks(userTeam, state.players, [...baseP, ...pkg.sendPlayerIds]);
    if (userTeam.totalPayroll > userTeam.salaryCap) return net;
    return userTeam.totalPayroll + net - userTeam.salaryCap;
  };
  const withSalary = (pkg: CounterPackage): CounterPackage => {
    const out = { sendPlayerIds: [...pkg.sendPlayerIds], sendPickIds: [...pkg.sendPickIds] };
    for (let added = 0; added < 3; added++) {
      const gap = salaryGap(out);
      if (gap <= 0) break;
      // Only active players shed payroll; an IR or practice-squad salary helps nothing.
      const pool = players
        .filter(p => !out.sendPlayerIds.includes(p.id) && userTeam.roster.includes(p.id) && (salaryOf.get(p.id) ?? 0) > 0)
        .sort((a, b) => a.value - b.value);
      const next = pool.find(p => (salaryOf.get(p.id) ?? 0) >= gap)
        ?? [...pool].sort((a, b) => (salaryOf.get(b.id) ?? 0) - (salaryOf.get(a.id) ?? 0))[0];
      if (!next) break;
      out.sendPlayerIds.push(next.id);
    }
    return out;
  };

  let best: { pkg: CounterPackage; ratio: number; size: number } | null = null;
  for (const raw of candidates) {
    let pkg = raw;
    let ev = evaluateTradeOffer(state, asOffer(pkg));
    if (!ev.ok && ev.blocker === 'cap') {
      pkg = withSalary(pkg);
      ev = evaluateTradeOffer(state, asOffer(pkg));
    }
    if (!ev.ok) continue;
    const size = pkg.sendPlayerIds.length + pkg.sendPickIds.length;
    if (!best || ev.ratio < best.ratio - 1e-9 || (Math.abs(ev.ratio - best.ratio) <= 1e-9 && size < best.size)) {
      best = { pkg, ratio: ev.ratio, size };
    }
  }
  return best ? best.pkg : null;
}

/** Drops picks from the end of the list while what is left still covers the target. */
function trimFrom(ids: string[], picks: { id: string; value: number }[], total: number, needed: number): string[] {
  const out = [...ids];
  while (out.length > 1) {
    const last = picks.find(pk => pk.id === out[out.length - 1]);
    if (!last || total - last.value < needed) break;
    out.pop();
    total -= last.value;
  }
  return out;
}
