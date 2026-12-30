/**
 * NIL money (docs/college/NEXT-BUILD.md step 18, rules in section 5.5).
 *
 * Every program has one budget a year, set by its prestige. It is split three
 * ways: keeping the players it has, the transfer portal, and the recruiting
 * class. Nothing carries over and nothing lasts more than a season.
 *
 *  - Recruits: the pot behind NIL offers on the recruiting board.
 *  - Keeping players: each winter the good players ask for money. The pot pays
 *    them best first; one who is not paid is far more likely to enter the portal.
 *  - Portal: a transfer costs about one and a half times what the same player
 *    would ask to stay, and a program cannot take one it cannot pay for.
 */
import type { CollegePlayer, LeagueMeta, LeaguePatch, LeagueState, NilSplit, Program } from './types';

export const DEFAULT_SPLIT: NilSplit = { retain: 40, portal: 20, recruits: 40 };
export const SPLIT_STEP = 5;
/** A program's NIL money for a year, in $K: $1M at the bottom, $18M at the top. */
export const nilTotal = (prestige: number) => { const q = Math.max(0, Math.min(1, (prestige - 25) / 70)); return Math.round(1000 + 17000 * q * q); };
/** What a player asks for to stay, in $K a year. Nothing below a 66; about $130K at 70, $650K at 80. (tune) */
export const askOf = (overall: number) => (overall < 66 ? 0 : Math.round((2 * (overall - 62) ** 2) / 5) * 5);
/** What a transfer costs: one and a half times what he would ask to stay. */
export const portalPrice = (overall: number) => Math.round((1.5 * askOf(overall)) / 5) * 5;

/** How a program splits its money. Only the coach's program can differ from the default. */
export const splitOf = (meta: LeagueMeta, programId: string): NilSplit => (programId === meta.userProgramId && meta.nilSplit ? meta.nilSplit : DEFAULT_SPLIT);
export const potOf = (meta: LeagueMeta, program: Pick<Program, 'id' | 'prestige'>, key: keyof NilSplit) => Math.round((nilTotal(program.prestige) * splitOf(meta, program.id)[key]) / 100);

/** Best first: who a program pays out of its pot for keeping players. */
export function payBestFirst(players: CollegePlayer[], pot: number): Map<string, number> {
  const paid = new Map<string, number>();
  let left = pot;
  for (const p of [...players].sort((a, b) => b.ratings.overall - a.ratings.overall || a.id.localeCompare(b.id))) {
    const ask = askOf(p.ratings.overall);
    if (ask > 0 && ask <= left) { paid.set(p.id, ask); left -= ask; }
  }
  return paid;
}

/** The winter asks are open between departures and the portal: that is when the coach decides who to pay. */
export const retentionIsOpen = (meta: LeagueMeta) => meta.phase === 'departures';
/** The split is set once a year, before week 1. */
export const splitIsOpen = (meta: LeagueMeta) => meta.phase === 'preseason' && meta.week === 0;

/** After departures: the coach's staff pays his players best first. He can change it before the portal opens. */
export function defaultRetention(state: LeagueState, staying: CollegePlayer[]): CollegePlayer[] {
  const { meta } = state;
  const program = state.programs.find(p => p.id === meta.userProgramId)!;
  const mine = staying.filter(p => p.teamId === program.id);
  const paid = payBestFirst(mine, potOf(meta, program, 'retain'));
  return mine.filter(p => (p.nil ?? 0) !== (paid.get(p.id) ?? 0)).map(p => ({ ...p, nil: paid.get(p.id) ?? 0 }));
}

export interface NilRow { player: CollegePlayer; ask: number; paid: boolean }
export interface NilView {
  total: number;
  split: NilSplit;
  pots: Record<keyof NilSplit, number>;
  /** Players asking for money, best first. Empty outside the winter. */
  asks: NilRow[];
  /** Players being paid this season, best first. */
  paid: CollegePlayer[];
  retainSpent: number;
  retentionOpen: boolean;
  splitOpen: boolean;
}

export function nilView(state: LeagueState): NilView {
  const { meta } = state;
  const program = state.programs.find(p => p.id === meta.userProgramId)!;
  const split = splitOf(meta, program.id);
  const pots = { retain: potOf(meta, program, 'retain'), portal: potOf(meta, program, 'portal'), recruits: potOf(meta, program, 'recruits') };
  const mine = state.players.filter(p => p.teamId === program.id).sort((a, b) => b.ratings.overall - a.ratings.overall || a.id.localeCompare(b.id));
  const retentionOpen = retentionIsOpen(meta);
  const asks = retentionOpen ? mine.filter(p => askOf(p.ratings.overall) > 0).map(p => ({ player: p, ask: askOf(p.ratings.overall), paid: (p.nil ?? 0) > 0 })) : [];
  const paid = mine.filter(p => (p.nil ?? 0) > 0);
  return { total: nilTotal(program.prestige), split, pots, asks, paid, retainSpent: paid.reduce((n, p) => n + (p.nil ?? 0), 0), retentionOpen, splitOpen: splitIsOpen(meta) };
}

export type NilAction = { type: 'pay' | 'drop'; playerId: string } | { type: 'split'; split: NilSplit };

export function nilAction(state: LeagueState, action: NilAction): { patch: LeaguePatch } | { error: string } {
  const { meta } = state;
  if (action.type === 'split') {
    if (!splitIsOpen(meta)) return { error: 'The split is set for the year. You can change it before week 1 of next season.' };
    const { retain, portal, recruits } = action.split;
    const parts = [retain, portal, recruits];
    if (parts.some(n => !Number.isInteger(n) || n < 0 || n % SPLIT_STEP !== 0) || retain + portal + recruits !== 100) return { error: 'The three shares must add up to 100.' };
    return { patch: { meta: { ...meta, nilSplit: { retain, portal, recruits } } } };
  }
  if (!retentionIsOpen(meta)) return { error: 'Players only ask for money in the winter, after departures and before the portal opens.' };
  const p = state.players.find(x => x.id === action.playerId);
  if (!p || p.teamId !== meta.userProgramId) return { error: 'He is not on your roster.' };
  const ask = askOf(p.ratings.overall);
  if (action.type === 'drop') {
    if (!p.nil) return { error: 'You are not paying him.' };
    return { patch: { players: [{ ...p, nil: 0 }] } };
  }
  if (!ask) return { error: 'He is not asking for anything.' };
  if (p.nil) return { error: 'You are already paying him.' };
  const view = nilView(state);
  const left = view.pots.retain - view.retainSpent;
  if (ask > left) return { error: `He asks for $${ask}K and you have $${Math.max(0, left)}K left for keeping players.` };
  return { patch: { players: [{ ...p, nil: ask }] } };
}
