// Draft-day calls in a real draft: accepting trades the pick and the caller takes
// its man, and a caller that was turned down still takes him at its own pick.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useGameStore } from '@/lib/engine/store';
import { draftCallOffer, generateDraftDayCalls, type DraftCall } from '@/lib/engine/draftCalls';

const root = path.resolve(__dirname, '../../public');
const st = () => useGameStore.getState();

describe('draft-day calls', () => {
  let call: DraftCall;
  let slot = 0;
  let snapshot: ReturnType<typeof st>;

  beforeAll(async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const file = path.join(root, String(url).replace(/^https?:\/\/[^/]+/, '').split('?')[0]);
      return new Response(fs.readFileSync(file, 'utf8'), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    await st().newLeague('', '/rosters/FBGM_NFL_Roster_2026_Updated.json', 'regular', true);
    for (let g = 0; st().phase === 'regular' && g < 30; g++) st().simWeek();
    st().simAllPlayoffGames();
    st().advanceToResigning();
    st().advanceToFreeAgency();
    st().advanceToDraft();
    // The user runs whichever team gets the first call that overpays by enough to
    // fail the normal value check, with other teams picking in between.
    for (let made = 0; made < 60; made++) {
      const state = { ...st(), userTeamId: st().draftOrder[0] };
      for (let seed = 0; seed < 40 && !call; seed++) {
        let n = seed * 0.137;
        const found = generateDraftDayCalls(state, () => (n = (n * 7.31 + 0.113) % 1));
        call = found.find(c => c.valueRatio > 1.06
          && st().draftPickOrder!.indexOf(c.give.pickIds[0]) > made + 2)!;
      }
      if (call) {
        slot = made;
        useGameStore.setState({ userTeamId: state.userTeamId, isSpectator: false });
        break;
      }
      st().simDraftPick();
    }
    snapshot = st();
  }, 600_000);

  const reset = () => useGameStore.setState(snapshot, true);

  it('finds an offer that overpays', () => {
    expect(call).toBeTruthy();
    const o = draftCallOffer(call);
    // Same terms proposed by the user are refused, so acceptance has to waive the value check.
    expect(st().executeTrade([], o.sendPickIds, [], o.receivePickIds, call.fromTeamId).success).toBe(false);
  });

  it('accepting hands over the pick and the caller takes the player', () => {
    reset();
    expect(st().acceptDraftCall(call)).toEqual({ success: true });
    const s = st();
    expect(s.draftResults.at(-1)).toMatchObject({ teamId: call.fromTeamId, playerId: call.targetProspectId, overallPick: slot + 1 });
    const mine = new Set(s.teams.find(t => t.id === s.userTeamId)!.draftPicks.map(pk => pk.id));
    for (const id of call.give.pickIds) expect(mine.has(id)).toBe(true);
    expect(s.draftOrder).toHaveLength(snapshot.draftOrder.length - 1);
    // The user is on the clock again in the caller's old slot.
    const callerSlot = s.draftPickOrder!.indexOf(call.give.pickIds[0]);
    expect(s.draftOrder[callerSlot - slot - 1]).toBe(s.userTeamId);
    expect(s.newsItems.some(n => n.headline.includes(`trade up to #${slot + 1} with`))).toBe(true);
    // Once made, it can't be made again.
    expect(st().acceptDraftCall(call).success).toBe(false);
  });

  it('refuses a counter that asks for much more', () => {
    reset();
    const o = draftCallOffer(call);
    const extra = st().teams.find(t => t.id === call.fromTeamId)!.draftPicks
      .filter(pk => !pk.playerId && pk.round === 1 && !o.receivePickIds.includes(pk.id)).map(pk => pk.id);
    expect(extra.length).toBeGreaterThan(0);
    expect(st().acceptDraftCall(call, { ...o, receivePickIds: [...o.receivePickIds, ...extra] }).success).toBe(false);
    expect(st().draftOrder[0]).toBe(st().userTeamId);
  });

  it('a declined caller takes the player if he reaches its own pick', () => {
    reset();
    st().logDraftCalls([call]);
    st().declineDraftCall(call.id);
    expect(st().draftCallLog).toMatchObject([{ id: call.id, declined: true }]);
    // Everyone before the caller takes somebody else.
    const callerSlot = st().draftPickOrder!.indexOf(call.give.pickIds[0]);
    while (st().draftPickOrder!.length - st().draftOrder.length < callerSlot) {
      const other = st().players.find(p => p.experience === 0 && st().freeAgents.includes(p.id) && p.id !== call.targetProspectId)!;
      st().draftPlayer(other.id);
    }
    st().simDraftPick();
    expect(st().draftResults.at(-1)).toMatchObject({ teamId: call.fromTeamId, playerId: call.targetProspectId });
  });
});
