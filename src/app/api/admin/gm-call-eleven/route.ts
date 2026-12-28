import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { createClient as createSupabaseServer } from '@bs/core/supabase/server';
import { getServiceClient, readCredits } from '@bs/core/podcast';
import {
  ELEVEN_AGENT_NAME,
  ELEVEN_AGENT_TAG,
  buildElevenAgent,
  buildElevenTool,
  elevenOverrides,
  readElevenChoice,
} from '@/lib/gmCall/elevenSpike';

/**
 * /api/admin/gm-call-eleven — the admin test page's ElevenLabs call (admin only).
 *
 * POST { voiceId?, tts?, speed?, llm? } → { signedUrl, overrides, agentId,
 * voiceId, tts, speed, llm, setupMs, saved }.
 *
 * The GM is one saved agent on the shared ElevenLabs account. This route finds
 * it by name, creates it (and its set_offer tool) the first time, and re-saves
 * both when the config in ../../../../lib/gmCall/elevenSpike.ts has changed
 * since (the agent carries a tag with a hash of that config). So there is no
 * agent id to put in an env var, and a prompt change ships with a deploy.
 *
 * The browser then opens the signed WebSocket URL itself. The API key and the
 * agent setup stay on the server; a signed URL starts one call and expires in
 * minutes. Calls bill the ElevenLabs account by the minute, plus the text model.
 */

const API = 'https://api.elevenlabs.io/v1/convai';

async function requireAdmin() {
  const authClient = await createSupabaseServer();
  const { data: { user } } = await authClient.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: 'Not authenticated' }, { status: 401 }) };
  const credits = await readCredits(getServiceClient(), user.id, user.created_at);
  if (!credits.isAdmin) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { user };
}

class ElevenError extends Error {}

async function eleven<T>(apiKey: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'xi-api-key': apiKey, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => null)) as (T & { detail?: unknown }) | null;
  if (!res.ok || !json) {
    const d = json?.detail as { message?: string; status?: string } | string | undefined;
    const detail = typeof d === 'string' ? d : d?.message ?? d?.status ?? JSON.stringify(d ?? null).slice(0, 300);
    throw new ElevenError(`${method} ${path.split('?')[0]} → ${res.status}: ${detail}`);
  }
  return json;
}

/** Changes whenever the agent or its tool would. */
function configTag(): string {
  const body = JSON.stringify([buildElevenAgent('tool'), buildElevenTool()]);
  return `cfg-${createHash('sha256').update(body).digest('hex').slice(0, 12)}`;
}

/** The agent this server instance last saw up to date, to skip the lookup on later calls. */
let known: { agentId: string; tag: string } | null = null;

interface AgentSummary { agent_id: string; name: string; tags?: string[] }
interface AgentDetail { conversation_config?: { agent?: { prompt?: { tool_ids?: string[] } } } }

/** Finds the test agent, creating or re-saving it when needed. Returns its id and whether anything was written. */
async function ensureAgent(apiKey: string): Promise<{ agentId: string; saved: 'created' | 'updated' | null }> {
  const tag = configTag();
  if (known?.tag === tag) return { agentId: known.agentId, saved: null };

  const list = await eleven<{ agents: AgentSummary[] }>(apiKey, 'GET', `/agents?page_size=100&search=${encodeURIComponent(ELEVEN_AGENT_NAME)}`);
  const found = list.agents.find(a => a.name === ELEVEN_AGENT_NAME);
  const tags = [ELEVEN_AGENT_TAG, tag];

  if (!found) {
    const tool = await eleven<{ id: string }>(apiKey, 'POST', '/tools', buildElevenTool());
    const made = await eleven<{ agent_id: string }>(apiKey, 'POST', '/agents/create', { name: ELEVEN_AGENT_NAME, tags, ...buildElevenAgent(tool.id) });
    known = { agentId: made.agent_id, tag };
    return { agentId: made.agent_id, saved: 'created' };
  }

  if (found.tags?.includes(tag)) {
    known = { agentId: found.agent_id, tag };
    return { agentId: found.agent_id, saved: null };
  }

  // The config changed since this agent was saved: update its tool in place, then the agent.
  const detail = await eleven<AgentDetail>(apiKey, 'GET', `/agents/${found.agent_id}`);
  let toolId = detail.conversation_config?.agent?.prompt?.tool_ids?.[0];
  if (toolId) await eleven(apiKey, 'PATCH', `/tools/${toolId}`, buildElevenTool());
  else toolId = (await eleven<{ id: string }>(apiKey, 'POST', '/tools', buildElevenTool())).id;
  await eleven(apiKey, 'PATCH', `/agents/${found.agent_id}`, { name: ELEVEN_AGENT_NAME, tags, ...buildElevenAgent(toolId) });
  known = { agentId: found.agent_id, tag };
  return { agentId: found.agent_id, saved: 'updated' };
}

export async function POST(request: Request) {
  const gate = await requireAdmin();
  if (gate.error) return gate.error;

  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return NextResponse.json({ error: 'ELEVENLABS_API_KEY is not set' }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const choice = readElevenChoice(body);

  const startedAt = Date.now();
  try {
    const { agentId, saved } = await ensureAgent(apiKey);
    const { signed_url } = await eleven<{ signed_url: string }>(apiKey, 'GET', `/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`);
    return NextResponse.json({
      signedUrl: signed_url,
      overrides: elevenOverrides(choice),
      agentId,
      ...choice,
      saved,
      setupMs: Date.now() - startedAt,
    });
  } catch (err) {
    known = null;
    const detail = err instanceof Error ? err.message : 'unknown error';
    console.error('[gm-call-eleven] setup failed:', detail);
    // ElevenLabs answers 401 quota_exceeded when the shared account is out of credits.
    return NextResponse.json({ error: 'Could not start the ElevenLabs call', detail }, { status: 502 });
  }
}
