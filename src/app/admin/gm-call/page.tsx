import Link from 'next/link';
import type { Metadata } from 'next';
import { createClient as createSupabaseServer } from '@bs/core/supabase/server';
import { getServiceClient, readCredits } from '@bs/core/podcast';
import { GmCallSpike } from './GmCallSpike';

/**
 * /admin/gm-call — GM Trade Calls step 0 spike (GM-TRADE-CALLS-BUILD-SPEC.md §7.0).
 * Admin only: gated here on readCredits().isAdmin, and the session route it
 * calls checks the same thing again before minting a key.
 */

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'GM Call spike',
  robots: { index: false, follow: false },
};

async function viewerIsAdmin(): Promise<boolean> {
  try {
    const supabase = await createSupabaseServer();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;
    const credits = await readCredits(getServiceClient(), user.id, user.created_at);
    return credits.isAdmin;
  } catch {
    return false;
  }
}

export default async function GmCallSpikePage() {
  if (!(await viewerIsAdmin())) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[var(--bg)]">
        <div className="text-xl font-bold text-[var(--text)]">Access Denied</div>
        <p className="text-[var(--text-sec)]">This page is restricted to administrators.</p>
        <Link href="/" className="text-blue-600 hover:underline text-sm">Back to game</Link>
      </div>
    );
  }
  return <GmCallSpike />;
}
