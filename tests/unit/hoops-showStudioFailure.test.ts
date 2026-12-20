/**
 * BS Hoops, The Show: what happens when studio audio can't be played.
 *
 * Product rule: listening is Premium studio audio only. When the studio fails
 * the player goes quiet, shows a note (with Retry where one can help) and
 * leaves the transcript to read. It never speaks through the browser.
 *
 * The decision lives in `fallbackNote` (pure), which ShowAudioPlayer renders
 * as-is, so it is tested here without mounting the component. The last test
 * guards the rule across the whole Hoops app.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  _resetShowAudioCache, cachedShowAudio, fallbackNote, forgetShowAudio, mapAudioFailure, requestShowAudio,
  scriptFor, showAudioKey, type FallbackReason, type ShowAudioRequestBody,
} from '../../apps/bs-basketball/src/lib/show/showAudio';

const REASONS: FallbackReason[] = [
  'not_configured', 'signed_out', 'not_premium', 'out_of_credits', 'tts_quota', 'timeout', 'offline', 'error',
];

const body: ShowAudioRequestBody = {
  teamName: 'Dallas Mavericks',
  topics: [{
    headline: 'Dallas win four straight',
    icon: 'Your Team',
    exchanges: [
      { speakerId: 'stats', text: 'Four in a row and the defense is top five.' },
      { speakerId: 'hottake', text: 'Book the parade.' },
    ],
  }],
};

const jsonResponse = (status: number, json: unknown) =>
  new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });

describe('hoops show: studio audio failure', () => {
  beforeEach(() => _resetShowAudioCache());
  afterEach(() => vi.unstubAllGlobals());

  it('a failed studio request shows the plain note with Retry', () => {
    const note = fallbackNote(mapAudioFailure(500, { error: 'boom' }));
    expect(note.text).toBe('Studio audio is unavailable right now. Read along below.');
    expect(note.retry).toBe(true);
    expect(note.cta).toBeUndefined();
  });

  it('every reason points at the transcript and never at another voice', () => {
    for (const reason of REASONS) {
      const { text } = fallbackNote(reason, 'Nov 1');
      expect(text, reason).toMatch(/Read along below\.$/);
      expect(text, reason).not.toMatch(/browser|device|built-in|voice of|your voice/i);
      expect(text, reason).not.toMatch(/^Playing/);
    }
  });

  it('offers Retry only where asking again can work', () => {
    const retry = Object.fromEntries(REASONS.map(r => [r, fallbackNote(r).retry]));
    expect(retry).toEqual({
      // A blip, a slow render, a dropped connection.
      error: true, timeout: true, offline: true,
      // Needs something else to change first.
      signed_out: false, not_premium: false, out_of_credits: false, not_configured: false,
      // A retry would spend another episode credit and fail the same way.
      tts_quota: false,
    });
  });

  it('keeps the right next step for account reasons', () => {
    expect(fallbackNote('signed_out').cta).toEqual({ label: 'Sign in', href: '/login?next=/show' });
    expect(fallbackNote('not_premium').cta?.label).toBe('Go Premium');
    expect(fallbackNote('not_premium').cta?.href).toMatch(/^\/pricing/);
    expect(fallbackNote('out_of_credits', 'Nov 1').text).toBe("You've used this month's studio episodes (more on Nov 1). Read along below.");
    expect(fallbackNote('out_of_credits').text).toBe("You've used this month's studio episodes. Read along below.");
  });

  it('a refused request ends in a note, with no call to the browser speech API', async () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    const Utterance = vi.fn();
    vi.stubGlobal('speechSynthesis', { speak, cancel });
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance);

    for (const [status, json] of [[500, { error: 'boom' }], [402, { error: 'Monthly podcast credits exhausted' }], [402, { code: 'tts_quota' }]] as const) {
      const fetchImpl = vi.fn(async () => jsonResponse(status, json)) as unknown as typeof fetch;
      const res = await requestShowAudio(body, { fetchImpl, online: true });
      expect(res.ok).toBe(false);
      if (res.ok) continue;
      expect(fallbackNote(res.reason).text).toMatch(/Read along below\.$/);
    }
    const offline = await requestShowAudio(body, { online: false });
    expect(offline).toEqual({ ok: false, reason: 'offline' });

    expect(speak).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(Utterance).not.toHaveBeenCalled();
  });

  it('Retry after a failure asks the studio again and can succeed', async () => {
    const lineCount = scriptFor(body).length;
    const bytes = Array.from({ length: lineCount }, (_, i) => 100 + i);
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse(500, { error: 'boom' }))
      .mockResolvedValueOnce(new Response(new Blob([new Uint8Array(64)]), {
        status: 200, headers: { 'Content-Type': 'audio/mpeg', 'X-Line-Bytes': bytes.join(',') },
      })) as unknown as typeof fetch;

    const first = await requestShowAudio(body, { fetchImpl, online: true });
    expect(first.ok).toBe(false);
    expect(cachedShowAudio(showAudioKey(body))).toBeNull(); // failures are never cached

    const second = await requestShowAudio(body, { fetchImpl, online: true });
    expect(second.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('audio that will not decode is dropped, so Retry fetches it again', async () => {
    const key = showAudioKey(body);
    const audio = () => new Response(new Blob([new Uint8Array(64)]), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
    const fetchImpl = vi.fn(async () => audio()) as unknown as typeof fetch;

    await requestShowAudio(body, { fetchImpl, online: true });
    expect(cachedShowAudio(key)).not.toBeNull();

    forgetShowAudio(key);
    expect(cachedShowAudio(key)).toBeNull();
    forgetShowAudio(key); // forgetting twice is harmless

    await requestShowAudio(body, { fetchImpl, online: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('hoops: no browser speech anywhere', () => {
  const SRC = join(process.cwd(), 'apps/bs-basketball/src');

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(full);
      return /\.(ts|tsx|js|jsx|mjs)$/.test(entry.name) ? [full] : [];
    });
  }

  it('no file under apps/bs-basketball/src touches the browser speech API', () => {
    const files = sourceFiles(SRC);
    expect(files.length).toBeGreaterThan(100); // the walk found the app
    const offenders = files
      .filter(f => /speechSynthesis|SpeechSynthesisUtterance|webkitSpeech/i.test(readFileSync(f, 'utf8')))
      .map(f => relative(SRC, f));
    expect(offenders).toEqual([]);
  });
});
