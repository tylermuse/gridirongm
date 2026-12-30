'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@bs/core/supabase/client';

/**
 * /login: optional sign-in. The game is playable signed out; an account is
 * the same one BS Football and BS Hoops use, and carries Premium with it.
 *
 * Honors a `?next=` query param, limited to relative paths so it cannot be
 * used as an open redirect.
 */
function safeNextPath(raw: string | null): string {
  if (!raw) return '/';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/';
  return raw.length < 2048 ? raw : '/';
}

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
  const [mode, setMode] = useState<'in' | 'up'>(searchParams.get('mode') === 'up' ? 'up' : 'in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sb = createClient();
  const unconfigured = !sb;

  async function emailAuth() {
    if (!sb) return;
    setBusy(true); setMsg(null);
    try {
      if (mode === 'up') {
        const { error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(next)}` } });
        setMsg(error ? error.message : 'Check your email to confirm, then sign in.');
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) setMsg(error.message);
        else router.push(next);
      }
    } finally { setBusy(false); }
  }

  async function oauth(provider: 'google' | 'discord') {
    if (!sb) return;
    await sb.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(next)}` },
    });
  }

  return (
    <main className="max-w-sm mx-auto p-3 sm:p-5 md:p-8">
      <Link href="/" className="text-sm font-semibold opacity-70 hover:opacity-100">← Home</Link>
      <h1 className="text-3xl font-extrabold mt-2 mb-1" style={{ color: 'var(--accent)' }}>{mode === 'up' ? 'Sign up free' : 'Sign in'}</h1>
      <p className="text-sm text-[var(--text-sec)] mb-5">Optional. Use the same account as BS Football and BS Hoops; the game works without one.</p>

      {unconfigured ? (
        <div className="rounded-lg border px-4 py-3 text-sm text-[var(--text-sec)]" style={{ borderColor: 'var(--border)' }}>
          Online accounts aren&apos;t configured in this build.
        </div>
      ) : (
        <>
          <div className="flex gap-2 mb-4">
            <button onClick={() => oauth('google')} className="flex-1 rounded-lg border py-2 text-sm font-semibold hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>Continue with Google</button>
            <button onClick={() => oauth('discord')} className="flex-1 rounded-lg border py-2 text-sm font-semibold hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }}>Discord</button>
          </div>

          <div className="space-y-2">
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" aria-label="Email" className="w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] text-sm" style={{ borderColor: 'var(--border)' }} />
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" aria-label="Password" className="w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] text-sm" style={{ borderColor: 'var(--border)' }} />
            <button
              disabled={busy || !email || !password}
              onClick={() => void emailAuth()}
              className="w-full rounded-lg py-2 text-sm font-semibold text-white disabled:opacity-50"
              style={{ background: 'var(--accent)' }}
            >
              {busy ? '…' : mode === 'up' ? 'Create account' : 'Sign in'}
            </button>
          </div>

          <button onClick={() => { setMode(m => (m === 'in' ? 'up' : 'in')); setMsg(null); }} className="mt-3 text-xs font-semibold hover:underline" style={{ color: 'var(--accent)' }}>
            {mode === 'in' ? 'Need an account? Sign up' : 'Have an account? Sign in'}
          </button>
          {msg && <p className="mt-3 text-xs text-[var(--text-sec)]">{msg}</p>}
        </>
      )}
    </main>
  );
}
