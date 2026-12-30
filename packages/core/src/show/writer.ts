/**
 * @bs/core/show/writer: the Spotlight show's writer models (server-only).
 *
 * The transport half of BS Football's src/lib/spotlight/showWriter.ts: the
 * same three providers, models, env vars and order (GPT-5.4 mini, then Gemini,
 * then Claude), streamed so a show can start while it is still being written.
 * What the writer is told (the system prompt and the notes) belongs to each
 * game. BS College Football uses this; BS Football and BS Hoops still carry
 * their own copies and can move here later.
 */

export type WriterProvider = 'gemini' | 'claude' | 'openai';

/** Claude, the last backup (the best writer, but about ten times the price). */
export const WRITER_MODEL = process.env.SPOTLIGHT_SHOW_WRITER_MODEL || 'claude-opus-5-5';
/** Gemini, the first backup. */
export const GEMINI_WRITER_MODEL = process.env.SPOTLIGHT_SHOW_GEMINI_MODEL || 'gemini-3-flash-preview';
/** OpenAI, the main writer. */
export const OPENAI_WRITER_MODEL = process.env.SPOTLIGHT_SHOW_OPENAI_MODEL || 'gpt-5.4-mini';
/** Who writes, in order: the next takes over if one fails before writing a line. */
export const WRITERS: WriterProvider[] = (process.env.SPOTLIGHT_SHOW_WRITERS || 'openai,gemini,claude')
  .split(',').map(w => w.trim()).filter((w): w is WriterProvider => w === 'gemini' || w === 'claude' || w === 'openai');

const TIMEOUT_MS = 110_000;
const WRITER_EFFORT = process.env.SPOTLIGHT_SHOW_WRITER_EFFORT || 'low';

const keyOf = (w: WriterProvider): string | undefined =>
  (w === 'openai' ? process.env.OPENAI_API_KEY : w === 'gemini' ? process.env.GEMINI_API_KEY : process.env.ANTHROPIC_API_KEY);
const MODELS: Record<WriterProvider, string> = { gemini: GEMINI_WRITER_MODEL, claude: WRITER_MODEL, openai: OPENAI_WRITER_MODEL };

/** The writers that have a key, in the order they are tried. */
export const availableWriters = (order: WriterProvider[] = WRITERS): WriterProvider[] => order.filter(w => !!keyOf(w));

type StreamWriter = (system: string, user: string, onText: (delta: string) => void) => Promise<void>;

/** Read a server-sent-events body, handing each `data:` payload to `on`. */
async function readSse(res: Response, on: (data: string) => void): Promise<void> {
  if (!res.body) throw new Error('no body');
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let sse = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    sse += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = sse.indexOf('\n')) >= 0) {
      const ev = sse.slice(0, nl).trim();
      sse = sse.slice(nl + 1);
      if (ev.startsWith('data:')) on(ev.slice(5).trim());
    }
  }
}

async function timed(run: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try { await run(ctrl.signal); } finally { clearTimeout(timer); }
}

const streamClaude: StreamWriter = (system, user, onText) => timed(async signal => {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal,
    headers: { 'x-api-key': keyOf('claude')!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: WRITER_MODEL, max_tokens: 8000, stream: true,
      output_config: { effort: WRITER_EFFORT },
      system, messages: [{ role: 'user', content: user }],
    }),
  });
  if (!res.ok) throw new Error(`claude ${res.status}: ${(await res.text()).slice(0, 200)}`);
  await readSse(res, raw => {
    let data: { type?: string; delta?: { type?: string; text?: string }; error?: { message?: string } };
    try { data = JSON.parse(raw); } catch { return; }
    if (data.type === 'error') throw new Error(data.error?.message ?? 'stream error');
    if (data.type === 'content_block_delta' && data.delta?.type === 'text_delta') onText(data.delta.text ?? '');
  });
});

const streamGemini: StreamWriter = (system, user, onText) => timed(async signal => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_WRITER_MODEL}:streamGenerateContent?alt=sse`;
  const res = await fetch(url, {
    method: 'POST', signal,
    headers: { 'x-goog-api-key': keyOf('gemini')!, 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { maxOutputTokens: 8000, temperature: 1, thinkingConfig: { thinkingLevel: WRITER_EFFORT === 'high' ? 'high' : 'low' } },
    }),
  });
  if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
  await readSse(res, raw => {
    let data: { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]; error?: { message?: string } };
    try { data = JSON.parse(raw); } catch { return; }
    if (data.error) throw new Error(data.error.message ?? 'stream error');
    for (const part of data.candidates?.[0]?.content?.parts ?? []) if (part.text && !part.thought) onText(part.text);
  });
});

const streamOpenAi: StreamWriter = (system, user, onText) => timed(async signal => {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', signal,
    headers: { authorization: `Bearer ${keyOf('openai')}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: OPENAI_WRITER_MODEL, stream: true, max_completion_tokens: 8000,
      reasoning_effort: WRITER_EFFORT === 'high' ? 'high' : 'low',
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  });
  if (!res.ok) throw new Error(`openai ${res.status}: ${(await res.text()).slice(0, 200)}`);
  await readSse(res, raw => {
    if (raw === '[DONE]') return;
    let data: { choices?: { delta?: { content?: string } }[]; error?: { message?: string } };
    try { data = JSON.parse(raw); } catch { return; }
    if (data.error) throw new Error(data.error.message ?? 'stream error');
    const delta = data.choices?.[0]?.delta?.content;
    if (delta) onText(delta);
  });
});

const STREAMS: Record<WriterProvider, StreamWriter> = { gemini: streamGemini, claude: streamClaude, openai: streamOpenAi };

/**
 * Have a writer answer `user` under `system`, one line of output at a time.
 *
 * `onLine` gets each complete line as it is written and says whether it used
 * it. A writer that fails before any line was used hands over to the next
 * one; a writer that fails partway keeps what it wrote (the show may already
 * be playing it). Resolves with the model that wrote, or null when none could.
 */
export async function writeLines(
  system: string,
  user: string,
  onLine: (line: string) => boolean,
  opts: { writers?: WriterProvider[] } = {},
): Promise<{ model: string; complete: boolean } | null> {
  for (const writer of availableWriters(opts.writers)) {
    let text = '';
    let used = 0;
    const take = (line: string) => { if (line.trim() && onLine(line)) used++; };
    try {
      await STREAMS[writer](system, user, delta => {
        text += delta;
        let cut: number;
        while ((cut = text.indexOf('\n')) >= 0) { take(text.slice(0, cut)); text = text.slice(cut + 1); }
      });
      take(text);
      if (!used) throw new Error('writer returned no lines');
      return { model: MODELS[writer], complete: true };
    } catch (err) {
      console.warn(`Spotlight show writer failed (${writer}):`, err instanceof Error ? err.message : err);
      if (used) return { model: MODELS[writer], complete: false };
    }
  }
  return null;
}
