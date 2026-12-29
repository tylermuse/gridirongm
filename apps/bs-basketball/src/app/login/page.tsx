'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@bs/core/supabase/client';
import { Button } from '@/components/ui/Button';
import { trackEvent } from '@bs/core/analytics/track';
import { noteSignupAttempt, signupErrorCode, signupSrcParam } from '@bs/core/analytics/signup';

/**
 * /login — optional sign-in for the global GM leaderboard (parity 3.3) AND
 * the gateway used by the Stripe pricing flow. The game is fully playable
 * logged-out; signing in lets your franchise appear on the leaderboard and
 * connects a Supabase customer for billing.
 *
 * Honors a `?next=` query param (whitelisted to relative paths) so the pricing
 * page can chain through here on the "Upgrade" CTA: /pricing → /login?next=/
 * pricing?intent=checkout → /pricing auto-fires the Stripe checkout. Defaults
 * to /gm-rankings when no `next` is set, mirroring the original behavior.
 */
function safeNextPath(raw: string | null): string {
  if (!raw) return '/gm-rankings';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/gm-rankings';
  return raw.length < 2048 ? raw : '/gm-rankings';
}

// Discord sign-in is hidden: Supabase's Discord provider credentials are
// rejected (invalid_client), so every attempt fails. Flip to true once the
// client ID and secret are fixed in Supabase > Auth > Providers > Discord.
const DISCORD_SIGN_IN_ENABLED = false;

export default function LoginPage() {
  // useSearchParams forces a client bailout — wrap in Suspense so `next build`
  // can still prerender the route.
  return (
    <Suspense fallback={<main className="max-w-sm mx-auto p-3 sm:p-5 md:p-8 text-sm text-[var(--text-sec)]">Loading…</main>}>
      <LoginContent />
    </Suspense>
  );
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get('next'));
  // ?mode=signup opens on "Create account" (the guest backup banner sends
  // people here to make one); ?reason=backup says why they were sent.
  const [mode, setMode] = useState<'in' | 'up'>(() => (searchParams.get('mode') === 'signup' ? 'up' : 'in'));
  const forBackup = searchParams.get('reason') === 'backup';
  // Funnel events for /admin/analytics "Sign-up sources" (same names as Football's /login).
  const src = signupSrcParam(searchParams.get('src'));
  const funnelMode = mode === 'up' ? 'signup' : 'signin';
  const viewedRef = useRef(false);
  useEffect(() => {
    if (viewedRef.current) return;
    viewedRef.current = true;
    trackEvent('login_viewed', { src, mode: funnelMode, reason: searchParams.get('reason') ?? 'none' });
    // Once per visit: the values are read from the URL the page opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sb = createClient();
  const unconfigured = !sb;

  async function emailAuth() {
    if (!sb) return;
    setBusy(true); setMsg(null);
    trackEvent('signup_method_clicked', { src, mode: funnelMode, method: 'email' });
    trackEvent('signup_submitted', { src, mode: funnelMode, method: 'email' });
    noteSignupAttempt({ src, method: 'email' });
    try {
      if (mode === 'up') {
        const { error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(next)}` } });
        // Code only: the message is free text and the email must never be logged.
        if (error) trackEvent('signup_error', { src, mode: funnelMode, method: 'email', code: signupErrorCode(error) });
        else trackEvent('signup_confirmation_sent', { src, method: 'email' });
        setMsg(error ? error.message : 'Check your email to confirm, then sign in.');
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) {
          trackEvent('signup_error', { src, mode: funnelMode, method: 'email', code: signupErrorCode(error) });
          setMsg(error.message);
        } else router.push(next);
      }
    } finally { setBusy(false); }
  }

  async function oauth(provider: 'google' | 'discord') {
    if (!sb) return;
    trackEvent('signup_method_clicked', { src, mode: funnelMode, method: provider });
    trackEvent('signup_submitted', { src, mode: funnelMode, method: provider });
    noteSignupAttempt({ src, method: provider });
    await sb.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(next)}` },
    });
  }

  return (
    <main className="max-w-sm mx-auto p-3 sm:p-5 md:p-8">
      <Link href="/" className="text-sm font-semibold opacity-70 hover:opacity-100">← Home</Link>
      <h1 className="text-3xl font-extrabold mt-2 mb-1" style={{ color: 'var(--accent)' }}>{mode === 'up' ? 'Create your account' : 'Sign in'}</h1>
      <p className="text-sm text-[var(--text-sec)] mb-5">
        {forBackup
          ? 'Your league will be backed up to your account as soon as you\u2019re signed in. It stays in this browser too.'
          : 'Free. Turn on Cloud Saves to play your leagues on any device, and put your record on the Global GM Board. You can also keep playing without an account.'}
      </p>

      {unconfigured ? (
        <div className="rounded-lg border px-4 py-3 text-sm text-[var(--text-sec)]" style={{ borderColor: 'var(--border)' }}>
          Online accounts aren&apos;t configured in this build.
        </div>
      ) : (
        <>
          <div className="flex gap-2 mb-4">
            <button onClick={() => oauth('google')} className="flex-1 rounded-lg border py-2 text-sm font-semibold hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>Continue with Google</button>
            {DISCORD_SIGN_IN_ENABLED && <button onClick={() => oauth('discord')} className="flex-1 rounded-lg border py-2 text-sm font-semibold hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>Discord</button>}
          </div>

          <div className="space-y-2">
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className="w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] text-sm" style={{ borderColor: 'var(--border)' }} />
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" className="w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] text-sm" style={{ borderColor: 'var(--border)' }} />
            <Button variant="primary" className="w-full" disabled={busy || !email || !password} onClick={() => void emailAuth()}>
              {busy ? '…' : mode === 'up' ? 'Create account' : 'Sign in'}
            </Button>
          </div>

          <button onClick={() => { setMode(m => (m === 'in' ? 'up' : 'in')); setMsg(null); }} className="mt-3 w-full min-h-11 rounded-lg border text-sm text-[var(--text-sec)] hover:bg-[var(--surface-2)] transition-colors" style={{ borderColor: 'var(--border)' }}>
            {mode === 'in' ? 'Need an account? ' : 'Already have an account? '}
            <span className="font-bold" style={{ color: 'var(--accent)' }}>{mode === 'in' ? 'Sign up' : 'Sign in'}</span>
          </button>
          {msg && <p className="mt-3 text-xs text-[var(--text-sec)]">{msg}</p>}
        </>
      )}
    </main>
  );
}
