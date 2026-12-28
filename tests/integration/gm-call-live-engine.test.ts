/**
 * GPT-Live as the players' spoken call: the two prompts, the voice mapping,
 * and reading caller turns off a transcript that has no turn events.
 */
import { describe, expect, it } from 'vitest';
import type { CallContext } from '@/lib/gmCall/context';
import type { GmPersona } from '@/lib/gmCall/persona';
import { GM_VOICES } from '@/lib/gmCall/constants';
import {
  LIVE_QUIET_MS,
  LiveTurnTracker,
  buildLiveBackendInstructions,
  buildLiveCallSession,
  buildLiveVoiceInstructions,
  liveGreeting,
  liveVoiceFor,
  tidyTranscript,
} from '@/lib/gmCall/live';

const persona: GmPersona = {
  teamId: 'team-1', name: 'Vern Prendergast', archetype: 'rebuilding_realist', archetypeLabel: 'rebuilding realist',
  style: 'Dry and patient.', startingPatience: 3, voice: 'cedar', strategy: 'Rebuilding',
};
const context: CallContext = {
  user: {
    id: 'team-3', name: 'Buffalo Bills', record: '10-1', capRoom: -39.4,
    players: [{ id: 'p-user-1', name: 'Josh Allen', position: 'QB', age: 29, overall: 92, salary: 55, yearsLeft: 5 }],
    picks: [{ id: 'k-user-1', label: '2027 1st round' }],
  },
  ai: {
    id: 'team-1', name: 'Atlanta Falcons', record: '3-8', capRoom: -2.3,
    players: [{ id: 'p-ai-1', name: 'Kyle Pitts', position: 'TE', age: 25, overall: 69, salary: 18, yearsLeft: 3 }],
    picks: [{ id: 'k-ai-1', label: '2027 2nd round' }],
    strategy: 'Rebuilding', needs: ['DL', 'S'], surpluses: ['RB'],
  },
  tradeWindow: { open: true },
};
const offer = { counterpartTeamId: 'team-1', sendPlayerIds: [], sendPickIds: ['k-user-1'], receivePlayerIds: ['p-ai-1'], receivePickIds: [] };
const call = { persona, context, openingOffer: offer, direction: 'outgoing' as const };
const IDS = ['p-user-1', 'k-user-1', 'p-ai-1', 'k-ai-1'];

describe('GPT-Live call: the two prompts', () => {
  it('gives the voice the GM and the names, and never an id or an abbreviation to read out', () => {
    const voice = buildLiveVoiceInstructions(call);
    expect(voice).toContain('Vern Prendergast');
    expect(voice).toContain('Dry and patient.');
    expect(voice).toContain('Kyle Pitts, tight end');
    expect(voice).toContain('Josh Allen, quarterback');
    expect(voice).toContain('The caller sends 2027 1st round for Kyle Pitts.');
    for (const id of IDS) expect(voice).not.toContain(id);
    expect(voice).not.toMatch(/\b(QB|RB|WR|TE|OL|DL|LB|CB|OVR)\b/);
    expect(voice).not.toMatch(/\$\d/);
    expect(voice).not.toContain('10-1');
    expect(voice).toContain('Delegation policy:');
  });

  it('gives the front office every id and the four tools', () => {
    const backend = buildLiveBackendInstructions(call);
    for (const id of IDS) expect(backend).toContain(`(id: ${id})`);
    for (const tool of ['set_offer', 'get_counter', 'request_confirmation', 'end_call']) expect(backend).toContain(tool);
    const session = buildLiveCallSession(call);
    expect(session.model).toBe('gpt-live-1.2');
    expect(session.delegation.responses.tools.map(t => t.name)).toEqual(['set_offer', 'get_counter', 'request_confirmation', 'end_call']);
    expect(session.delegation.responses.parallel_tool_calls).toBe(false);
    expect(session.input[0]).toMatchObject({ role: 'developer' });
    expect(buildLiveCallSession(call, { voice: 'gpt-live-2', backend: 'gpt-x' })).toMatchObject({ model: 'gpt-live-2', delegation: { responses: { model: 'gpt-x' } } });
  });

  it('has the GM pitch first on an incoming call, and tells both models the proposal is already on the table', () => {
    const incoming = { ...call, direction: 'incoming' as const };
    expect(liveGreeting(call)).toContain('Pick up now');
    expect(liveGreeting(incoming)).toContain('pitch your proposal');
    expect(buildLiveVoiceInstructions(incoming)).toContain('YOUR PROPOSAL, ALREADY ON THE TABLE');
    expect(buildLiveVoiceInstructions(incoming)).toContain('You called the general manager of the Buffalo Bills');
    expect(buildLiveBackendInstructions(incoming)).toContain('it needs no set_offer');
    // Incoming with no offer to pitch is treated as an ordinary call.
    expect(liveGreeting({ ...incoming, openingOffer: null })).toContain('Pick up now');
  });

  it('says so when trades are closed', () => {
    const closed = { ...call, context: { ...context, tradeWindow: { open: false, reason: 'the deadline has passed' } } };
    expect(buildLiveVoiceInstructions(closed)).toContain('TRADES ARE CLOSED RIGHT NOW (the deadline has passed)');
  });

  it('keeps a man\'s or a woman\'s voice across engines, and maps every voice a GM could carry', () => {
    expect(liveVoiceFor('cedar')).toBe('meridian');
    expect(liveVoiceFor('ash')).toBe('cinder');
    expect(liveVoiceFor('marin')).toBe('gleam');
    expect(liveVoiceFor('coral')).toBe('delta');
    for (const v of GM_VOICES) expect(['meridian', 'cinder', 'gleam', 'delta']).toContain(liveVoiceFor(v));
  });
});

describe('GPT-Live call: caller turns read off the transcript', () => {
  it('finishes a turn once the GM\'s reply has gone quiet', () => {
    const t = new LiveTurnTracker();
    expect(t.onCaller('What do you think ')).toBeNull();
    expect(t.onCaller('about the weather today?')).toBeNull();
    t.onGm('Ha. Let us stick to the trade, alright?', 1_000);
    expect(t.poll(1_000 + LIVE_QUIET_MS - 1)).toBeNull();
    expect(t.poll(1_000 + LIVE_QUIET_MS)).toEqual({ transcript: 'What do you think about the weather today?', usedTradeTool: false });
    // Nothing is pending afterwards.
    expect(t.poll(99_000)).toBeNull();
  });

  it('does not end the caller\'s turn on a short "mm-hm" from the GM', () => {
    const t = new LiveTurnTracker();
    t.onCaller('I would give you Josh Allen ');
    t.onGm('Mm-hm.', 500);
    expect(t.poll(500 + LIVE_QUIET_MS * 2)).toBeNull();
    expect(t.onCaller('and my first for Kyle Pitts.')).toBeNull();
    t.onGm('Alright, that is a real offer.', 4_000);
    expect(t.poll(4_000 + LIVE_QUIET_MS)?.transcript).toBe('I would give you Josh Allen and my first for Kyle Pitts.');
  });

  it('waits for the front office, and marks a turn that ran a trade tool', () => {
    const t = new LiveTurnTracker();
    t.onCaller('My first for Pitts.');
    t.onGm('One sec, let me look at that.', 1_000);
    t.setBusy(true);
    t.onTradeTool();
    expect(t.poll(1_000 + LIVE_QUIET_MS * 3)).toBeNull();
    t.setBusy(false);
    t.onGm('Yeah, we would do that.', 9_000);
    expect(t.poll(9_000 + LIVE_QUIET_MS)).toEqual({ transcript: 'My first for Pitts.', usedTradeTool: true });
  });

  it('hands back the previous turn when the caller speaks again before the timer saw it, and ignores the GM\'s pickup line', () => {
    const t = new LiveTurnTracker();
    t.onGm('Vern Prendergast, Falcons.', 100);
    expect(t.poll(100 + LIVE_QUIET_MS)).toBeNull();
    t.onCaller('Hey Vern.');
    t.onGm('Hey. What have you got for me?', 2_000);
    expect(t.onCaller('My first for Pitts.')).toEqual({ transcript: 'Hey Vern.', usedTradeTool: false });
    // A trade tool only counts for the turn it ran in.
    t.onTradeTool();
    t.onGm('That works for us, confirm it.', 6_000);
    expect(t.poll(6_000 + LIVE_QUIET_MS)).toEqual({ transcript: 'My first for Pitts.', usedTradeTool: true });
  });
});

describe('GPT-Live call: transcript lines as shown', () => {
  it('drops sound tags and repairs spacing around punctuation', () => {
    expect(tidyTranscript("Hang on, pulling it up. [sigh] No, that's a lowball. Diggs for Mason ? You'd need more."))
      .toBe("Hang on, pulling it up. No, that's a lowball. Diggs for Mason? You'd need more.");
    expect(tidyTranscript('Hey, thanks for picking up .I am interested')).toBe('Hey, thanks for picking up. I am interested');
    expect(tidyTranscript('Dexter Mosley for TJ Lawson ,one for one')).toBe('Dexter Mosley for TJ Lawson, one for one');
    // A tag still arriving is hidden, and numbers and initials are left alone.
    expect(tidyTranscript('Hang on. [si')).toBe('Hang on.');
    expect(tidyTranscript('He makes 35.3 million. The U.S. market is thin.')).toBe('He makes 35.3 million. The U.S. market is thin.');
  });
});

