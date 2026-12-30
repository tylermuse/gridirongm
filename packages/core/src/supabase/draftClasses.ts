/**
 * @bs/core/supabase/draft-classes — the one link between BS College Football
 * and BS Football accounts: a draft class exported in the college game is
 * saved to the signed-in user's `draft_classes` rows, and BS Football lists
 * those rows on its import screen.
 *
 * Nothing else is shared between the two games' saves. Every function here
 * is guarded: signed out, Supabase not configured, the table not created yet,
 * or a network failure all come back as a plain result, never a throw, so the
 * college export still downloads its file and the BS Football import screen
 * still takes a file by hand.
 */
import { createClient } from './client';
import { decodeSave, encodeSave } from './cloudSaves';

const TABLE = 'draft_classes';
/** The largest encoded class we will send. A 314-player class is about 30-60 KB encoded. */
export const MAX_DRAFT_CLASS_CHARS = 2 * 1024 * 1024;
/** How many saved classes the import screen lists, newest first. */
export const DRAFT_CLASS_LIST_LIMIT = 20;

export interface SavedDraftClass {
  id: string;
  leagueId: string;
  leagueName: string;
  season: number;
  draftYear: number;
  createdAt: string;
}

export type DraftClassSaveResult = { ok: true } | { ok: false; reason: 'signed-out' | 'too-large' | 'failed' };

async function signedInClient() {
  const client = createClient();
  if (!client) return null;
  try {
    const { data } = await client.auth.getUser();
    return data?.user?.id ? { client, userId: data.user.id } : null;
  } catch {
    return null;
  }
}

/** Save (or replace) the class for one college league and draft year. `json` is the serialized bs-draft-class file. */
export async function saveDraftClass(input: { leagueId: string; leagueName: string; season: number; draftYear: number; json: string }): Promise<DraftClassSaveResult> {
  try {
    const session = await signedInClient();
    if (!session) return { ok: false, reason: 'signed-out' };
    const payload = await encodeSave(input.json);
    if (payload.length > MAX_DRAFT_CLASS_CHARS) return { ok: false, reason: 'too-large' };
    const { error } = await session.client.from(TABLE).upsert(
      {
        user_id: session.userId,
        league_id: input.leagueId,
        league_name: input.leagueName.slice(0, 120),
        season: input.season,
        draft_year: input.draftYear,
        payload,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,league_id,draft_year' },
    );
    return error ? { ok: false, reason: 'failed' } : { ok: true };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** The signed-in user's saved classes, newest first, without their payloads. Empty when signed out or on any failure. */
export async function listDraftClasses(): Promise<SavedDraftClass[]> {
  try {
    const session = await signedInClient();
    if (!session) return [];
    const { data, error } = await session.client
      .from(TABLE)
      .select('id, league_id, league_name, season, draft_year, created_at')
      .eq('user_id', session.userId)
      .order('created_at', { ascending: false })
      .limit(DRAFT_CLASS_LIST_LIMIT);
    if (error || !Array.isArray(data)) return [];
    return data.map(r => ({ id: r.id, leagueId: r.league_id, leagueName: r.league_name, season: r.season, draftYear: r.draft_year, createdAt: r.created_at }));
  } catch {
    return [];
  }
}

/** The serialized bs-draft-class file for one saved class, or null if it cannot be read. */
export async function loadDraftClass(id: string): Promise<string | null> {
  try {
    const session = await signedInClient();
    if (!session) return null;
    const { data, error } = await session.client.from(TABLE).select('payload').eq('user_id', session.userId).eq('id', id).maybeSingle();
    if (error || !data || typeof data.payload !== 'string') return null;
    return await decodeSave(data.payload);
  } catch {
    return null;
  }
}
