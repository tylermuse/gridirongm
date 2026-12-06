/**
 * "Save this mock" on the /mock-draft results screen, and My Mocks.
 *
 * Signed in: the mock goes straight into `public.saved_mocks` (owner-only RLS,
 * supabase/migrations/20261206_saved_mocks.sql).
 *
 * Guest: the mock is stashed in localStorage before they leave for sign-up
 * (Google sign-in is a full-page redirect), and PendingMockSaver writes it the
 * first time it sees a signed-in user, wherever they land. So a guest who saves,
 * signs up and comes back finds it in My Mocks with no extra clicks.
 */

import { createClient } from '@bs/core/supabase/client';

export interface SavedMockPick {
  pick: number;
  round: number;
  pid: number;
  name: string;
  pos: string;
  college: string;
  grade: string;
}

export interface SavedMockInput {
  /** Team abbrev, e.g. 'LV'. */
  team: string;
  picks: SavedMockPick[];
  grade: string | null;
  /** The finished mock's share query (encodeShareQuery), without the leading `?`. */
  shareParams: string;
}

export interface SavedMock extends SavedMockInput {
  id: string;
  createdAt: string;
}

const PENDING_KEY = 'bs-pending-mock';
/** Window event fired after a stashed mock is saved, with its shareParams as detail, so an open results screen shows it as saved. */
export const MOCK_SAVED_EVENT = 'bs-mock-saved';
/** A stash older than this is from an abandoned sign-up, not this one. */
const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type SaveResult = { ok: true } | { ok: false; reason: 'signed-out' | 'unconfigured' | 'error' };

export async function saveMock(input: SavedMockInput): Promise<SaveResult> {
  const supabase = createClient();
  if (!supabase) return { ok: false, reason: 'unconfigured' };
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) return { ok: false, reason: 'signed-out' };
  const { error } = await supabase.from('saved_mocks').insert({
    user_id: userId,
    team: input.team,
    picks: input.picks,
    grade: input.grade,
    share_params: input.shareParams,
  });
  if (error) {
    console.error('[savedMocks] save failed:', error.message);
    return { ok: false, reason: 'error' };
  }
  return { ok: true };
}

/** The signed-in user's saved mocks, newest first; null when they can't be read. */
export async function listMocks(): Promise<SavedMock[] | null> {
  const supabase = createClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('saved_mocks')
    .select('id, team, picks, grade, share_params, created_at')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error || !data) return null;
  return data.map((row) => ({
    id: row.id as string,
    team: row.team as string,
    picks: (row.picks ?? []) as SavedMockPick[],
    grade: (row.grade ?? null) as string | null,
    shareParams: row.share_params as string,
    createdAt: row.created_at as string,
  }));
}

/* ─── Guest stash ─────────────────────────────────────────────── */

export function stashPendingMock(input: SavedMockInput, now = Date.now()): void {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ ...input, stashedAt: now }));
  } catch {
    /* storage unavailable: the mock is still in the share link */
  }
}

export function readPendingMock(now = Date.now()): SavedMockInput | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedMockInput> & { stashedAt?: number };
    if (!parsed.stashedAt || now - parsed.stashedAt > PENDING_MAX_AGE_MS) {
      localStorage.removeItem(PENDING_KEY);
      return null;
    }
    if (typeof parsed.team !== 'string' || typeof parsed.shareParams !== 'string' || !Array.isArray(parsed.picks)) {
      return null;
    }
    return { team: parsed.team, picks: parsed.picks, grade: parsed.grade ?? null, shareParams: parsed.shareParams };
  } catch {
    return null;
  }
}

export function clearPendingMock(): void {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}

// One flush per page load, however many times the saver mounts (StrictMode, remounts).
let flushing: Promise<SavedMockInput | null> | null = null;

/**
 * Save the stashed guest mock now that someone is signed in. Resolves with the
 * mock that was saved, or null when there was nothing to save or it failed (a
 * failed save stays stashed for the next page load).
 */
export function flushPendingMock(): Promise<SavedMockInput | null> {
  flushing ??= (async () => {
    const pending = readPendingMock();
    if (!pending) return null;
    const res = await saveMock(pending);
    if (!res.ok) return null;
    clearPendingMock();
    try {
      window.dispatchEvent(new CustomEvent(MOCK_SAVED_EVENT, { detail: pending.shareParams }));
    } catch {
      /* not in a browser */
    }
    return pending;
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}
