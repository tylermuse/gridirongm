'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@bs/core/supabase/client';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { trackEvent } from '@bs/core/analytics/track';
import { noteSignupAttempt, signupErrorCode, signupSrcParam, type SignupMethod } from '@bs/core/analytics/signup';

// What ?error= from /api/auth/callback means, for the funnel and the player.
const CALLBACK_ERRORS = new Set(['missing_code', 'exchange_failed', 'callback_failed']);

// Whitelist of relative paths the login flow may redirect to after a
// successful sign-in. Prevents open-redirect attacks via ?next= URLs.
function safeNextPath(raw: string | null): string {
  if (!raw) return '/';
  // Must be a relative path on this origin. Reject schemes, // prefixes,
  // and anything that doesn't start with a single slash.
  if (!raw.startsWith('/')) return '/';
  if (raw.startsWith('//')) return '/';
  // Strip any whitespace / control chars defensively.
  return raw.length < 2048 ? raw : '/';
}

// Discord sign-in is hidden: Supabase's Discord provider credentials are
// rejected (invalid_client), so every attempt fails. Flip to true once the
// client ID and secret are fixed in Supabase > Auth > Providers > Discord.
const DISCORD_SIGN_IN_ENABLED = false;

export default function LoginPage() {
  // Suspense wrapper is required by Next.js when the inner component calls
  // useSearchParams(), so that the page can statically prerender without
  // bailing out on the search-params dependency.
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#f0f4f8' }}>
          <div className="text-sm text-[var(--text-sec)]">Loading…</div>
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get('next'));
  const { user } = useSubscription();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // ?mode=signup opens on "Create your account" (the guest backup prompt sends
  // people here to make one); ?reason=backup says why they were sent.
  const [isSignUp, setIsSignUp] = useState(() => searchParams.get('mode') === 'signup');
  const forBackup = searchParams.get('reason') === 'backup';
  // ?reason=mock: "Save this mock" on /mock-draft sent a guest here (the mock is stashed until they're signed in).
  const forMock = searchParams.get('reason') === 'mock';
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Which OAuth provider we're handing off to. The redirect to Google/Discord
  // can take a second or two with nothing on screen, so players clicked again
  // (106 devices logged a dead "Continue with Google" click in 30 days, though
  // most did end up signed in, Tyler 11/14). Show the hand-off and block repeats.
  const [oauthPending, setOauthPending] = useState<'google' | 'discord' | null>(null);
  // Coming Back from the provider restores this page from the back/forward
  // cache with the buttons still disabled; re-enable them.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) setOauthPending(null); };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);
  const [message, setMessage] = useState<string | null>(null);
  // The address a confirmation link was sent to (or that a sign-in said is
  // still unconfirmed). While set, "Resend email" is offered: the built-in
  // mailer drops messages past its hourly limit, and a player whose link never
  // arrived had no way to ask for another (in-game report, 12/03).
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  // Supabase allows one confirmation email a minute per address; count the
  // wait down on the button instead of letting the click fail.
  const [resendWait, setResendWait] = useState(0);

  // Funnel events for /admin/analytics "Sign-up sources": which link sent the
  // player here (?src=, 'none' without one) rides on every event, so the page
  // can show where people drop between a prompt and an account.
  const src = signupSrcParam(searchParams.get('src'));
  const mode = isSignUp ? 'signup' : 'signin';
  const callbackError = searchParams.get('error');
  const callbackFailed = callbackError !== null && CALLBACK_ERRORS.has(callbackError);
  const viewedRef = useRef(false);
  useEffect(() => {
    if (viewedRef.current) return;
    viewedRef.current = true;
    trackEvent('login_viewed', { src, mode, reason: searchParams.get('reason') ?? 'none' });
    // The OAuth / confirmation-link round trip ended back here without a session.
    if (callbackFailed) trackEvent('signup_error', { src, mode, method: 'callback', code: callbackError });
    // Once per visit: the values are read from the URL the page opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // "Picked email" = first touch of the form; Google and Discord log it on click.
  const emailTouchedRef = useRef(false);
  const onEmailTouch = () => {
    if (emailTouchedRef.current) return;
    emailTouchedRef.current = true;
    trackEvent('signup_method_clicked', { src, mode, method: 'email' });
  };
  const trackError = (method: SignupMethod, err: unknown) =>
    // Code only: Supabase's messages are free text and the email must never be logged.
    trackEvent('signup_error', { src, mode, method, code: signupErrorCode(err) });
  useEffect(() => {
    if (resendWait <= 0) return;
    const t = setTimeout(() => setResendWait(w => w - 1), 1000);
    return () => clearTimeout(t);
  }, [resendWait]);

  const supabase = createClient();

  // Already logged in — redirect to the next destination (or home).
  if (user) {
    router.push(next);
    return null;
  }

  // Supabase not configured
  if (!supabase) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#f0f4f8' }}>
        <div className="text-center">
          <h1 className="text-2xl font-black mb-4">Auth Not Configured</h1>
          <p className="text-[var(--text-sec)] mb-4">Supabase environment variables are not set.</p>
          <button onClick={() => router.push('/')} className="text-blue-600 hover:underline">← Back to game</button>
        </div>
      </div>
    );
  }

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setConfirmEmail(null);
    setLoading(true);
    onEmailTouch();
    trackEvent('signup_submitted', { src, mode, method: 'email' });
    noteSignupAttempt({ src, method: 'email' });

    try {
      if (isSignUp) {
        const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(next)}` },
        });
        if (signUpError) throw signUpError;
        // Signed in on the spot (email confirmation switched off in Supabase).
        if (signUpData?.session) {
          router.push(next);
          return;
        }
        trackEvent('signup_confirmation_sent', { src, method: 'email' });
        setMessage('Check your email for a confirmation link.');
        setConfirmEmail(email);
        setResendWait(60);
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signInError) {
          // Signed up but never confirmed: this is where a player whose link
          // never arrived ends up, so offer another one here too.
          if (signInError.code === 'email_not_confirmed' || /email not confirmed/i.test(signInError.message)) {
            setConfirmEmail(email);
          }
          throw signInError;
        }
        router.push(next);
      }
    } catch (err: unknown) {
      trackError('email', err);
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!confirmEmail || resending || resendWait > 0) return;
    setError(null);
    setResending(true);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: confirmEmail,
        options: { emailRedirectTo: `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(next)}` },
      });
      if (resendError) throw resendError;
      trackEvent('signup_confirmation_sent', { src, method: 'email', resend: true });
      setMessage(`Confirmation email sent again to ${confirmEmail}. Check your spam folder too.`);
      setResendWait(60);
    } catch (err: unknown) {
      trackError('email', err);
      setError(err instanceof Error ? err.message : 'Could not resend the email. Try again in a few minutes.');
    } finally {
      setResending(false);
    }
  };

  const handleOAuth = async (provider: 'google' | 'discord') => {
    if (oauthPending) return;
    setError(null);
    setOauthPending(provider);
    trackEvent('signup_method_clicked', { src, mode, method: provider });
    trackEvent('signup_submitted', { src, mode, method: provider });
    noteSignupAttempt({ src, method: provider });
    // Pass `next` through to the OAuth callback so it can forward to the
    // correct landing page after the code exchange.
    const callback = `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(next)}`;
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: callback },
    });
    if (oauthError) {
      trackError(provider, oauthError);
      setError(oauthError.message);
      setOauthPending(null);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#f0f4f8' }}>
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-black">
            <span className="text-blue-600">BS</span> Football
          </h1>
          <p className="text-[var(--text-sec)] mt-2">
            {isSignUp ? 'Create your account' : 'Sign in to your account'}
          </p>
          {forBackup && (
            <p className="text-sm text-[var(--text-sec)] mt-2 px-4">
              Your franchise will be backed up to your account as soon as you&apos;re signed in. It stays on this device too.
            </p>
          )}
          {forMock && (
            <p className="text-sm text-[var(--text-sec)] mt-2 px-4">
              Your mock draft will be saved to My Mocks as soon as you&apos;re signed in.
            </p>
          )}
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-[var(--border)] p-8">
          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>
          )}
          {callbackFailed && !error && !message && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 text-red-700 text-sm">
              That sign-in didn&apos;t finish. Please try again.
            </div>
          )}
          {message && (
            <div className="mb-4 p-3 rounded-lg bg-green-50 text-green-700 text-sm">{message}</div>
          )}
          {confirmEmail && (
            <div className="mb-4 text-sm text-[var(--text-sec)]">
              Didn&apos;t get the email?{' '}
              <button
                type="button"
                onClick={handleResend}
                disabled={resending || resendWait > 0}
                className="text-blue-600 font-medium hover:underline disabled:text-[var(--text-sec)] disabled:no-underline disabled:cursor-default"
              >
                {resending ? 'Sending…' : resendWait > 0 ? `Resend email (${resendWait}s)` : 'Resend email'}
              </button>
            </div>
          )}

          {/* OAuth buttons */}
          <div className="flex flex-col gap-3 mb-6">
            <button
              onClick={() => handleOAuth('google')}
              disabled={oauthPending !== null}
              aria-busy={oauthPending === 'google'}
              className="disabled:opacity-60 disabled:cursor-wait flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-lg border border-[var(--border)] bg-white hover:bg-gray-50 text-sm font-medium transition-colors"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
              {oauthPending === 'google' ? 'Taking you to Google…' : 'Continue with Google'}
            </button>
            {DISCORD_SIGN_IN_ENABLED && <button
              onClick={() => handleOAuth('discord')}
              disabled={oauthPending !== null}
              aria-busy={oauthPending === 'discord'}
              className="disabled:opacity-60 disabled:cursor-wait flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-lg border border-[var(--border)] bg-[#5865F2] hover:bg-[#4752C4] text-white text-sm font-medium transition-colors"
            >
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>
              {oauthPending === 'discord' ? 'Taking you to Discord…' : 'Continue with Discord'}
            </button>}
          </div>

          <div className="relative mb-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-[var(--border)]" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-white px-2 text-[var(--text-sec)]">or</span>
            </div>
          </div>

          {/* Email/password form */}
          <form onSubmit={handleEmailAuth} className="flex flex-col gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-sec)] mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                onFocus={onEmailTouch}
                required
                className="w-full px-3 py-2 rounded-lg border border-[var(--border)] text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="you@example.com"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-sec)] mb-1">Password</label>
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                onFocus={onEmailTouch}
                required
                minLength={6}
                className="w-full px-3 py-2 rounded-lg border border-[var(--border)] text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="••••••••"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-lg bg-blue-600 text-white text-sm font-bold hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {loading ? 'Loading...' : isSignUp ? 'Create Account' : 'Sign In'}
            </button>
          </form>

          {/* The game's menu has a single "Sign Up Free" button, so this is how
              an existing player gets to sign-in: a full-width tap target. */}
          <button
            type="button"
            onClick={() => { setIsSignUp(v => !v); setError(null); }}
            className="mt-4 w-full min-h-11 rounded-lg border border-[var(--border)] text-sm text-[var(--text-sec)] hover:bg-gray-50 transition-colors"
          >
            {isSignUp ? 'Already have an account? ' : 'No account? '}
            <span className="text-blue-600 font-bold">{isSignUp ? 'Sign in' : 'Create one'}</span>
          </button>
        </div>

        <div className="text-center mt-6">
          <button
            onClick={() => router.push('/')}
            className="text-sm text-[var(--text-sec)] hover:text-[var(--text)] transition-colors"
          >
            Continue without an account →
          </button>
        </div>
      </div>
    </div>
  );
}
