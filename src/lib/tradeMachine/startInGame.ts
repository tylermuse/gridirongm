/**
 * Carries a trade from the public trade machine into a new league: start as
 * one of the two teams with the deal already made.
 *
 * Players match by the roster file's pid (the game imports them as
 * `player-<pid>`). Picks have no shared id (the game gives imported picks its
 * own), so they match on draft year, round and the team the pick first
 * belonged to.
 */
import { useGameStore } from '@/lib/engine/store';
import { evaluateTrade, findTeam, pickLabel, type TMData, type TMPick, type TMPlayer, type TMTeam, type Trade } from './engine';

/** The roster file a trade-machine league starts from: the same one the page priced. */
export const TRADE_START_ROSTER_URL = '/rosters/FBGM_NFL_Roster_2026_Updated.json';
/** sessionStorage key for the one-time "your trade is in" note on the roster page. */
export const TRADE_ARRIVAL_KEY = 'bs-trade-arrival';

export interface TradeStartPlan {
  /** The team the player runs. */
  team: TMTeam;
  partner: TMTeam;
  draftYear: number;
  send: { players: TMPlayer[]; picks: TMPick[] };
  receive: { players: TMPlayer[]; picks: TMPick[] };
}

/**
 * The plan for starting as `teamKey` with `trade` made, or null when there is
 * nothing to carry: the team is not in the trade, or the two front offices
 * would not both accept it. A rejected deal is never forced into a league.
 */
export function tradeStartPlan(data: TMData, trade: Trade | null, teamKey: string | null): TradeStartPlan | null {
  const team = findTeam(data, teamKey);
  if (!team || !trade) return null;
  const result = evaluateTrade(data, trade);
  if (!result || result.verdict !== 'fair') return null;
  const isA = result.a.team.abbrev === team.abbrev;
  if (!isA && result.b.team.abbrev !== team.abbrev) return null;
  const partner = isA ? result.b.team : result.a.team;
  const mine = isA ? trade.aGives : trade.bGives;
  const theirs = isA ? trade.bGives : trade.aGives;
  const pick = (t: TMTeam, side: typeof mine) => ({
    players: side.players.map((id) => t.players.find((p) => p.id === id)).filter((p): p is TMPlayer => !!p),
    picks: side.picks.map((id) => t.picks.find((p) => p.id === id)).filter((p): p is TMPick => !!p),
  });
  return { team, partner, draftYear: data.draftYear, send: pick(team, mine), receive: pick(partner, theirs) };
}

/** "LB Jordyn Brooks and a 2027 2nd-round pick, #35" */
export function assetList(side: TradeStartPlan['send'], draftYear: number, owner: TMTeam): string {
  const parts = [
    ...side.players.map((p) => `${p.pos} ${p.name}`),
    ...side.picks.map((p) => `the ${pickLabel(p, draftYear, owner)}`),
  ];
  if (parts.length <= 1) return parts[0] ?? 'nothing';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * Makes the plan's trade in the league that is loaded now. Call right after
 * newLeague() for plan.team. The deal was already accepted on the trade
 * machine, so it is applied as a commissioner move: no second AI vote, no cap
 * check and no trade-deadline check (a real-season league usually starts
 * after the deadline).
 */
export function applyTradeInGame(plan: TradeStartPlan): { success: boolean; reason?: string } {
  const state = useGameStore.getState();
  const user = state.teams.find((t) => t.id === state.userTeamId);
  const partner = state.teams.find((t) => t.abbreviation === plan.partner.abbrev);
  if (!user || user.abbreviation !== plan.team.abbrev || !partner) return { success: false, reason: 'The league did not load as expected.' };

  const abbrevOf = new Map(state.teams.map((t) => [t.id, t.abbreviation]));
  const playerIds = (owner: typeof user, players: TMPlayer[]) => {
    const ids = players.map((p) => `player-${p.id}`);
    return ids.every((id) => owner.roster.includes(id)) ? ids : null;
  };
  const pickIds = (owner: typeof user, picks: TMPick[]) => {
    const used = new Set<string>();
    const ids: string[] = [];
    for (const pk of picks) {
      const match = owner.draftPicks.find(
        (g) => !used.has(g.id) && g.year === plan.draftYear && g.round === pk.round && abbrevOf.get(g.originalTeamId) === pk.from,
      );
      if (!match) return null;
      used.add(match.id);
      ids.push(match.id);
    }
    return ids;
  };

  const sendPlayers = playerIds(user, plan.send.players);
  const getPlayers = playerIds(partner, plan.receive.players);
  const sendPicks = pickIds(user, plan.send.picks);
  const getPicks = pickIds(partner, plan.receive.picks);
  if (!sendPlayers || !getPlayers || !sendPicks || !getPicks) {
    return { success: false, reason: 'A player or pick in this trade has moved since the trade was built.' };
  }
  return state.executeTrade(sendPlayers, sendPicks, getPlayers, getPicks, partner.id, true, true);
}
