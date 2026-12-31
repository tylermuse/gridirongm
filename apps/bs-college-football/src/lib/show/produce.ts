/**
 * Team Spotlight: making an episode (server-only).
 *
 * Two stages, as in BS Football (src/lib/spotlight/showEpisode.ts):
 *  1. The script: a writer model turns the notes into the conversation. A
 *     couple of cents.
 *  2. The voices: ElevenLabs voices each topic in one dialogue pass, so the
 *     hosts sound like they are talking to each other. The real cost.
 * Both happen only when someone presses play, and the result is streamed
 * a block at a time so the show starts while the rest is still being made.
 * A finished episode is cached in Supabase storage; replays cost nothing.
 */
import crypto from 'crypto';
import { createClient as createSupabaseAdmin, type SupabaseClient } from '@supabase/supabase-js';
import { VOICES, generateDialogue, normalizeTtsText, stripCues } from '@bs/core/show/tts';
import type { EpisodeMessage, ShowBlock, ShowPayload } from './episode';
import { hookLine, type EpisodeInput, type Host } from './notes';
import { writeEpisode, type WrittenLine } from './writer';

/** The bucket BS Football and BS Hoops cache their shows in; this game's files sit under their own folder. */
const CACHE_BUCKET = 'spotlight-audio';
/** Bump when the episode format or the writer's brief changes. */
export const SHOW_VERSION = 'college-show-v1';

export function supabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? createSupabaseAdmin(url, key) : null;
}

export const payloadPath = (e: EpisodeInput): string =>
  `college-show/${crypto.createHash('md5').update(JSON.stringify({ v: SHOW_VERSION, e })).digest('hex')}.json`;

export async function readPayload(sb: SupabaseClient | null, e: EpisodeInput): Promise<string | null> {
  if (!sb) return null;
  const { data } = await sb.storage.from(CACHE_BUCKET).download(payloadPath(e));
  return data ? data.text() : null;
}

export async function writePayload(sb: SupabaseClient | null, e: EpisodeInput, payload: ShowPayload): Promise<void> {
  if (!sb) return;
  await sb.storage.from(CACHE_BUCKET).upload(payloadPath(e), JSON.stringify(payload), { contentType: 'application/json', upsert: true });
}

/** No writer could write this episode: nothing was made. */
export class WriterUnavailableError extends Error {
  constructor() { super('The show writer is unavailable right now. Try again in a little while.'); this.name = 'WriterUnavailableError'; }
}

/** Voice a run of lines as one conversation, waiting and retrying when ElevenLabs says it is busy. */
async function voice(index: number, topic: number, lines: { speaker: Host; text: string; play?: number }[]): Promise<ShowBlock> {
  const inputs = lines.map(l => ({ voiceId: VOICES[l.speaker], text: normalizeTtsText(l.text) }));
  for (let attempt = 0; ; attempt++) {
    try {
      const voiced = await generateDialogue(inputs);
      return {
        index, topic, audio: voiced.audio.toString('base64'),
        lines: lines.map((l, k) => ({ speaker: l.speaker, text: stripCues(l.text), start: voiced.lines[k].start, duration: Math.max(0, voiced.lines[k].end - voiced.lines[k].start), ...(l.play ? { play: l.play } : {}) })),
      };
    } catch (err) {
      const busy = /\(429\)|concurrent|too_many/i.test(err instanceof Error ? err.message : '');
      if (!busy || attempt >= 4) throw err;
      await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
    }
  }
}

/**
 * Make a fresh episode, sending each block as soon as it is voiced and in
 * playing order: the opening line at once, then each topic when the writer
 * has finished it. Resolves with the whole episode for the cache.
 */
export async function streamEpisode(e: EpisodeInput, send: (m: EpisodeMessage) => void): Promise<ShowPayload> {
  const t0 = Date.now();
  const log = (what: string) => console.info(`[spotlight-show] ${what} +${Date.now() - t0}ms`);
  const voicing: Promise<ShowBlock>[] = [];
  const sent: ShowBlock[] = [];
  let sending: Promise<void> = Promise.resolve();
  const start = (topic: number, lines: { speaker: Host; text: string; play?: number }[]) => {
    const job = voice(voicing.length, topic, lines);
    job.catch(() => {}); // reported once, by the chain below
    voicing.push(job);
    sending = sending.then(async () => { const b = await job; sent.push(b); send({ type: 'block', ...b }); log(`block ${b.index} voiced (${b.lines.length} lines)`); });
    sending.catch(() => {});
  };

  // The opening needs nothing from the writer.
  start(-1, [{ speaker: 'marcus', text: hookLine(e) }]);

  let open: WrittenLine[] = [];
  const flush = () => { if (open.length) { start(open[0].topic, open); open = []; } };
  const wrote = await writeEpisode(e, line => {
    if (open.length && open[0].topic !== line.topic) flush();
    open.push(line);
  });
  if (!wrote) { await sending.catch(() => {}); throw new WriterUnavailableError(); }
  flush();
  log('script written');
  await sending;
  log('all voiced');
  return { blocks: sent };
}
