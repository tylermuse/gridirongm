/**
 * Big Moments for BS Hoops: how many cards one sim action may show.
 *
 * An 82-game season is long, so the regular season is rationed:
 *   - never more than one moment from the same day,
 *   - one card for a one-day sim, three for a multi-day one ("Sim Week"),
 *   - one card for a long sim (to the All-Star break, to the deadline, the
 *     rest of the season): the moment itself when there was only one, else a
 *     summary listing the milestones reached.
 * Only the highest clinch from one action is news: a team that clinched a
 * playoff spot and then the top seed in the same sim hears about the top seed.
 *
 * Playoff moments (series wins, the title) are never dropped or folded.
 *
 * Pure. Returns the cards in the order to show them.
 */

import type { ClinchLevel, HoopsMoment, SimScope } from './types';

export const MAX_CARDS: Record<SimScope, number> = { day: 1, week: 3, long: 1 };

const CLINCH_RANK: Record<ClinchLevel, number> = { playIn: 1, playoff: 2, topSeed: 3 };

/** Which regular-season moment wins a shared day or a cut: any clinch, then the longest streak. */
function weight(m: HoopsMoment): number {
  if (m.kind === 'clinch') return 1000 + CLINCH_RANK[m.clinchLevel ?? 'playIn'];
  return m.streak ?? 0;
}

function byDay(a: HoopsMoment, b: HoopsMoment): number {
  return a.day - b.day;
}

/** One card standing in for several regular-season moments from a long sim. */
export function summaryCard(moments: HoopsMoment[]): HoopsMoment {
  const last = moments[moments.length - 1];
  return {
    id: `summary-${last.season}-d${last.day}`,
    kind: 'summary',
    season: last.season,
    day: last.day,
    playoff: false,
    teamId: last.teamId,
    label: 'Milestones',
    headline: 'WHILE YOU WERE SIMMING',
    detail: 'Milestones your team reached in that stretch:',
    short: 'Season milestones',
    lines: moments.map(m => m.short),
    confetti: moments.some(m => m.confetti),
  };
}

export function limitMoments(moments: HoopsMoment[], scope: SimScope): HoopsMoment[] {
  const playoff = moments.filter(m => m.playoff).sort(byDay);
  let regular = moments.filter(m => !m.playoff);

  // Only the highest clinch.
  const clinches = regular.filter(m => m.kind === 'clinch');
  const topClinch = clinches.reduce<HoopsMoment | null>((best, m) => (!best || weight(m) > weight(best) ? m : best), null);
  regular = regular.filter(m => m.kind !== 'clinch' || m === topClinch);

  if (scope === 'long') {
    // The best streak reached, not each step on the way, next to the clinch.
    const streaks = regular.filter(m => m.kind === 'streak');
    const best = streaks.reduce<HoopsMoment | null>((top, m) => (!top || weight(m) > weight(top) ? m : top), null);
    regular = regular.filter(m => m.kind !== 'streak' || m === best).sort(byDay);
    if (regular.length > 1) regular = [summaryCard(regular)];
  } else {
    // One per day, then the biggest few, shown in the order they happened.
    const perDay = new Map<number, HoopsMoment>();
    for (const m of regular) {
      const held = perDay.get(m.day);
      if (!held || weight(m) > weight(held)) perDay.set(m.day, m);
    }
    regular = [...perDay.values()]
      .sort((a, b) => weight(b) - weight(a) || a.day - b.day)
      .slice(0, MAX_CARDS[scope])
      .sort(byDay);
  }

  return [...regular, ...playoff];
}
