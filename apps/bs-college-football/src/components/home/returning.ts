import { STORAGE_PREFIX } from '@/lib/config';

/**
 * Whether this visitor already has a league: one saved in this browser, or one
 * on the account they are signed in to. The front page then opens on the
 * leagues and leaves the pitch out, the way BS Football opens on the team.
 *
 * The answer is kept in storage so the root layout's inline script can set
 * `data-returning` on the root element before the first paint; globals.css
 * hides the hero under it.
 */
const RETURNING_KEY = `${STORAGE_PREFIX}returning`;
const has = { device: false, account: false };

export function markReturning(where: keyof typeof has, value: boolean): void {
  has[where] = value;
  const returning = has.device || has.account;
  document.documentElement.toggleAttribute('data-returning', returning);
  try {
    if (returning) localStorage.setItem(RETURNING_KEY, '1');
    else localStorage.removeItem(RETURNING_KEY);
  } catch { /* storage can be blocked */ }
}
