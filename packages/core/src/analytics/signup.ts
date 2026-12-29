/**
 * @bs/core/analytics/signup — which surface sent a player to /login, and
 * whether they came out the other side with an account.
 *
 * Every in-app link to /login carries `?src=<source>` (the same idea as
 * `?from=` on /pricing, see ./paywall.ts). The login page fires
 * `login_viewed { src }`, and each attempt (a Google / Discord hand-off, an
 * email form submit) is remembered on the device so the `signup_completed`
 * event fired on the first signed-in load can say where it started, even after
 * a round trip to an OAuth provider or an email confirmation link.
 *
 * /admin/analytics "Sign-up sources" reads these (admin_signup_sources,
 * migration 20261219_signup_sources).
 *
 * No React or Next imports, so stores and unit tests can use it.
 */

export type SignupSource =
  | 'sidebar'
  | 'sidebar_signout'
  | 'settings'
  | 'home'
  | 'game_ticker'
  | 'gm_call'
  | 'incoming_call'
  | 'spotlight_audio'
  | 'spotlight_poster'
  | 'spotlight_callin'
  | 'mock_results'
  | 'my_mocks'
  | 'pricing'
  // Guest prompts (GuestBackupPrompt): the banner by moment, and the season modal
  | 'backup_first_game'
  | 'backup_returning'
  | 'backup_season'
  | 'season_modal'
  // Football's in-place Premium offer, and its free account offer for guests
  | 'upgrade_offer'
  | 'guest_champion'
  | 'guest_clinch';

export type SignupMethod = 'google' | 'discord' | 'email';

const SRC_RE = /^[a-z0-9_]{1,40}$/;

/** `src` as read on /login: a valid slug, `none` without one, else `unknown`. */
export function signupSrcParam(raw: string | null | undefined): string {
  if (raw == null || raw === '') return 'none';
  return SRC_RE.test(raw) ? raw : 'unknown';
}

/**
 * The /login link for a placement: `/login?src=<source>` plus any extra query
 * params (`mode`, `reason`, `next`). Values are URL-encoded here, so pass
 * `next` as a plain path.
 */
export function loginHref(src: SignupSource | (string & {}), extra?: Record<string, string | undefined>): string {
  const slug = src.toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 40) || 'unknown';
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(extra ?? {})) if (v) params.set(k, v);
  params.set('src', slug);
  return `/login?${params.toString()}`;
}

/** An error code safe to log: a short slug, never free text (which can hold an email). */
export function signupErrorCode(err: unknown): string {
  const e = err as { code?: unknown; status?: unknown } | null;
  if (typeof e?.code === 'string' && /^[a-z0-9_]{1,60}$/i.test(e.code)) return e.code.toLowerCase();
  if (typeof e?.status === 'number') return `http_${e.status}`;
  return 'unknown';
}

const ATTEMPT_KEY = 'bsgm.signup.attempt';
/** An email confirmation link can sit in an inbox for a while. */
const ATTEMPT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface SignupAttempt {
  src: string;
  method: SignupMethod;
}

/** Remember the attempt that is about to leave the page (OAuth hand-off, email submit). */
export function noteSignupAttempt(attempt: SignupAttempt, now: number = Date.now()): void {
  try {
    localStorage.setItem(ATTEMPT_KEY, JSON.stringify({ ...attempt, at: now }));
  } catch { /* private mode: the completion is logged with src 'unknown' */ }
}

/** The remembered attempt, cleared as it is read. Null when there is none or it is stale. */
export function takeSignupAttempt(now: number = Date.now()): SignupAttempt | null {
  try {
    const raw = localStorage.getItem(ATTEMPT_KEY);
    if (!raw) return null;
    localStorage.removeItem(ATTEMPT_KEY);
    const v = JSON.parse(raw) as { src?: unknown; method?: unknown; at?: unknown };
    if (typeof v.at !== 'number' || now - v.at > ATTEMPT_TTL_MS || now < v.at - 60_000) return null;
    if (v.method !== 'google' && v.method !== 'discord' && v.method !== 'email') return null;
    return { src: signupSrcParam(typeof v.src === 'string' ? v.src : null), method: v.method };
  } catch {
    return null;
  }
}
