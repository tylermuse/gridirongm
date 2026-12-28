/**
 * ElevenLabs on the admin test page: the agent and tool we save on their side,
 * the per-call overrides, and the small pieces of the browser client that do
 * not need a socket or an audio device.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ELEVEN_LLM,
  DEFAULT_ELEVEN_SPEED,
  DEFAULT_ELEVEN_TTS,
  DEFAULT_ELEVEN_VOICE,
  ELEVEN_LLMS,
  ELEVEN_MODEL,
  ELEVEN_SPEEDS,
  ELEVEN_TTS_MODELS,
  ELEVEN_VOICES,
  buildElevenAgent,
  buildElevenInstructions,
  buildElevenTool,
  elevenOverrides,
  elevenTakesSpeed,
  isElevenModel,
  readElevenChoice,
} from '@/lib/gmCall/elevenSpike';
import { decodePcm16, elevenToolCall, pcmRate, stripAudioTags, toBase64 } from '@/lib/gmCall/elevenClient';
import { isLiveModel } from '@/lib/gmCall/liveSpike';
import { GM_ASSETS, USER_ASSETS } from '@/lib/gmCall/spike';

describe('ElevenLabs spike: what we save on their side', () => {
  it('is its own model choice, not mistaken for GPT-Live', () => {
    expect(isElevenModel(ELEVEN_MODEL)).toBe(true);
    expect(isElevenModel('gpt-realtime-2.1')).toBe(false);
    expect(isLiveModel(ELEVEN_MODEL)).toBe(false);
  });

  it('defines set_offer as a client tool that waits for our verdict', () => {
    const t = buildElevenTool().tool_config;
    expect(t.type).toBe('client');
    expect(t.name).toBe('set_offer');
    expect(t.expects_response).toBe(true);
    const props = t.parameters.properties as Record<string, { type: string; items?: { description?: string } }>;
    expect(Object.keys(props).length).toBe(4);
    for (const p of Object.values(props)) {
      expect(p.type).toBe('array');
      // ElevenLabs rejects an array parameter whose items carry no description.
      expect(p.items?.description).toBeTruthy();
    }
  });

  it('builds an agent that requires a signed URL and lets the page pick voice, engine, speed and text model', () => {
    const a = buildElevenAgent('tool_123');
    const cfg = a.conversation_config;
    expect(cfg.agent.prompt.tool_ids).toEqual(['tool_123']);
    expect(cfg.agent.first_message).toMatch(/Brannigan/);
    expect(cfg.tts.voice_id).toBe(DEFAULT_ELEVEN_VOICE);
    expect(cfg.tts.model_id).toBe(DEFAULT_ELEVEN_TTS);
    // The browser client only plays raw PCM.
    expect(pcmRate(cfg.tts.agent_output_audio_format)).toBeGreaterThan(0);
    expect(pcmRate(cfg.asr.user_input_audio_format)).toBeGreaterThan(0);
    expect(a.platform_settings.auth.enable_auth).toBe(true);
    const o = a.platform_settings.overrides.conversation_config_override;
    expect(o.tts).toMatchObject({ voice_id: true, model_id: true, speed: true });
    expect(o.agent.prompt.llm).toBe(true);
  });

  it('gives the text model the ids and nothing abbreviated to read aloud', () => {
    const text = buildElevenInstructions();
    for (const asset of [...GM_ASSETS, ...USER_ASSETS]) {
      expect(text).toContain(asset.id);
      expect(text).toContain(asset.label);
    }
    const spoken = text.replace(/\(id: [^)]+\)/g, '');
    expect(spoken).not.toMatch(/\b(QB|RB|WR|TE|OL|DL|LB|CB|OVR|yrs?)\b/);
    expect(spoken).not.toMatch(/\$\d/);
    expect(text).not.toContain('Hang on.');
  });
});

describe('ElevenLabs spike: per-call choices', () => {
  it('falls back to the defaults for anything it does not recognise', () => {
    expect(readElevenChoice({ voiceId: 'not-a-voice', tts: 'eleven_v9', speed: 3, llm: 'some-model' })).toEqual({
      voiceId: DEFAULT_ELEVEN_VOICE,
      tts: DEFAULT_ELEVEN_TTS,
      speed: DEFAULT_ELEVEN_SPEED,
      llm: DEFAULT_ELEVEN_LLM,
    });
    const picked = readElevenChoice({ voiceId: ELEVEN_VOICES[1].id, tts: ELEVEN_TTS_MODELS[1], speed: ELEVEN_SPEEDS[2], llm: ELEVEN_LLMS[1] });
    expect(picked).toEqual({ voiceId: ELEVEN_VOICES[1].id, tts: ELEVEN_TTS_MODELS[1], speed: ELEVEN_SPEEDS[2], llm: ELEVEN_LLMS[1] });
  });

  it('sends a speed only to the engine that takes one', () => {
    const flash = elevenOverrides({ voiceId: DEFAULT_ELEVEN_VOICE, tts: 'eleven_flash_v2_5', speed: 1.2, llm: DEFAULT_ELEVEN_LLM });
    expect(elevenTakesSpeed('eleven_flash_v2_5')).toBe(true);
    expect(flash.tts).toMatchObject({ model_id: 'eleven_flash_v2_5', speed: 1.2 });
    const v4 = elevenOverrides({ voiceId: DEFAULT_ELEVEN_VOICE, tts: 'eleven_v4_turbo', speed: 1.2, llm: 'gpt-6-luna' });
    expect(elevenTakesSpeed('eleven_v4_turbo')).toBe(false);
    expect(v4.tts).not.toHaveProperty('speed');
    expect(v4.agent.prompt.llm).toBe('gpt-6-luna');
  });
});

describe('ElevenLabs browser client: pure helpers', () => {
  it('reads a PCM sample rate and refuses other formats', () => {
    expect(pcmRate('pcm_24000')).toBe(24000);
    expect(pcmRate('pcm_16000')).toBe(16000);
    expect(pcmRate('ulaw_8000')).toBeNull();
    expect(pcmRate(undefined)).toBeNull();
  });

  it('round-trips 16-bit audio through base64', () => {
    const pcm = new Int16Array([0, 16384, -16384, 32767, -32768]);
    const out = decodePcm16(toBase64(new Uint8Array(pcm.buffer)));
    expect(Array.from(out)).toEqual([0, 0.5, -0.5, 32767 / 32768, -1]);
    // Long buffers are encoded in pieces.
    const long = new Uint8Array(40_000).map((_, i) => i % 251);
    expect(Buffer.from(toBase64(long), 'base64').equals(Buffer.from(long))).toBe(true);
  });

  it('turns a client_tool_call into the shape the page already handles', () => {
    const call = elevenToolCall({
      type: 'eleven.client_tool_call',
      client_tool_call: { tool_name: 'set_offer', tool_call_id: 'tc_1', parameters: { user_gives_player_ids: ['p1'] }, event_id: 7 },
    });
    expect(call).toEqual({ call_id: 'tc_1', name: 'set_offer', arguments: '{"user_gives_player_ids":["p1"]}', event_id: 7 });
    expect(elevenToolCall({ type: 'eleven.agent_response' })).toBeNull();
    expect(elevenToolCall({ type: 'eleven.client_tool_call', client_tool_call: {} })).toBeNull();
  });

  it('hides performed sound tags from the transcript', () => {
    expect(stripAudioTags("Yeah, [excited] that works for me.")).toBe('Yeah, that works for me.');
    expect(stripAudioTags('Not close. [sighs] Come back with a second.')).toBe('Not close. Come back with a second.');
    expect(stripAudioTags('[chuckles] You still there?')).toBe('You still there?');
    expect(stripAudioTags('Your 2027 second works.')).toBe('Your 2027 second works.');
  });
});
