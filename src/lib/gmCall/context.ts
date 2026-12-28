/**
 * The facts a GM may talk about on a call (spec §5.2): both teams' tradeable
 * players and picks, the AI team's needs, record, strategy and cap room, and
 * whether trades are open. Compact, because the model re-reads it every turn,
 * and free of trade values: the GM talks like a GM, not a spreadsheet.
 */
import type { DraftPick, Player, Team } from '@/types';
import { POSITIONS, type Position } from '@/types';
import { isDraftPickSpent } from '@/lib/engine/draftPicks';
import { evaluateTradeOffer, positionalNeedMultiplier, type TradeEvalState } from '@/lib/engine/tradeEvaluator';
import { getTeamStrategy, type TeamStrategy } from '@/lib/engine/teamStrategy';

export interface PacketPlayer {
  id: string;
  name: string;
  position: Position;
  age: number;
  overall: number;
  /** $M per year, one decimal. */
  salary: number;
  yearsLeft: number;
}

export interface PacketPick {
  id: string;
  /** e.g. "2027 1st round (via DAL)". */
  label: string;
}

export interface PacketTeam {
  id: string;
  /** e.g. "Atlanta Falcons". */
  name: string;
  record: string;
  /** Cap room in $M (negative when over the cap). */
  capRoom: number;
  players: PacketPlayer[];
  picks: PacketPick[];
}

export interface CallContext {
  user: PacketTeam;
  ai: PacketTeam & {
    strategy: TeamStrategy;
    /** Positions the AI team is thin at, most needed first. */
    needs: Position[];
    /** Positions the AI team is stacked at. */
    surpluses: Position[];
  };
  tradeWindow: { open: boolean; reason?: string };
}

const NEED_AT = 1.1;
const SURPLUS_AT = 0.92;

const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);
const round1 = (x: number) => Math.round(x * 10) / 10;

function pickLabel(pick: DraftPick, teams: Team[]): string {
  const base = `${pick.year} ${ordinal(pick.round)} round`;
  if (pick.originalTeamId === pick.ownerTeamId) return base;
  const from = teams.find(t => t.id === pick.originalTeamId);
  // Read aloud by the GM: the team's name, not its letters.
  return `${base} (from the ${from?.name ?? 'other team'})`;
}

function packetTeam(state: TradeEvalState, team: Team): PacketTeam {
  const players = state.players
    .filter(p => p.teamId === team.id && !p.retired)
    .sort((a, b) => b.ratings.overall - a.ratings.overall)
    .map((p: Player): PacketPlayer => ({
      id: p.id,
      name: `${p.firstName} ${p.lastName}`,
      position: p.position,
      age: p.age,
      overall: p.ratings.overall,
      salary: round1(p.contract.salary),
      yearsLeft: p.contract.yearsLeft,
    }));
  const picks = team.draftPicks
    .filter(pk => !isDraftPickSpent(pk, state))
    .sort((a, b) => a.year - b.year || a.round - b.round)
    .map(pk => ({ id: pk.id, label: pickLabel(pk, state.teams) }));
  return {
    id: team.id,
    name: `${team.city} ${team.name}`,
    record: `${team.record.wins}-${team.record.losses}${team.record.ties ? `-${team.record.ties}` : ''}`,
    capRoom: round1(team.salaryCap - team.totalPayroll),
    players,
    picks,
  };
}

/** Builds the packet for a call with `counterpartTeamId`. Null if either team is missing. */
export function buildCallContext(state: TradeEvalState, counterpartTeamId: string): CallContext | null {
  const userTeam = state.teams.find(t => t.id === state.userTeamId);
  const aiTeam = state.teams.find(t => t.id === counterpartTeamId);
  if (!userTeam || !aiTeam || userTeam.id === aiTeam.id) return null;

  const playersById = new Map(state.players.map(p => [p.id, p]));
  const byNeed = POSITIONS
    .map(pos => ({ pos, m: positionalNeedMultiplier(aiTeam, pos, state.teams, playersById) }))
    .sort((a, b) => b.m - a.m);
  const ai = packetTeam(state, aiTeam);
  const aiAges = state.players.filter(p => p.teamId === aiTeam.id && !p.retired);

  // An empty offer fails only on the checks that close the window for everything.
  const probe = evaluateTradeOffer(state, {
    counterpartTeamId, sendPlayerIds: [], sendPickIds: [], receivePlayerIds: [], receivePickIds: [],
  });
  const closed = probe.blocker === 'deadline' || probe.blocker === 'playoffs';

  return {
    user: packetTeam(state, userTeam),
    ai: {
      ...ai,
      strategy: getTeamStrategy(aiTeam, aiAges),
      needs: byNeed.filter(x => x.m >= NEED_AT).map(x => x.pos),
      surpluses: byNeed.filter(x => x.m <= SURPLUS_AT).map(x => x.pos).reverse(),
    },
    tradeWindow: closed ? { open: false, reason: probe.reason } : { open: true },
  };
}
