/**
 * Reading the bracket: what feeds an open slot, who a team could meet there,
 * and a team's road from where it stands to the Finals.
 *
 * Pure functions over the stored bracket (no sim, no React), so the Playoffs
 * page and its tests share one answer to "who plays whom next".
 */

import type { TeamId } from '@bs/core/adapter';
import type { PlayoffBracket, PlayoffSeries } from './types';

export type SeriesSlot = 'A' | 'B';

/** Every series in play order: the play-in, then each round. */
export function allSeries(bracket: PlayoffBracket): PlayoffSeries[] {
  return [...(bracket.playIn ?? []), ...bracket.rounds.flat()];
}

function otherSlot(slot: SeriesSlot): SeriesSlot {
  return slot === 'A' ? 'B' : 'A';
}

function teamIn(series: PlayoffSeries, slot: SeriesSlot): TeamId | null {
  return slot === 'A' ? series.teamA : series.teamB;
}

/** The earlier series whose result fills a slot: its winner, or (only for the
 *  play-in's 8-seed game) its loser. Null for a slot seeded directly.
 *
 *  A slot keeps its letter until both sides are known (only then can the home
 *  team swap to the top), so this is reliable for every OPEN slot. */
export interface SlotFeeder {
  series: PlayoffSeries;
  takes: 'winner' | 'loser';
}

export function slotFeeder(bracket: PlayoffBracket, seriesId: string, slot: SeriesSlot): SlotFeeder | null {
  for (const s of allSeries(bracket)) {
    if (s.next?.seriesId === seriesId && s.next.slot === slot) return { series: s, takes: 'winner' };
    if (s.loserNext?.seriesId === seriesId && s.loserNext.slot === slot) return { series: s, takes: 'loser' };
  }
  return null;
}

/** Someone who could land in a slot: a team, or a play-in seed nobody has won
 *  yet ("the #8 seed"). */
export type SlotCandidate = { teamId: TeamId } | { seed: number };

/** Everyone who could come out of a series as its winner (or loser). */
function outcomeCandidates(bracket: PlayoffBracket, series: PlayoffSeries, takes: 'winner' | 'loser'): SlotCandidate[] {
  if (series.winnerTeamId) {
    const loser = series.winnerTeamId === series.teamA ? series.teamB : series.teamA;
    const id = takes === 'winner' ? series.winnerTeamId : loser;
    return id ? [{ teamId: id }] : [];
  }
  // An undecided play-in game that hands out a seed reads as that seed.
  if (takes === 'winner' && series.feedsSeed != null) return [{ seed: series.feedsSeed }];
  return [...slotCandidates(bracket, series, 'A'), ...slotCandidates(bracket, series, 'B')];
}

/** Who could end up in a slot. A filled slot is just the team in it. */
export function slotCandidates(bracket: PlayoffBracket, series: PlayoffSeries, slot: SeriesSlot): SlotCandidate[] {
  const teamId = teamIn(series, slot);
  if (teamId) return [{ teamId }];
  const feeder = slotFeeder(bracket, series.id, slot);
  return feeder ? outcomeCandidates(bracket, feeder.series, feeder.takes) : [];
}

/** What an OPEN slot is waiting on, for the card itself: the seed it will
 *  carry (play-in slots) and a few words on where the team comes from. Null
 *  when the slot is filled or needs no words (the connector lines say it). */
export function openSlotHint(bracket: PlayoffBracket, series: PlayoffSeries, slot: SeriesSlot): { seed: number | null; text: string } | null {
  if (teamIn(series, slot)) return null;
  const feeder = slotFeeder(bracket, series.id, slot);
  if (!feeder) return null;
  const from = feeder.series;
  if (from.round === 0) {
    // Into the first round: the play-in game that decides this seed.
    if (series.round > 0) return { seed: from.feedsSeed ?? null, text: 'Play-In' };
    // Inside the play-in: the 8-seed game waits on the two games before it.
    const game = from.feedsSeed === 7 ? '7/8' : '9/10';
    return { seed: null, text: `${game} ${feeder.takes}` };
  }
  if (series.round === 4) {
    return { seed: null, text: `${from.conference === 'Eastern' ? 'East' : 'West'} champion` };
  }
  return null;
}

/** Plain words for whoever stands (or will stand) in a slot, for a sentence
 *  like "vs …": "#1 MIN", "GSW or OKC", "the #8 seed", "the East champion". */
export function describeSlot(
  bracket: PlayoffBracket,
  series: PlayoffSeries,
  slot: SeriesSlot,
  abbr: (teamId: TeamId) => string,
): string {
  const teamId = teamIn(series, slot);
  if (teamId) {
    const seed = slot === 'A' ? series.seedA : series.seedB;
    // Conference seeds mean little across conferences, so the Finals drops them.
    return seed != null && series.round !== 4 ? `#${seed} ${abbr(teamId)}` : abbr(teamId);
  }
  const feeder = slotFeeder(bracket, series.id, slot);
  if (!feeder) return 'TBD';
  const from = feeder.series;
  if (feeder.takes === 'loser' && from.teamA && from.teamB && !from.winnerTeamId) {
    return `the ${abbr(from.teamA)}/${abbr(from.teamB)} loser`;
  }
  const names = outcomeCandidates(bracket, from, feeder.takes).map(c =>
    'teamId' in c ? abbr(c.teamId) : `the #${c.seed} seed`,
  );
  if (names.length === 0) return 'TBD';
  if (names.length > 4) {
    // Too many to list: only the Finals looks this far ahead.
    return `the ${from.conference === 'Eastern' ? 'East' : 'West'} champion`;
  }
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

export type PathState = 'won' | 'lost' | 'now' | 'ahead';

export interface PathStep {
  series: PlayoffSeries;
  /** won / lost: decided. now: the series the team is in (its opponent may
   *  still be undecided). ahead: where a win in each step before it leads. */
  state: PathState;
  /** The slot the team holds, or would take, in the series. */
  slot: SeriesSlot;
}

/** A team's road through the bracket, in order: every series it has played,
 *  the one it is in, then the ones a win in each would lead to, ending at the
 *  Finals. Stops at the series that knocked it out (a play-in loss that drops
 *  it into the 8-seed game is not that). Empty when it missed the field. */
export function teamPath(bracket: PlayoffBracket, teamId: TeamId): PathStep[] {
  const all = allSeries(bracket);
  const byId = new Map(all.map(s => [s.id, s]));
  const steps: PathStep[] = [];
  let alive = true;
  for (const s of all) {
    if (s.teamA !== teamId && s.teamB !== teamId) continue;
    const slot: SeriesSlot = s.teamA === teamId ? 'A' : 'B';
    let state: PathState = 'now';
    if (s.winnerTeamId === teamId) state = 'won';
    else if (s.winnerTeamId) {
      state = 'lost';
      if (!s.loserNext) alive = false;
    }
    steps.push({ series: s, state, slot });
  }
  if (steps.length === 0 || !alive) return steps;

  // Ahead: the winner's route out of the series the team stands in.
  let hop = steps[steps.length - 1].series.next;
  for (let guard = 0; hop && guard < 8; guard++) {
    const next = byId.get(hop.seriesId);
    if (!next || steps.some(st => st.series.id === next.id)) break;
    steps.push({ series: next, state: 'ahead', slot: hop.slot });
    hop = next.next;
  }
  return steps;
}

/** Who the team meets (or could meet) at a step of its path. */
export function describeOpponent(
  bracket: PlayoffBracket,
  step: PathStep,
  abbr: (teamId: TeamId) => string,
): string {
  return describeSlot(bracket, step.series, otherSlot(step.slot), abbr);
}
