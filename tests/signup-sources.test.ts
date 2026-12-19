import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loginHref, noteSignupAttempt, signupErrorCode, signupSrcParam, takeSignupAttempt } from '@bs/core/analytics/signup';

// The test runtime's own localStorage has no working methods, so give the module a plain in-memory one.
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, String(v)); },
  removeItem: (k: string) => { mem.delete(k); },
  clear: () => mem.clear(),
});
afterAll(() => vi.unstubAllGlobals());

describe('sign-up sources', () => {
  beforeEach(() => mem.clear());

  it('builds /login links with a source and encoded extras', () => {
    expect(loginHref('sidebar')).toBe('/login?src=sidebar');
    const href = loginHref('backup_first_game', { mode: 'signup', reason: 'backup', next: '/pricing?intent=checkout&from=sidebar' });
    const params = new URL(href, 'https://x.test').searchParams;
    expect(params.get('src')).toBe('backup_first_game');
    expect(params.get('mode')).toBe('signup');
    expect(params.get('next')).toBe('/pricing?intent=checkout&from=sidebar');
    expect(loginHref('mock_results', { mode: undefined, reason: 'mock' })).toBe('/login?reason=mock&src=mock_results');
  });

  it('reads ?src= as a slug, none or unknown', () => {
    expect(signupSrcParam('sidebar')).toBe('sidebar');
    expect(signupSrcParam(null)).toBe('none');
    expect(signupSrcParam('')).toBe('none');
    expect(signupSrcParam('a@b.com')).toBe('unknown');
  });

  it('logs an error code, never free text', () => {
    expect(signupErrorCode({ code: 'email_not_confirmed', message: 'x@y.com is not confirmed' })).toBe('email_not_confirmed');
    expect(signupErrorCode({ status: 429, message: 'rate limit for x@y.com' })).toBe('http_429');
    expect(signupErrorCode(new Error('x@y.com'))).toBe('unknown');
    expect(signupErrorCode({ code: 'has spaces and x@y.com' })).toBe('unknown');
  });

  it('remembers one attempt across a round trip, once', () => {
    noteSignupAttempt({ src: 'season_modal', method: 'google' }, 1_000);
    expect(takeSignupAttempt(60_000)).toEqual({ src: 'season_modal', method: 'google' });
    expect(takeSignupAttempt(60_000)).toBeNull();
  });

  it('drops a stale or malformed attempt', () => {
    noteSignupAttempt({ src: 'sidebar', method: 'email' }, 0);
    expect(takeSignupAttempt(8 * 24 * 60 * 60 * 1000)).toBeNull();
    localStorage.setItem('bsgm.signup.attempt', '{"src":"sidebar","method":"carrier-pigeon","at":5}');
    expect(takeSignupAttempt(10)).toBeNull();
    localStorage.setItem('bsgm.signup.attempt', 'not json');
    expect(takeSignupAttempt(10)).toBeNull();
  });
});
