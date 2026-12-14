import { describe, it, expect, beforeEach } from 'vitest';
import {
  enrollSeasonSignup,
  markSeasonSignupModalShown,
  noteSeasonCompletedForSignup,
  pendingSeasonSignupModal,
  seasonSignupArm,
} from '@/lib/seasonSignup';
import { markDeviceSignedIn } from '@/lib/guestBackup';
import { possessive, seasonFacts } from '@/components/game/GuestBackupPrompt';
import type { SeasonSummary } from '@/types';

describe('season-end sign-up test', () => {
  beforeEach(() => localStorage.clear());

  it('assigns a guest an arm once and keeps it', () => {
    expect(seasonSignupArm()).toBeNull();
    expect(enrollSeasonSignup({ everSignedIn: false, random: () => 0.1 })).toBe('modal');
    expect(enrollSeasonSignup({ everSignedIn: false, random: () => 0.9 })).toBe('modal');
    expect(seasonSignupArm()).toBe('modal');
  });

  it('splits about 50/50', () => {
    expect(enrollSeasonSignup({ everSignedIn: false, random: () => 0.5 })).toBe('banner');
  });

  it('never enrols a device that has been signed in', () => {
    markDeviceSignedIn();
    expect(noteSeasonCompletedForSignup(2026, () => 0.1)).toBeNull();
    expect(seasonSignupArm()).toBeNull();
    expect(pendingSeasonSignupModal()).toBeNull();
  });

  it('queues the modal once per season in the modal arm', () => {
    expect(noteSeasonCompletedForSignup(2026, () => 0.1)).toBe('modal');
    expect(pendingSeasonSignupModal()).toBe(2026);
    markSeasonSignupModalShown(2026);
    expect(pendingSeasonSignupModal()).toBeNull();
    noteSeasonCompletedForSignup(2027);
    expect(pendingSeasonSignupModal()).toBe(2027);
  });

  it('never queues a modal in the banner arm', () => {
    expect(noteSeasonCompletedForSignup(2026, () => 0.9)).toBe('banner');
    expect(pendingSeasonSignupModal()).toBeNull();
  });
});

describe('seasonFacts', () => {
  const summary = {
    season: 2026,
    userTeamId: 't1',
    userRecord: { wins: 12, losses: 5 },
    userPlayoffResult: 'champion',
    awards: [{ award: 'MVP', playerId: 'p1', teamId: 't1' }],
  } as unknown as SeasonSummary;

  it('lists record, playoff result and an award', () => {
    expect(seasonFacts(summary, [{ id: 'p1', firstName: 'Sam', lastName: 'Lee', position: 'QB' }]))
      .toEqual(['12-5 record', 'Won the Championship', 'QB Sam Lee: MVP']);
  });

  it('skips what it cannot read', () => {
    expect(seasonFacts(undefined, [])).toEqual([]);
    expect(seasonFacts({ ...summary, awards: [] }, [])).toEqual(['12-5 record', 'Won the Championship']);
  });
});

describe('possessive', () => {
  it('handles team names ending in s', () => {
    expect(possessive('Dallas Wranglers')).toBe("Dallas Wranglers'");
    expect(possessive('Miami Heat')).toBe("Miami Heat's");
  });
});
