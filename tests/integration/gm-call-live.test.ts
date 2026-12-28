/**
 * GPT-Live on the admin test page: the session config the route posts, and
 * reading a tool call out of GPT-Live's wrapped backend events.
 */
import { describe, expect, it } from 'vitest';
import { buildLiveSession, isLiveModel, LIVE_MODEL, LIVE_VOICES } from '@/lib/gmCall/liveSpike';
import { liveFunctionCall } from '@/lib/gmCall/liveClient';
import { GM_ASSETS, USER_ASSETS } from '@/lib/gmCall/spike';

describe('GPT-Live spike', () => {
  it('builds a session with the voice prompt, a greeting, and set_offer on the backend model', () => {
    const s = buildLiveSession('cinder', 'low');
    expect(s.model).toBe(LIVE_MODEL);
    expect(isLiveModel(s.model)).toBe(true);
    expect(isLiveModel('gpt-realtime-2.1')).toBe(false);
    expect(s.audio.output.voice).toBe('cinder');
    expect(s.speech_eagerness).toBe('low');
    expect(s.input[0]).toMatchObject({ role: 'developer' });
    expect(s.delegation.type).toBe('responses');
    expect(s.delegation.responses.tools.map(t => t.name)).toEqual(['set_offer']);
    expect(s.delegation.responses.parallel_tool_calls).toBe(false);
    expect(LIVE_VOICES).toContain('meridian');
  });

  it('keeps ids with the backend model and out of the voice prompt', () => {
    const s = buildLiveSession('meridian', 'medium');
    for (const a of [...GM_ASSETS, ...USER_ASSETS]) {
      expect(s.delegation.responses.instructions).toContain(`(id: ${a.id})`);
      expect(s.instructions).not.toContain(a.id);
      expect(s.instructions).toContain(a.label);
    }
    expect(s.instructions).toContain('Delegation policy:');
    expect(s.instructions).toMatch(/never claim to be, imitate or sound like any real person/);
    // The canned point values never reach either model.
    expect(JSON.stringify(s)).not.toMatch(/points/);
  });

  it('reads a finished function call out of a response.event envelope, and nothing else', () => {
    const call = { type: 'function_call', call_id: 'call_1', name: 'set_offer', arguments: '{"send_player_ids":[]}' };
    expect(liveFunctionCall({ type: 'response.event', delegation_id: 'd1', event: { type: 'response.output_item.done', item: call } }))
      .toEqual({ call_id: 'call_1', name: 'set_offer', arguments: '{"send_player_ids":[]}' });
    expect(liveFunctionCall({ type: 'response.event', event: { type: 'response.function_call_arguments.done', arguments: '{}' } })).toBeNull();
    expect(liveFunctionCall({ type: 'response.event', event: { type: 'response.output_item.done', item: { type: 'message' } } })).toBeNull();
    expect(liveFunctionCall({ type: 'response.output_item.done', item: call })).toBeNull();
  });
});
