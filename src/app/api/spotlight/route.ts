import { NextResponse } from 'next/server';
import { GoogleGenerativeAI, type GenerationConfig } from '@google/generative-ai';
import OpenAI from 'openai';
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js';
import crypto from 'crypto';
import { requirePremium } from '@/lib/server/requirePremium';

// ── Persistent cache via Supabase ──────────────────────────────────────────
// Falls back to in-memory Map if Supabase isn't configured.
// Table: ai_cache (key TEXT PRIMARY KEY, topics JSONB, created_at TIMESTAMPTZ DEFAULT now())
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (special moments are rare, cache aggressively)

function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createSupabaseAdmin(url, key);
}

// In-memory fallback
const memCache = new Map<string, { topics: unknown[]; ts: number }>();

function cacheKey(data: unknown): string {
  return crypto.createHash('md5').update(JSON.stringify(data)).digest('hex');
}

async function getCache(key: string): Promise<unknown[] | null> {
  // Try Supabase first
  const sb = supabaseAdmin();
  if (sb) {
    const { data } = await sb.from('ai_cache').select('topics, created_at').eq('key', key).single();
    if (data && Date.now() - new Date(data.created_at).getTime() < CACHE_TTL_MS) {
      return data.topics as unknown[];
    }
  }
  // Fallback to in-memory
  const mem = memCache.get(key);
  if (mem && Date.now() - mem.ts < CACHE_TTL_MS) return mem.topics;
  return null;
}

async function setCache(key: string, topics: unknown[]): Promise<void> {
  memCache.set(key, { topics, ts: Date.now() });
  const sb = supabaseAdmin();
  if (sb) {
    await sb.from('ai_cache').upsert({ key, topics, created_at: new Date().toISOString() }).select();
  }
}

// ── Streaming helpers ──────────────────────────────────────────────────────
type StreamEvent =
  | { type: 'topic'; data: unknown }
  | { type: 'done' }
  | { type: 'error'; message: string; details?: { gemini?: string; openai?: string; fallback?: string } };

function ndjsonStreamResponse(
  producer: (emit: (event: StreamEvent) => void) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const emit = (event: StreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
        } catch {
          // controller already closed
        }
      };
      try {
        await producer(emit);
      } catch (err) {
        emit({ type: 'error', message: err instanceof Error ? err.message : 'Unknown error' });
      } finally {
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}

/**
 * Streaming JSON parser that emits each top-level object as it completes.
 * Tolerant of both bare arrays ([{...},{...}]) and wrapper objects
 * ({"topics":[{...},{...}]}). Tracks string state so braces inside string
 * values don't confuse the depth counter.
 */
class TopicStreamParser {
  private inArray = false;
  private depth = 0;
  private inString = false;
  private escape = false;
  private cur = '';

  *feed(text: string): Generator<unknown> {
    for (let i = 0; i < text.length; i++) {
      const out = this.processChar(text[i]);
      if (out !== undefined) yield out;
    }
  }

  private processChar(c: string): unknown | undefined {
    if (this.escape) {
      this.escape = false;
      if (this.depth > 0) this.cur += c;
      return undefined;
    }
    if (this.inString) {
      if (this.depth > 0) this.cur += c;
      if (c === '\\') this.escape = true;
      else if (c === '"') this.inString = false;
      return undefined;
    }
    if (!this.inArray) {
      // Skip past wrapper-object key strings until the array opens.
      if (c === '"') this.inString = true;
      else if (c === '[') this.inArray = true;
      return undefined;
    }
    if (this.depth === 0) {
      if (c === '"') this.inString = true;
      else if (c === '{') {
        this.depth = 1;
        this.cur = '{';
      }
      // Otherwise ignore (whitespace, commas, ])
      return undefined;
    }
    // Inside an object: every char is part of cur.
    this.cur += c;
    if (c === '"') {
      this.inString = true;
    } else if (c === '{') {
      this.depth++;
    } else if (c === '}') {
      this.depth--;
      if (this.depth === 0) {
        const obj = this.cur;
        this.cur = '';
        try {
          return JSON.parse(obj);
        } catch (e) {
          console.warn(
            'Spotlight stream: failed to parse topic object:',
            obj.slice(0, 200),
            e instanceof Error ? e.message : e,
          );
          return undefined;
        }
      }
    }
    return undefined;
  }
}

// gemini-2.5-flash "thinks" by default and those tokens count against
// maxOutputTokens. With a large team-data prompt the thinking ate most of the
// old 3000-token budget, so the JSON was cut off after the first (fast opener)
// topic — and that one-topic result was cached for 7 days. Thinking off +
// a real budget. (thinkingConfig isn't in SDK 0.24's types; it's passed through.)
const GEMINI_GEN_CONFIG = {
  maxOutputTokens: 8192,
  responseMimeType: 'application/json',
  thinkingConfig: { thinkingBudget: 0 },
} as GenerationConfig;

/** A full spotlight has 4-6 topics; fewer than this means the output was cut off. */
const MIN_COMPLETE_TOPICS = 3;

type NarrativeMoment = 'preseason' | 'tradeDeadline' | 'playoffsStart' | 'seasonOver' | 'weekly';

function buildNarrativePrompt(narrative: NarrativeMoment): string {
  switch (narrative) {
    case 'preseason':
      return `This is the START OF A NEW SEASON — a preseason special episode. Focus on:
- Recap the offseason moves: draft picks, free agency signings, and trades. The real data is in "draftPicks", "freeAgencySignings", "tradeAcquisitions" and "offseasonMoves" (with "offseasonMoveCount" totals). Use those lists — name the players. Only call it a quiet offseason or say they didn't draft anyone if those lists are actually empty. For each key acquisition, evaluate the move — was it smart? Overpay? Exactly what they needed?
- How do the new additions change the roster? Who fills a hole, who's redundant?
- Season expectations: contender, playoff team, rebuilding, or dark horse?
- One bold prediction for the season ahead

Reference how players were acquired naturally, e.g. "They signed [player] in free agency this offseason to shore up the defense and so far the front office looks brilliant" or "That second-round pick [player] has the ceiling to be special if he develops."

Generate 4-5 topics.`;

    case 'tradeDeadline':
      return `This is the TRADE DEADLINE episode. It is about what this team needs and who they should go get — NOT about the game they just played (the show covers that separately in one quick segment). Do not recap last week's game or any single game.

Use "tradeNeeds" — it is the real data for this episode:
- tradeNeeds.stance: buyer, seller, or bubble (from the record). Make the call on what they should do and defend it.
- tradeNeeds.needs: the starting groups that rank worst in the league (rank of N), and the weakest starter at each. Name the hole and the guy a move would replace.
- tradeNeeds.needs[].targets: real players on teams that are out of it — name them, with OVR, age, contract, and whether they're a rental (expiring) or have term left, and whether the salary fits tradeNeeds.capSpace.
- tradeNeeds.strengths: what NOT to spend on.
- tradeNeeds.sellCandidates (sellers): veterans a contender would pay for.
- tradesThisSeason: grade any trade they already made.

Topics (4-5), each about needs and moves:
1. Buy, sell, or stand pat — the call, using the record and stance.
2-3. One topic per biggest need: why that group holds them back, the PROFILE of player they need (position, role — e.g. "a true X receiver who wins outside", "an edge rusher, not another run-stuffer" — age, rental vs. long-term piece, price), then the specific names from targets.
4. The cost: cap space, what they'd give up, whether it's worth it for this team's window. For sellers: who goes and what they should ask for.
Marcus and Tony should disagree on at least one move (which target, or whether to buy at all).`;

    case 'playoffsStart':
      return `Check the "playoffStage" and "nextPlayoffOpponent" fields FIRST — they tell you exactly where in the playoffs the team is.

IF playoffStage.winsSoFar >= 1 (the team JUST WON A PLAYOFF GAME):
- This is a POST-WIN, NEXT-ROUND PREVIEW. Lead with celebrating the win they just got (playoffStage.roundJustWon).
- The game they just won is in "lastPlayoffWin" (opponent + final score). Name THAT opponent and use THAT score — never guess or substitute a different team.
- Pivot to the next matchup: use nextPlayoffOpponent.name, .record, .star. Their strengths vs the opponent's weaknesses.
- Do NOT pretend it's still the wild-card preview. They've moved on.
- Which players from this team rose to the moment? Who needs to keep producing?
- Bold prediction: do they win the next round?

IF playoffStage.winsSoFar === 0 AND madePlayoffs is TRUE:
- This is a PLAYOFFS PREVIEW. They're in for the wild-card round. Discuss their seed.
- Break down firstRoundOpponent: their strengths vs the opponent's weaknesses.
- Which players need to step up? X-factor. Bold prediction on how deep they go.

IF madePlayoffs is FALSE or null:
- They MISSED THE PLAYOFFS. Season autopsy, NOT a playoff preview.
- Do NOT mention playoff matchups, seeds, or "round one" — they're not in it.
- What went wrong? Specific with stats. Rebuilding year or disappointment? Offseason priorities? Coaching staff hot seat?

Generate 4-5 topics.`;

    case 'seasonOver':
      return `This is the END OF SEASON episode — the season is OVER. Focus on:
- If they won the championship: celebrate it! Dynasty talk if multiple titles. MVP performance.
- seasonResult.championshipCount counts titles won in THIS league only (it includes this season). Don't call it the franchise's "first title" or put a year on its history ("first title in 2028") — real-world history doesn't apply here (a "first" stated in gmStorylines is this league's own history, and fine to use as written). If championshipCount > 1, it's a repeat / back-to-back / dynasty. How the roster was built — which acquisitions (drafts, trades, FA signings) were the key moves?
- If they were eliminated: what went wrong in the loss? Was it a successful season despite the ending? Grade the season overall.
- Looking ahead: the cap storyline in "gmStorylines" (if present) names the players up for new contracts, what they'll likely ask, and whether next season's cap room covers them — name them and say who they can and can't keep. Draft needs, whether the window is open or closing
- Grade the key acquisitions — did drafted/traded/signed players live up to expectations?
- One move they MUST make this offseason

Generate 5-6 topics.`;

    default: // weekly
      return `This is a standard WEEKLY episode during the season. Focus on:
- Team record and trajectory — are they trending up or down?
- Standout player performances this season with their stats
- One concern and one reason for optimism
- Reference how key players were acquired where it adds context, e.g. "They brought in [player] via trade specifically for games like these" or "Their first-round pick [player] is proving the scouts right"

Generate 4-6 topics.`;
  }
}

// Shared between streaming and non-streaming paths so prompt content stays in lockstep.
const SPOTLIGHT_SYSTEM_PROMPT = `You write the dialogue for a football GM simulation game's "Team Spotlight" — a debate show with commentators AND fan reactions.

THE VOICES:
- **Marcus Cole** (speakerId: "stats") — Analytics guy. Nate Silver meets Tony Romo. Dry wit, historical parallels, uses real stats.
- **Tony Blaze** (speakerId: "hottake") — Passion guy. Stephen A. Smith meets Pat McAfee. CAPS, bold declarations, vivid metaphors.
- **Fan Pulse** (speakerId: "fans") — The voice of the fanbase. Raw, emotional, unfiltered. SHORT punchy quotes (1-2 sentences). Fan slang — "Fire the OC!", "SUPER BOWL BABY!", "This front office is a JOKE."
- **Player Posts** (speakerId: "player") — Social media posts from actual players on the team. These are Instagram stories, tweets, postgame quotes. Use the player's REAL NAME from the data in the "playerName" field. Match tone to their situation:
  - Star playing well: confident, hyped ("Best is yet to come. We're just getting started." — with fire emojis)
  - Underpaid/expiring contract: cryptic or frustrated ("Loyalty is a two-way street..." or "Know your worth.")
  - Recently traded for: proving doubters wrong ("New city, same me. Watch.")
  - Team losing: motivational or frustrated ("We gotta be better. Period." or "I didn't come here to lose.")
  - Young player breaking out: excited and hungry ("Dreams becoming reality. God is good.")
  Keep posts SHORT (1 sentence + maybe emojis). Use the social media style — not full sentences, more vibes.

KEY RULES:
- **PLAYER POSTS NEVER END WITH AN EM-DASH SIGN-OFF.** The username and avatar already attribute the post in the UI header — do NOT append "— PlayerName" or "— FirstName LastName" or any em-dash + name sign-off to player exchanges. Sign-offs are reserved for retirement quotes, not first-person social posts. A line like (Learned a lot this season! On to the next. — Jordan Love) is WRONG; the same body without the sign-off is correct.
- Marcus and Tony are NEUTRAL COMMENTATORS — they ALWAYS refer to the team as "they/them/the [team name]", NEVER as "we/us/our". Only player posts use "we" (because players ARE on the team).
- Marcus and Tony NEVER use hashtags (#GoTeam, #NextLevel) or player-style hype emojis (💯, 🔥, 💪, 🦅 etc). Those are PLAYER signals — if a line ends in a hashtag or hype emoji it MUST be speakerId "player", not "stats" or "hottake". Tony's emphasis is CAPS in regular sentences, not hashtags.
- Marcus and Tony RESPOND to each other.
- Add 1 fan reaction AND 1 player post per topic (not every topic needs both — alternate or mix).
- At minimum, include 2 fan reactions and 2 player posts across all topics.
- ONLY use stats that appear in the data below. Do NOT calculate, estimate, or invent ANY numbers. If the data says the record is "3-8", say "3-8" — do not say "5.2 games below .500" or make up win percentages. Use the exact numbers from the fields: wins, losses, ppg, oppPpg, pointDiff, capSpace, rankings, and player stats exactly as provided.
- THE QB IS THE STORY. Lead with QB performance. Use the "startingQB" field — this is the actual depth chart starter (QB1), NOT necessarily the highest-OVR QB. If "backupQB" exists with a "qbCompetition" note, discuss the QB battle. If the backup has more passing stats than the starter, mention the mid-season switch.
- If "trendNarrative" exists in the data, USE IT. It describes how the team and QB have been trending (winning streaks, INT rates, scoring trends). Reference these trends — "Earlier this season the INTs were piling up, but lately..." or "This winning streak has completely changed the narrative." The trend data is the key to making commentary feel like it evolves week to week.
- Each player has a "howAcquired" field. Only mention acquisition for trades/recent FA signings.
- **THIS IS A GM GAME — TALK ABOUT THE GM'S MOVES.** "gmStorylines" (biggest first) are the real stories of this team, built from this league's own history: how this season compares to the ones before it under this GM, a recent high draft pick and how the team has done since he arrived ("missed the playoffs his rookie year, now in the Conference Championship in year two"), free-agent signings that paid off or didn't (healthy and paid but not producing — say so), trades, newly hired coaches, and the cap (who is up for a new contract, how much room next season, whether they can keep everyone). Build at least two topics on them — topic #2 is always the top storyline — and use their facts exactly. Judge the moves: did the pick exceed expectations, was the signing worth the money, can they afford their own free agents? These facts are the ONLY team history you have: never invent a "first time since…", a drought or a past season that isn't in them.
- Vary openings. Each topic: 3-4 exchanges from Marcus/Tony + fan/player reactions.
- Keep it entertaining but grounded in actual data.
- **TOPIC #1 IS A FAST OPENER** — exactly 2 short exchanges (1 from Marcus, 1 from Tony), each 1 sentence. The headline should be a punchy hook. This topic ships quickly so the user sees content immediately; later topics carry the depth and the back-and-forth.

Respond with a JSON array. Each element:
{
  "headline": "short topic title",
  "icon": "single emoji",
  "exchanges": [{ "speakerId": "stats" | "hottake" | "fans" | "player", "text": "dialogue line", "playerName": "only for player posts — use the actual player name from the data" }]
}

Return ONLY the JSON array, no markdown fences, no other text.`;

// Suffix appended only when calling GPT-4o-mini, which gets a json_object response_format.
const GPT_FALLBACK_SUFFIX = `\n\nIMPORTANT: Wrap your JSON array in an object like {"topics": [...]}

DETAIL & LENGTH REQUIREMENTS:
- TOPIC #1 IS THE FAST OPENER — exactly 2 short exchanges (Marcus 1 sentence, Tony 1 sentence). Skip the depth requirement here so it streams quickly.
- Topics #2 onward: each exchange "text" field MUST be 2-4 sentences long, not just one sentence.
- Marcus should cite specific stats from the data and draw comparisons or historical parallels.
- Tony should be dramatic, use CAPS for emphasis, and paint vivid word pictures.
- Fan reactions should feel raw and emotional — use slang, exclamation marks, ALL CAPS.
- Player posts should feel like real social media — emojis, hashtags, attitude.
- Topics #2 onward MUST have at least 4 exchanges showing real back-and-forth (Marcus says something → Tony reacts/disagrees → Marcus counters → fan or player chimes in).
- For topics #2 onward DO NOT be brief — make it feel like a real debate show with personality and conflict.`;

/**
 * Defensive cleanup pass — even with the prompt rule, LLMs occasionally still
 * append "— PlayerName" sign-offs to player posts (esp. when the model has
 * been fine-tuned on press-release-style attributed quotes). This scrubber
 * walks each topic's exchanges and strips any trailing em-dash + name pattern
 * from speakerId === 'player' lines. Tyler-direct (Cowork chat 5/3): caught
 * a Jordyn Brooks post signed `— Jordan Love` (em-dash AND wrong-name leak).
 *
 * The regex is intentionally tight — only strips when the sign-off is an
 * em-dash (or double hyphen) followed by a capitalized 2-3 token name at the
 * very end of the post. Mid-sentence em-dashes (which are valid English) are
 * left untouched.
 */
function stripPlayerSignoff(text: string): string {
  if (!text) return text;
  // Trailing pattern: optional whitespace, em-dash or "--", whitespace, then a
  // capitalized name (1-3 tokens), with optional trailing emojis/whitespace.
  // Examples matched:
  //   "...next grind! — Jordan Love"        -> "...next grind!"
  //   "Built different. -- Mike Smith 🔥"   -> "Built different."
  // Examples NOT matched (mid-sentence dashes):
  //   "Tough night — but we'll bounce back" (lowercase word after dash, not a name)
  //
  // IMPORTANT: this MUST be a regex literal, not `new RegExp(\`...\`)`. In a
  // template string every "\s" / "\p{...}" collapses to a bare "s" / "p{...}"
  // (invalid-escape rule), which silently produced a regex that matched nothing
  // — that's the bug that let sign-offs leak back into player posts (2026-10-01).
  const re = /\s*[—-]{1,2}\s+[A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+){0,2}[\s\p{Extended_Pictographic}\p{Emoji_Presentation}]*$/u;
  return text.replace(re, '').trim();
}

interface SpotlightExchange {
  speakerId?: string;
  text?: string;
  playerName?: string;
}

interface SpotlightTopic {
  exchanges?: SpotlightExchange[];
}

function scrubTopicSignoffs(topic: unknown): unknown {
  if (!topic || typeof topic !== 'object') return topic;
  const t = topic as SpotlightTopic;
  if (!Array.isArray(t.exchanges)) return topic;
  for (const ex of t.exchanges) {
    if (ex && ex.speakerId === 'player' && typeof ex.text === 'string') {
      ex.text = stripPlayerSignoff(ex.text);
    }
  }
  return topic;
}

interface NonStreamingResult {
  topics: unknown[] | null;
  errors: { gemini?: string; openai?: string };
}

/**
 * Non-streaming topic generation. Used directly by the legacy code path AND
 * as a fallback inside the streaming path when streaming returns nothing —
 * because some hosting environments / SDK versions don't deliver streamed
 * chunks reliably even when the same providers work fine for buffered calls.
 */
async function generateTopicsNonStreaming(
  systemPrompt: string,
  userContent: string,
): Promise<NonStreamingResult> {
  const errors: NonStreamingResult['errors'] = {};
  let raw = '';

  // 1) Gemini 2.5 Flash
  if (!raw && process.env.GEMINI_API_KEY) {
    try {
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });
      const result = await model.generateContent({
        systemInstruction: systemPrompt,
        contents: [{ role: 'user', parts: [{ text: userContent }] }],
        generationConfig: GEMINI_GEN_CONFIG,
      });
      raw = result.response.text();
    } catch (geminiErr) {
      const msg = geminiErr instanceof Error ? geminiErr.message : String(geminiErr);
      errors.gemini = msg;
      console.warn('Spotlight: Gemini failed, trying GPT-4o-mini:', msg);
    }
  }

  // 2) GPT-4o-mini fallback (very cheap + very reliable)
  if (!raw && process.env.OPENAI_API_KEY) {
    try {
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        max_tokens: 8000,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt + GPT_FALLBACK_SUFFIX },
          { role: 'user', content: userContent },
        ],
      });
      const content = completion.choices[0]?.message?.content;
      if (content) {
        // GPT-4o-mini with json_object mode returns an object, extract the array
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed)) {
          raw = JSON.stringify(parsed);
        } else if (parsed.topics && Array.isArray(parsed.topics)) {
          raw = JSON.stringify(parsed.topics);
        } else {
          raw = content;
        }
      }
    } catch (openaiErr) {
      const msg = openaiErr instanceof Error ? openaiErr.message : String(openaiErr);
      errors.openai = msg;
      console.warn('Spotlight: GPT-4o-mini also failed:', msg);
    }
  }

  if (!raw) return { topics: null, errors };

  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start === -1 || end === -1) {
    console.error('Spotlight: no JSON array found in response:', raw.slice(0, 200));
    return { topics: null, errors };
  }
  try {
    return { topics: JSON.parse(raw.slice(start, end + 1)) as unknown[], errors };
  } catch {
    // JSON was malformed — try to fix common issues (unescaped newlines in strings)
    try {
      const cleaned = raw.slice(start, end + 1)
        .replace(/[\x00-\x1f]/g, (c) => c === '\n' ? '\\n' : c === '\r' ? '\\r' : c === '\t' ? '\\t' : '');
      return { topics: JSON.parse(cleaned) as unknown[], errors };
    } catch (parseErr2) {
      console.error('Spotlight JSON parse failed. Raw (first 500):', raw.slice(0, 500), parseErr2 instanceof Error ? parseErr2.message : parseErr2);
      return { topics: null, errors };
    }
  }
}

export async function POST(request: Request) {
  try {
    if (!process.env.GEMINI_API_KEY && !process.env.OPENAI_API_KEY) {
      return NextResponse.json({ error: 'No AI API key configured (need GEMINI_API_KEY or OPENAI_API_KEY)' }, { status: 500 });
    }

    // Premium only — checked before the cache so free users can't read paid output.
    const denied = await requirePremium('AI Spotlight commentary');
    if (denied) return denied;

    const url = new URL(request.url);
    const wantStream = url.searchParams.get('stream') === '1';
    const { teamData, narrative = 'weekly' } = await request.json();
    if (!teamData) {
      return NextResponse.json({ error: 'teamData required' }, { status: 400 });
    }

    // Check persistent cache (Supabase → in-memory fallback)
    const key = cacheKey({ teamData, narrative });
    const cached = await getCache(key);
    if (cached) {
      if (wantStream) {
        return ndjsonStreamResponse(async (emit) => {
          for (const topic of cached) emit({ type: 'topic', data: topic });
          emit({ type: 'done' });
        });
      }
      return NextResponse.json({ topics: cached });
    }

    const narrativePrompt = buildNarrativePrompt(narrative as NarrativeMoment);
    const systemPrompt = SPOTLIGHT_SYSTEM_PROMPT;
    const userContent = `NARRATIVE CONTEXT:\n${narrativePrompt}\n\nTEAM DATA:\n${JSON.stringify(teamData)}`;

    if (wantStream) {
      return ndjsonStreamResponse(async (emit) => {
        const collected: unknown[] = [];
        const streamErrors: { gemini?: string; openai?: string } = {};

        // 1) Gemini 2.5 Flash streaming
        if (process.env.GEMINI_API_KEY) {
          try {
            const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
            const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });
            const result = await model.generateContentStream({
              systemInstruction: systemPrompt,
              contents: [{ role: 'user', parts: [{ text: userContent }] }],
              generationConfig: GEMINI_GEN_CONFIG,
            });
            const parser = new TopicStreamParser();
            for await (const chunk of result.stream) {
              const text = chunk.text();
              if (!text) continue;
              for (const topic of parser.feed(text)) {
                const scrubbed = scrubTopicSignoffs(topic);
                collected.push(scrubbed);
                emit({ type: 'topic', data: scrubbed });
              }
            }
          } catch (geminiErr) {
            const msg = geminiErr instanceof Error ? geminiErr.message : String(geminiErr);
            streamErrors.gemini = msg;
            console.warn('Spotlight stream: Gemini failed, trying GPT-4o-mini:', msg);
          }
        }

        // 2) GPT-4o-mini streaming fallback (only if Gemini emitted nothing)
        if (collected.length === 0 && process.env.OPENAI_API_KEY) {
          try {
            const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
            const stream = await openai.chat.completions.create({
              model: 'gpt-4o-mini',
              max_tokens: 8000,
              stream: true,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: systemPrompt + GPT_FALLBACK_SUFFIX },
                { role: 'user', content: userContent },
              ],
            });
            const parser = new TopicStreamParser();
            for await (const chunk of stream) {
              const text = chunk.choices[0]?.delta?.content ?? '';
              if (!text) continue;
              for (const topic of parser.feed(text)) {
                const scrubbed = scrubTopicSignoffs(topic);
                collected.push(scrubbed);
                emit({ type: 'topic', data: scrubbed });
              }
            }
          } catch (openaiErr) {
            const msg = openaiErr instanceof Error ? openaiErr.message : String(openaiErr);
            streamErrors.openai = msg;
            console.warn('Spotlight stream: GPT-4o-mini also failed:', msg);
          }
        }

        // 2b) Truncated stream (e.g. token cap hit mid-JSON): the opener
        // arrived but the rest didn't. Top up from the buffered path, skipping
        // the topics already shown.
        if (collected.length > 0 && collected.length < MIN_COMPLETE_TOPICS) {
          console.warn(`Spotlight stream: only ${collected.length} topic(s) streamed — topping up from non-streaming`);
          const fb = await generateTopicsNonStreaming(systemPrompt, userContent);
          for (const topic of (fb.topics ?? []).slice(collected.length)) {
            const scrubbed = scrubTopicSignoffs(topic);
            collected.push(scrubbed);
            emit({ type: 'topic', data: scrubbed });
          }
        }

        // 3) Non-streaming fallback. Some environments (Vercel/Turbopack edge
        // cases, SDK quirks) refuse to deliver streamed chunks even when the
        // same providers work fine for buffered calls. If we got zero topics
        // from streaming, run the non-streaming path and emit the whole batch
        // at once. The user loses the progressive-render UX but gets working
        // AI commentary instead of falling back to templates.
        let usedFallback = false;
        let fallbackErr: string | undefined;
        if (collected.length === 0) {
          console.warn('Spotlight stream: zero topics from streaming, falling back to non-streaming');
          const fb = await generateTopicsNonStreaming(systemPrompt, userContent);
          if (fb.topics && fb.topics.length > 0) {
            usedFallback = true;
            for (const topic of fb.topics) {
              const scrubbed = scrubTopicSignoffs(topic);
              collected.push(scrubbed);
              emit({ type: 'topic', data: scrubbed });
            }
          } else {
            fallbackErr = `non-streaming also empty (gemini: ${fb.errors.gemini ?? 'ok'}, openai: ${fb.errors.openai ?? 'ok'})`;
          }
        }

        if (collected.length === 0) {
          emit({
            type: 'error',
            message: 'All AI providers unavailable — client will use templates',
            details: { gemini: streamErrors.gemini, openai: streamErrors.openai, fallback: fallbackErr },
          });
          return;
        }
        emit({ type: 'done' });
        // Cache the full result so subsequent (streaming or not) calls return
        // instantly — but never cache a cut-off show, or it sticks for 7 days.
        if (collected.length < MIN_COMPLETE_TOPICS) return;
        try {
          await setCache(key, collected);
        } catch (cacheErr) {
          console.warn('Spotlight stream: cache write failed:', cacheErr instanceof Error ? cacheErr.message : cacheErr);
        }
        if (usedFallback) {
          console.warn('Spotlight stream: served from non-streaming fallback', { streamErrors });
        }
      });
    }

    // ── Non-streaming path (preserved as fallback for callers that don't request stream) ──
    const { topics, errors } = await generateTopicsNonStreaming(systemPrompt, userContent);
    if (!topics || topics.length === 0) {
      return NextResponse.json(
        { error: 'All AI providers unavailable — client will use templates', details: errors },
        { status: 503 },
      );
    }

    // Cache the result persistently (complete shows only)
    const scrubbedTopics = topics.map(scrubTopicSignoffs);
    if (scrubbedTopics.length >= MIN_COMPLETE_TOPICS) await setCache(key, scrubbedTopics);

    return NextResponse.json({ topics: scrubbedTopics });
  } catch (err) {
    console.error('Spotlight API error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 },
    );
  }
}
