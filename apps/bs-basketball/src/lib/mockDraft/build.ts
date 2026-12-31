/**
 * Everything the mock draft pages show, built from three inputs: the season
 * odds (records and projected wins), the rosters (needs) and the prospect
 * board. Pure, relative imports only, so the unit tests can run it on the
 * committed odds snapshot.
 */

import { rankCandidates, replayDraft, type MockSetup, type Prospect, type Selection } from './engine';
import {
  buildDraftField,
  draftSlots,
  drawLottery,
  lotteryOutlook,
  projectedLotteryOrder,
  seededRandom,
  type Conference,
  type DraftField,
  type LotteryOutlook,
  type LotteryTeam,
  type PickRestrictions,
} from './lottery';
import { ordinal } from './format';
import { computeNeeds, needLevels, NEED_LABEL, POS_LABEL, type DepthPlayer, type NeedLevels, type NeedsPlayer, type Pos, type TeamNeeds } from './needs';
import { OBLIGATIONS, resolveOwnership, type Obligation, type OwnedPick } from './picks2027';

export const DRAFT_YEAR = 2027;

/**
 * Own picks the consecutive-year rule restricts in 2027: Washington's was No. 1
 * in 2026, and Utah's was No. 5 in 2025 and No. 2 in 2026 (ESPN, 2026-05-28;
 * NBA.com 2025 and 2026 lottery results).
 */
export const RESTRICTIONS_2027: PickRestrictions = { noFirst: ['WAS'], noTopFive: ['UTA'] };

/** Seed of the house mock on the hub and team pages. Its picks have no random part. */
const HOUSE_SEED = 2027;

export interface MockTeam {
  abbrev: string;
  slug: string;
  city: string;
  name: string;
  fullName: string;
  color: string;
  conference: Conference;
  /** Current record, "W-L". */
  record: string;
  projectedWins: number;
  /** Playoff chance in percent. */
  playoffs: number;
}

export interface TeamInput extends MockTeam {
  players: readonly NeedsPlayer[];
}

export interface MockDraftData {
  teams: MockTeam[];
  field: DraftField;
  outlook: LotteryOutlook[];
  /** All 60 picks in the projected order, with owners. */
  projected: OwnedPick[];
  needs: Record<string, TeamNeeds>;
  prospects: Prospect[];
  /** The house mock: one selection per projected pick. */
  house: Selection[];
}

export function buildMockDraft(inputs: readonly TeamInput[], board: readonly Prospect[]): MockDraftData {
  const teams: MockTeam[] = inputs
    .map(t => ({
      abbrev: t.abbrev,
      slug: t.slug,
      city: t.city,
      name: t.name,
      fullName: t.fullName,
      color: t.color,
      conference: t.conference,
      record: t.record,
      projectedWins: t.projectedWins,
      playoffs: t.playoffs,
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
  const field = buildDraftField(inputs, RESTRICTIONS_2027);
  const projected = resolveOwnership(draftSlots(projectedLotteryOrder(field.lottery), field.rest));
  const needs = computeNeeds(inputs);
  const prospects = [...board].sort((a, b) => a.rank - b.rank);
  const house = replayDraft({ order: projected, prospects, needs: needLevels(needs) }, HOUSE_SEED, null, [], 0).selections;
  return { teams, field, outlook: lotteryOutlook(field.lottery), projected, needs, prospects, house };
}

/** The draft order for one simulated lottery drawing. */
export function simulatedOrder(field: DraftField, seed: number): OwnedPick[] {
  return resolveOwnership(draftSlots(drawLottery(field.lottery, seededRandom(seed)), field.rest));
}

// ── Reading the result ───────────────────────────────────────────────────────

export function teamBy(data: MockDraftData, abbrev: string): MockTeam {
  const team = data.teams.find(t => t.abbrev === abbrev);
  if (!team) throw new Error(`Unknown team ${abbrev}`);
  return team;
}

export function prospectBy(data: MockDraftData, id: number): Prospect {
  const p = data.prospects.find(x => x.id === id);
  if (!p) throw new Error(`Unknown prospect ${id}`);
  return p;
}

/**
 * The position each of a team's house picks is explained by. A prospect with two positions is
 * read at the one the roster needs more, and a later pick is read at a position the team has
 * not already addressed in this draft where the prospect has one.
 */
function fitPositions(data: MockDraftData, owner: string): Map<number, { pos: Pos; repeat: boolean }> {
  const needs = data.needs[owner];
  const out = new Map<number, { pos: Pos; repeat: boolean }>();
  if (!needs) return out;
  const used = new Set<Pos>();
  for (const sel of data.house.filter(s => s.owner === owner)) {
    const p = prospectBy(data, sel.prospectId);
    const options = p.pos2 ? [p.pos, p.pos2] : [p.pos];
    const fresh = options.filter(pos => !used.has(pos));
    const pool = fresh.length ? fresh : options;
    const pos = pool.length === 2 && needs.byPos[pool[1]].level * 0.6 > needs.byPos[pool[0]].level ? pool[1] : pool[0];
    out.set(sel.pick, { pos, repeat: fresh.length === 0 });
    used.add(pos);
  }
  return out;
}

/** One or two sentences on why the house mock made a pick, from the board and the roster. */
export function pickReason(data: MockDraftData, sel: Selection): string {
  const p = prospectBy(data, sel.prospectId);
  const team = teamBy(data, sel.owner);
  const taken = new Set(data.house.filter(s => s.pick < sel.pick).map(s => s.prospectId));
  const passed = data.prospects.filter(x => !taken.has(x.id) && x.rank < p.rank);
  const needs = data.needs[sel.owner];

  const board = passed.length === 0
    ? `The top player left on the board (No. ${p.rank}).`
    : `No. ${p.rank} on the board, taken ahead of ${passed.slice(0, 2).map(x => x.name).join(' and ')} for fit.`;
  const fit = fitPositions(data, sel.owner).get(sel.pick);
  if (!needs || !fit) return board;

  const need = needs.byPos[fit.pos];
  const pos = POS_LABEL[fit.pos].toLowerCase();
  const rank = `rank ${ordinal(need.leagueRank)} of ${data.teams.length} at the position`;
  const who = (d: DepthPlayer) => `${d.name} (${d.ovr} overall${d.age >= 32 ? `, age ${d.age}` : ''})`;
  const depth = !need.starter || need.starter.cover
    ? 'the roster lists nobody there'
    : !need.backup || need.backup.cover
      ? `${who(need.starter)} starts there and is the only ${pos} on the roster`
      : `${who(need.starter)} starts there`;
  const why =
    fit.repeat ? `The ${team.name} double up at ${pos}, where they ${rank}.`
    : need.level >= 2 ? `${POS_LABEL[fit.pos]} is a ${NEED_LABEL[need.level].toLowerCase()} for the ${team.name}, who ${rank}: ${depth}.`
    : need.level === 1 ? `The ${team.name} could use depth at ${pos} behind ${need.starter?.name ?? 'their starter'}.`
    : `The ${team.name} are set at ${pos} with ${need.starter?.name ?? 'their starter'}, so this is talent over need.`;
  return `${board} ${why}`;
}

export interface TeamPickView extends OwnedPick {
  /** The house mock's choice at this pick. */
  selection: Prospect;
  /** Players the team would weigh at this pick who are on the board in the house mock, best fit first. */
  targets: Prospect[];
}

export interface TeamDraftView {
  team: MockTeam;
  /** The picks the team makes in the projected order. */
  picks: TeamPickView[];
  /** Its own picks that another team makes in the projected order. */
  sent: OwnedPick[];
  obligations: Obligation[];
  lottery: (LotteryTeam & LotteryOutlook) | null;
  needs: TeamNeeds;
}

const TARGETS_PER_PICK = 5;

export function teamView(data: MockDraftData, slug: string): TeamDraftView | undefined {
  const team = data.teams.find(t => t.slug === slug);
  if (!team) return undefined;
  const levels: NeedLevels = needLevels(data.needs);
  const picks = data.projected
    .filter(p => p.owner === team.abbrev)
    .map(p => {
      const taken = new Set(data.house.filter(s => s.pick < p.pick).map(s => s.prospectId));
      const available = data.prospects.filter(x => !taken.has(x.id));
      const targets = rankCandidates({ pick: p.pick, available, needs: levels[team.abbrev], drafted: [], seed: HOUSE_SEED, noise: 0 }).slice(0, TARGETS_PER_PICK);
      const sel = data.house.find(s => s.pick === p.pick);
      return { ...p, selection: prospectBy(data, sel ? sel.prospectId : targets[0].id), targets };
    });
  const lotteryTeam = data.field.lottery.find(t => t.abbrev === team.abbrev);
  const outlook = data.outlook.find(o => o.abbrev === team.abbrev);
  return {
    team,
    picks,
    sent: data.projected.filter(p => p.original === team.abbrev && p.owner !== team.abbrev),
    obligations: OBLIGATIONS.filter(o => o.teams.includes(team.abbrev)),
    lottery: lotteryTeam && outlook ? { ...lotteryTeam, ...outlook } : null,
    needs: data.needs[team.abbrev],
  };
}

/** What the simulator needs in the browser: no roster detail, no long text beyond the notes. */
export interface SimulatorData {
  teams: MockTeam[];
  field: DraftField;
  needs: NeedLevels;
  prospects: Prospect[];
  /** How many picks each team makes in the projected order. */
  projectedPicks: Record<string, number[]>;
}

export function simulatorData(data: MockDraftData): SimulatorData {
  const projectedPicks: Record<string, number[]> = {};
  for (const p of data.projected) (projectedPicks[p.owner] ??= []).push(p.pick);
  return { teams: data.teams, field: data.field, needs: needLevels(data.needs), prospects: data.prospects, projectedPicks };
}

export function setupFor(sim: SimulatorData, seed: number): MockSetup {
  return { order: simulatedOrder(sim.field, seed), prospects: sim.prospects, needs: sim.needs };
}
