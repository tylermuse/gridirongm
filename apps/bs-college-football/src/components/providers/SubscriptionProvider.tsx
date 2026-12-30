'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient } from '@bs/core/supabase/client';
import {
  type Feature, type Tier,
  hasFeature as checkFeature, resolvePlan, setCurrentPlan, setCurrentSubscriptionTier,
} from '@bs/core/billing';
import { trackAuthEvent } from '@bs/core/analytics';
import { captureAttribution, saveAttribution } from '@bs/core/analytics/attribution';
import { APP_ID } from '@/lib/config';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';

/**
 * Who is signed in and whether they have Premium.
 *
 * Accounts and subscriptions are shared with BS Football and BS Hoops (same
 * Supabase project, same `profiles` and `subscriptions` tables), so a Premium
 * subscriber on either is Premium here. This provider only READS that state.
 * There is no checkout, portal or Stripe sync in this app yet: selling
 * anything here waits on Tyler (BUILD-SPEC open decision D).
 *
 * Trimmed from BS Hoops' provider: no podcast credits, no scouting
 * allocations, no signup attribution. Add them when this game has the
 * features they belong to.
 */

// Anyone who signed up before this date is a Founding Member: Premium for free, in every game.
const FOUNDING_MEMBER_CUTOFF = '2026-05-01T00:00:00Z';

interface SubscriptionContextValue {
  user: User | null;
  tier: Tier;
  isAdmin: boolean;
  isFoundingMember: boolean;
  /** True until the first auth check (and, for a signed-in user, their subscription lookup) has finished. */
  loading: boolean;
  hasFeature: (feature: Feature) => boolean;
  signOut: () => Promise<void>;
}

const SubscriptionContext = createContext<SubscriptionContextValue>({
  user: null, tier: 'free', isAdmin: false, isFoundingMember: false, loading: true,
  hasFeature: () => false, signOut: async () => {},
});

export const useSubscription = () => useContext(SubscriptionContext);

export function SubscriptionProvider({ children }: { children: ReactNode }) {
  // null when Supabase env vars are missing (local builds without accounts).
  const supabase = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [tier, setTier] = useState<Tier>('free');
  const [loading, setLoading] = useState<boolean>(() => supabase != null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const fetchSubscription = useCallback(async (currentUser: User) => {
    if (!supabase) return;
    const isFounder = !!currentUser.created_at && new Date(currentUser.created_at) < new Date(FOUNDING_MEMBER_CUTOFF);
    const [profileResult, subResult] = await Promise.all([
      supabase.from('profiles').select('is_admin').eq('id', currentUser.id).maybeSingle(),
      supabase.from('subscriptions').select('tier, status').eq('user_id', currentUser.id)
        .in('status', ['active', 'trialing']).order('updated_at', { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (profileResult.error) console.error('[SubscriptionProvider] profile fetch error:', profileResult.error);
    const admin = (profileResult.data as { is_admin: boolean | null } | null)?.is_admin === true;
    const paid = (subResult.data as { tier: Tier | null } | null)?.tier === 'premium';
    const resolved: Tier = admin || isFounder || paid ? 'premium' : 'free';
    setIsAdmin(admin);
    setTier(resolved);
    setCurrentSubscriptionTier(resolved);
    setLoadedFor(currentUser.id);
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;
    // If the auth check hangs (blocked third-party storage, flaky network), stop showing a loading state.
    const authTimeout = setTimeout(() => setLoading(false), 5000);
    supabase.auth.getUser()
      .then(({ data: { user: currentUser } }: { data: { user: User | null } }) => {
        clearTimeout(authTimeout);
        setUser(currentUser);
        if (currentUser) void fetchSubscription(currentUser).finally(() => setLoading(false));
        else setLoading(false);
      })
      .catch(() => { clearTimeout(authTimeout); setLoading(false); });

    const { data: { subscription: authSub } } = supabase.auth.onAuthStateChange(
      (authEvent: AuthChangeEvent, session: Session | null) => {
        const newUser = session?.user ?? null;
        setUser(newUser);
        if (newUser) {
          if (authEvent === 'SIGNED_IN') trackAuthEvent(newUser);
          // Deferred on purpose: calling Supabase from inside this callback deadlocks its auth lock
          // (the BS Football "Out of episodes" bug, PR #550).
          setTimeout(() => void fetchSubscription(newUser), 0);
        } else {
          setTier('free');
          setCurrentSubscriptionTier('free');
          setIsAdmin(false);
        }
      },
    );
    return () => { clearTimeout(authTimeout); authSub.unsubscribe(); };
  }, [supabase, fetchSubscription]);

  const signOut = useCallback(async () => {
    try {
      if (supabase) await supabase.auth.signOut();
    } catch (err) {
      console.error('[signOut] supabase.auth.signOut failed:', err);
    }
    try {
      // Clear any leftover session keys so a failed network sign-out still signs this browser out.
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('sb-') || key.includes('supabase')) localStorage.removeItem(key);
      }
    } catch { /* storage can be blocked */ }
    setUser(null);
    setTier('free');
    setCurrentSubscriptionTier('free');
    setIsAdmin(false);
    window.location.href = '/';
  }, [supabase]);

  // Signup attribution, as in the other two apps: record this device's first
  // visit, then write it once for a newly signed-up user. Never blocks render.
  useEffect(() => { captureAttribution(); }, []);
  useEffect(() => {
    if (supabase && user) void saveAttribution(supabase, user, APP_ID);
  }, [supabase, user]);

  const isFoundingMember = !!user?.created_at && new Date(user.created_at) < new Date(FOUNDING_MEMBER_CUTOFF);

  useEffect(() => {
    setCurrentPlan(resolvePlan({ signedIn: !!user, admin: isAdmin, founder: isFoundingMember, paid: tier === 'premium' }));
  }, [user, tier, isAdmin, isFoundingMember]);

  const value: SubscriptionContextValue = {
    user, tier, isAdmin, isFoundingMember,
    loading: loading || (!!user && loadedFor !== user.id),
    hasFeature: (feature: Feature) => isAdmin || isFoundingMember || checkFeature(tier, feature),
    signOut,
  };
  return <SubscriptionContext.Provider value={value}>{children}</SubscriptionContext.Provider>;
}
