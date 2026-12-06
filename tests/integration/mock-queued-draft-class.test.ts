import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useGameStore } from '@/lib/engine/store';
import { encodeShareQuery, replayDraft, type MockDraftData } from '@/lib/mockDraft/engine';
import { matchQueuedProspects, mockPlayPlan, MOCK_PLAY_ROSTER_URL } from '@/lib/mockDraft/playInGame';

vi.stubGlobal('fetch', async (url: string) => {
  const file = path.resolve(__dirname, '../../public', url.split('?')[0].replace(/^\//, ''));
  const body = fs.readFileSync(file, 'utf8');
  return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body } as Response;
});

const data: MockDraftData = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../public/mock/nfl-2027.json'), 'utf8'));

/**
 * "Play the season with this class" end to end: a real-2026 LV league with an
 * 8-pick mock class queued, simmed through the 2027 draft. Every LV pick made
 * automatically must be the first queued prospect still on the board.
 * ~3 s. Local Node 25: NODE_OPTIONS=--no-experimental-webstorage.
 */
describe('queued mock class through a real season', () => {
  it('takes the first queued prospect still available at each LV pick', async () => {
    const lv = data.teams.find((t) => t.abbrev === 'LV')!;
    const settings = { seed: 99, rounds: 7 as const, userTids: [lv.tid] };
    const userPicks: number[] = [];
    for (;;) {
      const r = replayDraft(data, settings, userPicks);
      if (r.complete) break;
      userPicks.push(r.available[0].pid);
    }
    const plan = mockPlayPlan(data, encodeShareQuery(data, settings, userPicks))!;
    expect(plan.team.abbrev).toBe('LV');
    expect(plan.prospects).toHaveLength(data.order.filter((o) => o.tid === lv.tid).length);

    const s = useGameStore.getState();
    await s.newLeague('LV', MOCK_PLAY_ROSTER_URL, 'regular', false, { entry: 'mock_draft' });
    let st = useGameStore.getState();
    expect(st.teams.find((t) => t.id === st.userTeamId)?.abbreviation).toBe('LV');
    const { playerIds, misses } = matchQueuedProspects(plan.prospects, st.players, plan.draftYear);
    expect(misses).toHaveLength(0);
    st.setQueuedDraftClass({ draftYear: plan.draftYear, playerIds, source: 'mock' });

    for (let g = 0; useGameStore.getState().phase === 'regular' && g < 30; g++) useGameStore.getState().simWeek();
    st = useGameStore.getState();
    if (st.phase === 'playoffs') { st.simAllPlayoffGames(); useGameStore.getState().advanceToResigning(); }
    if (useGameStore.getState().phase === 'resigning') useGameStore.getState().advanceToFreeAgency();
    if (useGameStore.getState().phase === 'freeAgency') useGameStore.getState().advanceToDraft();
    st = useGameStore.getState();
    expect(st.phase).toBe('draft');
    expect(st.currentDraftYear).toBe(plan.draftYear);
    expect(st.queuedDraftClass?.playerIds).toEqual(playerIds);

    useGameStore.getState().simToEndDraft({ skipAdvance: true });
    st = useGameStore.getState();
    const results = [...st.draftResults].sort((a, b) => a.overallPick - b.overallPick);
    const taken = new Set<string>();
    let checked = 0;
    for (const r of results) {
      if (r.teamId === st.userTeamId) {
        const expected = playerIds.find((id) => !taken.has(id));
        if (expected) {
          expect(r.playerId).toBe(expected);
          checked++;
        }
      }
      taken.add(r.playerId);
    }
    expect(checked).toBeGreaterThan(0);
  }, 600_000);
});
