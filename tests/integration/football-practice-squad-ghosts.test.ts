/**
 * Stuck practice-squad entries can always be cleared.
 *
 * Reported in-game 12/10 (Android, offseason): older players on the practice
 * squad that could not be cut. A practice-squad id whose player had left the
 * team, retired or gone missing was refused by cutFromPracticeSquad ("Player
 * not on your team"), so the row and its slot were permanent.
 *
 * What must hold: Cut clears any id that is on the user's practice squad, a
 * normal cut still sends the player to free agency, ghost ids never count
 * against the 16 slots, and season rollover drops them.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('@bs/core/analytics/track', () => ({ trackEvent: vi.fn() }));
vi.mock('@/lib/engine/gmSync', () => ({ buildGmSyncPayload: () => null, syncGmStats: vi.fn() }));

import { useGameStore } from '@/lib/engine/store';
import { livePracticeSquad } from '@/lib/engine/roster';
import { PRACTICE_SQUAD_LIMIT, type Player, type Team } from '@/types';

const g = () => useGameStore.getState();
const userTeam = (): Team => g().teams.find(t => t.id === g().userTeamId)!;
const setPs = (ids: string[]) => useGameStore.setState({
  teams: g().teams.map(t => (t.id === g().userTeamId ? { ...t, practiceSquad: ids } : t)),
});
const patchPlayer = (id: string, patch: Partial<Player>) => useGameStore.setState({
  players: g().players.map(p => (p.id === id ? { ...p, ...patch } : p)),
});

describe('practice squad ghost entries', () => {
  it('livePracticeSquad keeps only live players on the team', () => {
    const team = { id: 'T', practiceSquad: ['a', 'b', 'c', 'd'] } as unknown as Team;
    const players = [
      { id: 'a', teamId: 'T', retired: false },
      { id: 'b', teamId: null, retired: false },
      { id: 'c', teamId: 'T', retired: true },
    ] as unknown as Player[];
    expect(livePracticeSquad(team, players)).toEqual(['a']);
    const clean = { id: 'T', practiceSquad: ['a'] } as unknown as Team;
    expect(livePracticeSquad(clean, players)).toBe(clean.practiceSquad);
  });

  it('cuts a normal practice-squad player to free agency', async () => {
    await g().newLeague('');
    const fa = g().players.find(p => p.teamId === null && !p.retired && g().freeAgents.includes(p.id) && p.ratings.overall <= 70 && p.experience <= 2)!;
    expect(g().signToPracticeSquad(fa.id)).toBe('');
    expect(userTeam().practiceSquad).toContain(fa.id);
    expect(g().cutFromPracticeSquad(fa.id)).toBe('');
    expect(userTeam().practiceSquad).not.toContain(fa.id);
    expect(g().players.find(p => p.id === fa.id)!.teamId).toBeNull();
    expect(g().freeAgents).toContain(fa.id);
  });

  it('clears entries whose player left the team, retired or is missing', async () => {
    await g().newLeague('');
    const other = g().teams.find(t => t.id !== g().userTeamId)!;
    const elsewhere = g().players.find(p => p.teamId === other.id)!;
    const mine = g().players.filter(p => p.teamId === g().userTeamId);
    const retired = mine[mine.length - 1];
    const unsigned = mine[mine.length - 2];
    patchPlayer(retired.id, { retired: true, teamId: null });
    patchPlayer(unsigned.id, { teamId: null });
    useGameStore.setState({ freeAgents: g().freeAgents.filter(id => id !== unsigned.id) });
    setPs([elsewhere.id, retired.id, unsigned.id, 'no-such-player']);

    for (const id of [elsewhere.id, retired.id, unsigned.id, 'no-such-player']) {
      expect(g().cutFromPracticeSquad(id)).toBe('');
    }
    expect(userTeam().practiceSquad).toEqual([]);
    // The other team's player is untouched; the unsigned one is findable again.
    expect(g().players.find(p => p.id === elsewhere.id)!.teamId).toBe(other.id);
    expect(g().freeAgents).not.toContain(elsewhere.id);
    expect(g().freeAgents).not.toContain(retired.id);
    expect(g().freeAgents).toContain(unsigned.id);
    // Not on the practice squad at all: still refused.
    expect(g().cutFromPracticeSquad(elsewhere.id)).not.toBe('');
  });

  it('ghost ids do not use up practice-squad slots', async () => {
    await g().newLeague('');
    setPs(Array.from({ length: PRACTICE_SQUAD_LIMIT }, (_, i) => `ghost-${i}`));
    const fa = g().players.find(p => p.teamId === null && !p.retired && g().freeAgents.includes(p.id) && p.ratings.overall <= 70 && p.experience <= 2)!;
    expect(g().signToPracticeSquad(fa.id)).toBe('');
    expect(userTeam().practiceSquad).toEqual([fa.id]);
  });

  it('season rollover drops ghost ids and keeps real practice-squad players', async () => {
    await g().newLeague('');
    const fa = g().players.find(p => p.teamId === null && !p.retired && g().freeAgents.includes(p.id) && p.ratings.overall <= 70 && p.experience <= 2 && p.age <= 24)!;
    expect(g().signToPracticeSquad(fa.id)).toBe('');
    const other = g().teams.find(t => t.id !== g().userTeamId)!;
    const elsewhere = g().players.find(p => p.teamId === other.id && p.age <= 26 && p.contract.yearsLeft >= 3)!;
    setPs([...(userTeam().practiceSquad ?? []), elsewhere.id, 'no-such-player']);

    g().advanceToFreeAgency();
    g().advanceToDraft();
    g().simToEndDraft({ skipAdvance: true });
    g().startNewSeason();

    const ps = userTeam().practiceSquad ?? [];
    expect(ps).not.toContain(elsewhere.id);
    expect(ps).not.toContain('no-such-player');
    expect(ps).toContain(fa.id);
  });
});
