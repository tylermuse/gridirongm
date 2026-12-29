/** The Premium offer at a high point: what counts, and how often it may show. */
import { describe, it, expect } from 'vitest';
import { highPointInRun, highPointOffer, mayShow, seasonCompleted, COOLDOWN_DAYS } from '@/lib/upgradeMoments';
import type { MomentCard } from '@/lib/engine/momentQueue';
import type { Moment } from '@/lib/engine/moments';

const m = (kind: Moment['kind'], extra: Partial<Moment> = {}): Moment => ({
  id: `${kind}:1`, kind, size: 'big', tone: 'win', season: 2027, week: 10, headline: '', detail: '', also: [], ...extra,
});
const card = (moment: Moment): MomentCard => ({ type: 'moment', moment });
const DAY = 86_400_000;

describe('highPointInRun', () => {
  it('prefers a title over a clinch, and finds a clinch folded into "also"', () => {
    expect(highPointInRun([card(m('clinch')), card(m('champion'))])).toEqual({ source: 'moment_champion', season: 2027 });
    expect(highPointInRun([card(m('upset')), { type: 'also', moments: [m('clinch')] }])).toEqual({ source: 'moment_clinch', season: 2027 });
  });
  it('ignores ordinary wins and a replayed title', () => {
    expect(highPointInRun([card(m('upset')), card(m('streak'))])).toBeNull();
    expect(highPointInRun([card(m('champion', { replay: true }))])).toBeNull();
  });
});

describe('mayShow', () => {
  it('shows once per trigger and then waits out the cooldown', () => {
    const now = 100 * DAY;
    expect(mayShow(null, 'moment_clinch:2027', now)).toBe(true);
    const seen = { last: now, keys: ['moment_clinch:2027'] };
    expect(mayShow(seen, 'moment_clinch:2027', now + 30 * DAY)).toBe(false);
    expect(mayShow(seen, 'moment_champion:2027', now + DAY)).toBe(false);
    expect(mayShow(seen, 'moment_champion:2027', now + COOLDOWN_DAYS * DAY)).toBe(true);
  });
});

describe('seasonCompleted', () => {
  const base = { season: 2027, userTeamId: 't1', schedule: [1] };
  it('is a rollover under the same team', () => {
    expect(seasonCompleted(base, { ...base, season: 2028 })).toBe(true);
  });
  it('is not a new or loaded league', () => {
    expect(seasonCompleted({ season: 2027, userTeamId: null, schedule: [] }, { ...base, season: 2028 })).toBe(false);
    expect(seasonCompleted(base, { ...base, season: 2028, userTeamId: 't2' })).toBe(false);
    expect(seasonCompleted(base, { ...base, season: 2031 })).toBe(false);
  });
});

describe('highPointOffer', () => {
  const now = 100 * DAY;
  const guest = { everSignedIn: false, dismissals: 0, snoozeUntil: 0 };
  it('sells Premium to signed-in free players at every high point', () => {
    for (const s of ['moment_champion', 'moment_clinch', 'season_complete'] as const) {
      expect(highPointOffer(s, true, { ...guest, everSignedIn: true, dismissals: 3 }, now)).toBe('premium');
    }
  });
  it('offers guests a free account, but leaves season end to the sign-up test', () => {
    expect(highPointOffer('moment_champion', false, guest, now)).toBe('account');
    expect(highPointOffer('moment_clinch', false, guest, now)).toBe('account');
    expect(highPointOffer('season_complete', false, guest, now)).toBeNull();
  });
  it('leaves alone a guest who said no, or who already has an account', () => {
    expect(highPointOffer('moment_clinch', false, { ...guest, snoozeUntil: now + DAY }, now)).toBeNull();
    expect(highPointOffer('moment_clinch', false, { ...guest, snoozeUntil: now - DAY, dismissals: 1 }, now)).toBe('account');
    expect(highPointOffer('moment_clinch', false, { ...guest, dismissals: 3 }, now)).toBeNull();
    expect(highPointOffer('moment_clinch', false, { ...guest, everSignedIn: true }, now)).toBeNull();
  });
});
