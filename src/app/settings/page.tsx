'use client';

import { useState, useEffect, useRef, type ChangeEvent } from 'react';
import { useGameStore, flushToStorage } from '@/lib/engine/store';
import { GameShell } from '@/components/game/GameShell';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { DEFAULT_LEAGUE_SETTINGS, type LeagueSettings } from '@/types';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { createClient } from '@bs/core/supabase/client';
import { isCloudSyncEnabled, setCloudSyncEnabled, getLastSyncedAt, getCloudSyncProblem } from '@bs/core/supabase/cloud-saves';
import { pushCloudAutosaveNow } from '@/lib/data/cloudAutosave';
import { getItem as idbGetItem, flushPendingWrites } from '@bs/core/storage';
import { loadNativeSaveIntoApp, looksLikeBsfNativeSave } from '@/lib/data/leagueImport';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { pricingHref } from '@bs/core/analytics/paywall';
import { loginHref } from '@bs/core/analytics/signup';

const THEME_STORAGE_KEY = 'bsfootball-theme';

function AppearanceCard() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const current = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
      ? 'dark' : 'light';
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-time read of the persisted theme; SSR-safe (document is only available client-side). Pre-existing.
    setTheme(current);
    setMounted(true);
  }, []);

  function setNext(next: 'light' | 'dark') {
    setTheme(next);
    try {
      if (next === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
      else document.documentElement.removeAttribute('data-theme');
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch { /* SSR / private mode — ignore */ }
  }

  return (
    <Card className="mb-4">
      <CardHeader><CardTitle>Appearance</CardTitle></CardHeader>
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-sm">Dark Mode</div>
          <div className="text-xs text-[var(--text-sec)] mt-0.5">
            Slate palette across the whole app. Off by default — your choice persists per browser.
          </div>
        </div>
        <button
          onClick={() => mounted && setNext(theme === 'dark' ? 'light' : 'dark')}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className={`shrink-0 relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
            theme === 'dark' ? 'bg-blue-500' : 'bg-gray-300'
          } cursor-pointer`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
              theme === 'dark' ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
    </Card>
  );
}

interface SettingRowProps {
  label: string;
  description: string;
  value: number;
  onChange: (val: number) => void;
  min: number;
  max: number;
  step: number;
  unit?: string;
  formatValue?: (val: number) => string;
}

// Device-level preference (same key the game page reads) — lets users who
// ticked "don't show automatically" on the Pregame Show turn it back on.
const PREGAME_AUTO_OFF_KEY = 'bsfb-pregame-auto-off';

function PregameShowCard() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    try {
      const autoOff = localStorage.getItem(PREGAME_AUTO_OFF_KEY) === '1';
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-time read of a localStorage flag; SSR-safe. Pre-existing.
      setOn(!autoOff);
    } catch { /* storage unavailable — keep default */ }
  }, []);
  function set(v: boolean) {
    setOn(v);
    try {
      if (v) localStorage.removeItem(PREGAME_AUTO_OFF_KEY);
      else localStorage.setItem(PREGAME_AUTO_OFF_KEY, '1');
    } catch { /* ignore */ }
  }
  return (
    <Card className="mb-4">
      <CardHeader><CardTitle>Pregame Show</CardTitle></CardHeader>
      <ToggleRow
        label="Show before my games"
        description="Marcus Cole & Tony Blaze preview each of your games before kickoff."
        value={on}
        onChange={set}
      />
    </Card>
  );
}

function AiCommentaryCard({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const { hasFeature, loading } = useSubscription();
  const entitled = hasFeature('ai_commentary');
  return (
    <Card className="mb-4">
      <CardHeader>
        <div className="flex items-center gap-2">
          <CardTitle>AI Spotlight Commentary</CardTitle>
          <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 border border-purple-300">
            Premium
          </span>
        </div>
      </CardHeader>
      <ToggleRow
        label="AI-written Spotlight & weekly recap"
        description={entitled || loading
          ? 'Marcus Cole & Tony Blaze write a fresh AI breakdown at big moments (preseason, trade deadline, playoffs, season end) and for the weekly recap. Off = the standard Spotlight.'
          : 'Premium unlocks an AI-written Spotlight and weekly recap from Marcus Cole & Tony Blaze. Free leagues get the standard Spotlight.'}
        value={entitled && value}
        onChange={onChange}
        disabled={!entitled}
        activeColor="bg-purple-500"
      />
      {!entitled && !loading && (
        <Link href={pricingHref('settings_card')} className="inline-block mt-3 text-xs font-semibold text-purple-600 hover:underline">
          Upgrade to Premium →
        </Link>
      )}
    </Card>
  );
}

function ToggleRow({
  label, description, value, onChange, disabled, activeColor = 'bg-blue-500',
}: {
  label: string;
  description: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  activeColor?: string;
}) {
  return (
    <div className={`flex items-start justify-between gap-4 ${disabled ? 'opacity-60' : ''}`}>
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-sm">{label}</div>
        <div className="text-xs text-[var(--text-sec)] mt-0.5">{description}</div>
      </div>
      <button
        onClick={() => !disabled && onChange(!value)}
        disabled={disabled}
        className={`shrink-0 relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
          value ? activeColor : 'bg-gray-300'
        } ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
            value ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

function SettingRow({ label, description, value, onChange, min, max, step, unit, formatValue }: SettingRowProps) {
  const display = formatValue ? formatValue(value) : `${value}${unit ?? ''}`;
  return (
    <div className="flex items-center gap-4 py-3 border-t border-[var(--border)] first:border-t-0">
      <div className="flex-1">
        <div className="font-semibold text-sm">{label}</div>
        <div className="text-xs text-[var(--text-sec)]">{description}</div>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={e => onChange(parseFloat(e.target.value))}
          className="w-32 accent-blue-500"
        />
        <span className="text-sm font-mono w-20 text-right">{display}</span>
      </div>
    </div>
  );
}

function CloudSyncCard() {
  const { user } = useSubscription();
  const [enabled, setEnabled] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [tooLarge, setTooLarge] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-time read of client-only cloud-sync state. Pre-existing.
    setEnabled(isCloudSyncEnabled());
    setLastSynced(getLastSyncedAt());
    setTooLarge(getCloudSyncProblem() === 'too-large');
    setMounted(true);
  }, []);

  const [pushing, setPushing] = useState(false);

  async function toggle(next: boolean) {
    setEnabled(next);
    setCloudSyncEnabled(next);
    if (next) {
      // Push the current save right away so there's a row to pull on another
      // device — don't wait for the next in-game save.
      setPushing(true);
      try {
        await flushPendingWrites();
        const raw = await idbGetItem('gridiron-gm-autosave');
        if (raw) {
          await pushCloudAutosaveNow(raw);
          setLastSynced(getLastSyncedAt());
          setTooLarge(getCloudSyncProblem() === 'too-large');
        }
      } catch { /* best-effort */ }
      setPushing(false);
    }
  }

  const lastSyncedLabel = lastSynced
    ? new Date(lastSynced).toLocaleString()
    : 'not synced yet';

  return (
    <Card className="mb-4">
      <CardHeader><CardTitle>Cloud Saves</CardTitle></CardHeader>
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-sm">Sync saves to my account</div>
          <div className="text-xs text-[var(--text-sec)] mt-0.5">
            {user
              ? 'Mirror your league to your account so you can pick it up on another computer. Your device stays the source of truth; sync runs in the background.'
              : 'Sign in to sync your saves across devices. Signed-out play stays on this device.'}
          </div>
          {user && enabled && (
            <div className="text-[11px] text-[var(--text-sec)] mt-1">{pushing ? 'Syncing…' : `Last synced: ${lastSyncedLabel}`}</div>
          )}
          {user && enabled && tooLarge && !pushing && (
            <div className="text-[11px] text-amber-600 mt-1">
              This league has grown too large to sync, so the cloud copy is no longer updating. Your save on this device is not affected.
            </div>
          )}
        </div>
        <button
          onClick={() => mounted && user && toggle(!enabled)}
          disabled={!user}
          aria-label={enabled ? 'Turn off cloud sync' : 'Turn on cloud sync'}
          className={`shrink-0 relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
            enabled && user ? 'bg-blue-500' : 'bg-gray-300'
          } ${user ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
              enabled && user ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
    </Card>
  );
}

function AccountCard() {
  const { user, signOut, tier, isAdmin, isFoundingMember } = useSubscription();
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);
  const isPremium = tier === 'premium';
  const complimentary = (isFoundingMember || isAdmin) && !!user;
  const tierLabel = complimentary
    ? (isAdmin ? 'Admin · Premium' : 'Founding Member · Premium')
    : isPremium ? 'Premium' : 'Free';

  // Opens Stripe's hosted Customer Portal (cancel, update card, invoices).
  // Mirrors the pricing page's "Manage subscription" so a subscriber can find
  // it where they'd expect — in Settings — not only on /pricing.
  async function handleManageSubscription() {
    setPortalLoading(true);
    setPortalError(null);
    try {
      const res = await fetch('/api/stripe/portal', { method: 'POST' });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        setPortalError(data.error || 'Could not open the billing portal.');
      }
    } catch {
      setPortalError('Could not open the billing portal.');
    } finally {
      setPortalLoading(false);
    }
  }

  const initialName = (user?.user_metadata?.display_name as string | undefined) ?? '';
  const [displayName, setDisplayName] = useState(initialName);
  const [savingName, setSavingName] = useState(false);
  const [nameStatus, setNameStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName((user?.user_metadata?.display_name as string | undefined) ?? '');
  }, [user]);

  const trimmed = displayName.trim();
  const isValid = trimmed.length >= 3 && trimmed.length <= 30;
  const currentSaved = (user?.user_metadata?.display_name as string | undefined) ?? '';
  const isDirty = trimmed !== currentSaved;

  async function handleSaveName() {
    if (!isValid || savingName) return;
    setSavingName(true);
    setNameStatus('idle');
    setNameError(null);
    try {
      const supabase = createClient();
      if (!supabase) throw new Error('Supabase not available');
      const { error } = await supabase.auth.updateUser({ data: { display_name: trimmed } });
      if (error) throw error;
      // Best-effort backfill of the leaderboard row so the change is visible immediately.
      // If the user has no synced seasons yet, the endpoint just no-ops.
      try {
        await fetch('/api/gm/display-name', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ displayName: trimmed }),
        });
      } catch { /* ignore — auth metadata still updated, next sync will pick it up */ }
      setNameStatus('saved');
      setTimeout(() => setNameStatus('idle'), 2000);
    } catch (err) {
      setNameStatus('error');
      setNameError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSavingName(false);
    }
  }

  return (
    <Card className="mb-4">
      <CardHeader><CardTitle>Account</CardTitle></CardHeader>
      {user ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center text-sm font-bold">
                {(trimmed || user.email || '?')[0]?.toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{user.email}</div>
                <span className={`inline-block mt-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                  isPremium || complimentary
                    ? 'bg-purple-100 text-purple-700 border-purple-300'
                    : 'bg-[var(--surface-2)] text-[var(--text-sec)] border-[var(--border)]'
                }`}>
                  {tierLabel}
                </span>
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={signOut}>Sign Out</Button>
          </div>
          <div className="border-t border-[var(--border)] pt-3">
            <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-sec)] mb-1">
              Subscription
            </label>
            {complimentary ? (
              <p className="text-[11px] text-[var(--text-sec)]">
                Premium is included with your account — nothing to manage or cancel.
              </p>
            ) : isPremium ? (
              <>
                <p className="text-[11px] text-[var(--text-sec)] mb-2">
                  Cancel, change your payment method, or download invoices. Cancellations take effect at the end of the
                  current billing period.
                </p>
                <Button size="sm" variant="secondary" busy={portalLoading} onClick={handleManageSubscription}>
                  {portalLoading ? 'Opening…' : 'Manage subscription'}
                </Button>
                {portalError && (
                  <p className="text-[11px] text-red-600 mt-1">
                    {portalError} Email{' '}
                    <a href="mailto:support@bs-football.com" className="underline">support@bs-football.com</a> and we&apos;ll sort it out.
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="text-[11px] text-[var(--text-sec)] mb-2">
                  You&apos;re on the free plan.
                </p>
                <Link href={pricingHref('settings')}><Button size="sm">Upgrade to Premium</Button></Link>
              </>
            )}
          </div>
          <div className="border-t border-[var(--border)] pt-3">
            <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-sec)] mb-1">
              Display Name
            </label>
            <p className="text-[11px] text-[var(--text-sec)] mb-2">
              Shown on the GM Rankings leaderboard. 3-30 characters.
            </p>
            <div className="flex gap-2 items-start">
              <input
                type="text"
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                maxLength={30}
                placeholder={user.email?.split('@')[0] ?? 'GM'}
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--surface-2)] outline-none focus:border-blue-500"
              />
              <Button size="sm" onClick={handleSaveName} disabled={!isValid || !isDirty || savingName}>
                {savingName ? 'Saving…' : nameStatus === 'saved' ? '✓ Saved' : 'Save'}
              </Button>
            </div>
            {trimmed.length > 0 && !isValid && (
              <p className="text-[11px] text-red-600 mt-1">Must be 3-30 characters.</p>
            )}
            {nameStatus === 'error' && nameError && (
              <p className="text-[11px] text-red-600 mt-1">{nameError}</p>
            )}
            {nameStatus === 'saved' && (
              <p className="text-[11px] text-[var(--text-sec)] mt-1">
                Updated. Your leaderboard entry will refresh after the next stat sync (end of game / end of season).
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <div className="text-sm text-[var(--text-sec)]">
            Sign in to access leaderboards and your GM profile.
          </div>
          <Link href={loginHref('settings')}><Button size="sm">Sign In</Button></Link>
        </div>
      )}
    </Card>
  );
}

function SaveBackupCard() {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleExport() {
    setBusy(true);
    setStatus(null);
    try {
      await flushPendingWrites();
      const raw = await idbGetItem('gridiron-gm-autosave');
      if (!raw) {
        setStatus('No active save to export yet — start or load a league first.');
        return;
      }
      const blob = new Blob([raw], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bs-football-save-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatus('Save exported. Keep the .json file somewhere safe.');
    } catch {
      setStatus('Could not export your save. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setStatus(null);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('That file is not valid JSON.');
      }
      if (!looksLikeBsfNativeSave(parsed)) {
        throw new Error('That does not look like a BS Football save export.');
      }
      await loadNativeSaveIntoApp(parsed);
      setStatus('Save imported — reloading…');
      setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not import that file.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-4">
      <CardHeader><CardTitle>Save Backup</CardTitle></CardHeader>
      <div className="space-y-3">
        <p className="text-sm text-[var(--text-sec)]">
          Your game is saved in this browser. Export a backup file you can keep or move to another
          browser or device, then import it there to restore your franchise.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={handleExport} disabled={busy}>Export Save</Button>
          <Button size="sm" variant="secondary" onClick={() => fileInputRef.current?.click()} disabled={busy}>Import Save</Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleImportFile}
          />
        </div>
        <p className="text-[11px] text-[var(--text-sec)]">
          Importing replaces your current in-browser save with the backup file.
        </p>
        {status && <p className="text-[11px] text-[var(--text-sec)]">{status}</p>}
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  const { leagueSettings, updateLeagueSettings, teams, userTeamId, switchTeam, resetLeague } = useGameStore();
  const router = useRouter();
  const settings = leagueSettings ?? DEFAULT_LEAGUE_SETTINGS;

  const [draft, setDraft] = useState<LeagueSettings>({ ...settings });
  const [saved, setSaved] = useState(false);
  // God Mode first-enable confirmation. window.confirm() is unreliable in
  // mobile browsers / PWA contexts (TEN player on Android Chrome 157 reported
  // the toggle doing nothing), so we gate the first enable behind an inline
  // modal instead of the native dialog.
  const [showGodModeConfirm, setShowGodModeConfirm] = useState(false);
  // "Start New Game" escape hatch — three in-game "how do I restart/change
  // team" questions during week-18 playoffs (Nov 26). Mirrors the in-game
  // sidebar's "New League" reset. Inline modal, not window.confirm (swallowed
  // on some mobile browsers / PWAs).
  const [showNewGameConfirm, setShowNewGameConfirm] = useState(false);
  const [startingNewGame, setStartingNewGame] = useState(false);

  // Sync when store changes externally
  useEffect(() => {
    setDraft({ ...settings });
  }, [settings]);

  // Auto-save whenever draft changes (debounced)
  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return; }
    const timer = setTimeout(() => {
      if (JSON.stringify(draft) !== JSON.stringify(settings)) {
        updateLeagueSettings(draft);
        setSaved(true);
        setTimeout(() => setSaved(false), 1500);
      }
    }, 300);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  function handleSave() {
    updateLeagueSettings(draft);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  function handleReset() {
    setDraft({ ...DEFAULT_LEAGUE_SETTINGS });
  }

  // Explicit new-game reset: in-memory wipe, flush, clear the persist
  // middleware's own record, then a hard navigation so the homepage mounts
  // fresh on the team picker and can't rehydrate the old league. Same flow as
  // the sidebar's "New League" button.
  async function handleStartNewGame() {
    setStartingNewGame(true);
    resetLeague();
    try {
      await flushToStorage();
      await (useGameStore as unknown as { persist?: { clearStorage?: () => Promise<void> | void } })
        .persist?.clearStorage?.();
    } catch (err) {
      console.error('[Start New Game] storage clear failed', err);
    }
    window.location.href = '/';
  }

  const isDirty = JSON.stringify(draft) !== JSON.stringify(settings);

  const userTeam = teams.find(t => t.id === userTeamId);

  return (
    <GameShell>
      <div className="max-w-3xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 mb-6">
          <div>
            <h2 className="text-2xl font-black">League Settings</h2>
            <p className="text-sm text-[var(--text-sec)]">
              Customize game mechanics. Changes apply when you save.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="ghost" className="whitespace-nowrap" onClick={handleReset} disabled={!isDirty && JSON.stringify(draft) === JSON.stringify(DEFAULT_LEAGUE_SETTINGS)}>
              Reset Defaults
            </Button>
            <Button className="whitespace-nowrap" onClick={handleSave} disabled={!isDirty}>
              {saved ? '✓ Saved' : 'Save Changes'}
            </Button>
          </div>
        </div>

        {/* The header Save scrolls away on a 7-screen page; keep it in reach. */}
        {isDirty && (
          <div className="fixed bottom-[var(--action-bar-h,0px)] inset-x-0 z-[55] sm:hidden flex items-center justify-between gap-3 px-3 py-2 border-t border-[var(--border)] bg-[var(--surface)]">
            <span className="text-xs font-semibold text-[var(--text-sec)]">Unsaved changes</span>
            <Button size="sm" onClick={handleSave}>Save Changes</Button>
          </div>
        )}

        {/* Account */}
        <AccountCard />

        {/* Appearance */}
        <AppearanceCard />

        {/* Cloud Saves */}
        <CloudSyncCard />
        <SaveBackupCard />

        {/* Finance Settings */}
        <Card className="mb-4">
          <CardHeader><CardTitle>Finances</CardTitle></CardHeader>
          <div>
            <SettingRow
              label="Salary Cap"
              description="Starting salary cap for all teams"
              value={draft.salaryCap}
              onChange={v => setDraft(d => ({ ...d, salaryCap: v }))}
              min={150}
              max={500}
              step={5}
              formatValue={v => `$${v}M`}
            />
            <SettingRow
              label="Cap Growth Rate"
              description="Annual % increase to the salary cap each new season"
              value={draft.capGrowthRate}
              onChange={v => setDraft(d => ({ ...d, capGrowthRate: v }))}
              min={0}
              max={15}
              step={0.5}
              unit="%"
            />
            <SettingRow
              label="Luxury Tax Rate"
              description="Penalty multiplier for each $1M over the cap"
              value={draft.luxuryTaxRate}
              onChange={v => setDraft(d => ({ ...d, luxuryTaxRate: v }))}
              min={0}
              max={5}
              step={0.25}
              formatValue={v => `${v}x`}
            />
            <SettingRow
              label="League Minimum Salary"
              description="Minimum player salary — can sign at this even when over the cap"
              value={draft.leagueMinSalary}
              onChange={v => setDraft(d => ({ ...d, leagueMinSalary: v }))}
              min={0.25}
              max={3}
              step={0.25}
              formatValue={v => `$${v}M`}
            />
          </div>
        </Card>

        {/* Trade Settings */}
        <Card className="mb-4">
          <CardHeader><CardTitle>Trades</CardTitle></CardHeader>
          <div>
            <SettingRow
              label="Trade Deadline"
              description="Week number after which no trades can be made"
              value={draft.tradeDeadlineWeek}
              onChange={v => setDraft(d => ({ ...d, tradeDeadlineWeek: v }))}
              min={6}
              max={17}
              step={1}
              formatValue={v => `Week ${v}`}
            />
          </div>
        </Card>

        {/* Player Development */}
        <Card className="mb-4">
          <CardHeader><CardTitle>Player Development</CardTitle></CardHeader>
          <div>
            <SettingRow
              label="Progression Rate"
              description="How quickly young players develop. 100 = normal"
              value={draft.progressionRate}
              onChange={v => setDraft(d => ({ ...d, progressionRate: v }))}
              min={0}
              max={200}
              step={10}
              formatValue={v => `${v}%`}
            />
            <SettingRow
              label="Regression Rate"
              description="How quickly aging players decline. 100 = normal"
              value={draft.regressionRate}
              onChange={v => setDraft(d => ({ ...d, regressionRate: v }))}
              min={0}
              max={200}
              step={10}
              formatValue={v => `${v}%`}
            />
            <SettingRow
              label="Injury Frequency"
              description="How often injuries occur. 100 = normal, 0 = no injuries"
              value={draft.injuryRate}
              onChange={v => setDraft(d => ({ ...d, injuryRate: v }))}
              min={0}
              max={200}
              step={10}
              formatValue={v => `${v}%`}
            />
            <SettingRow
              label="Suspension Frequency"
              description="How often discipline suspensions occur. 100 = normal, 0 = off"
              value={Math.round((draft.suspensionFrequency ?? 1.0) * 100)}
              onChange={v => setDraft(d => ({ ...d, suspensionFrequency: v / 100 }))}
              min={0}
              max={200}
              step={10}
              formatValue={v => `${v}%`}
            />
            <SettingRow
              label="Preseason Games"
              description="Number of preseason exhibition games before the regular season. 0 = skip."
              value={draft.preseasonGames ?? 3}
              onChange={v => setDraft(d => ({ ...d, preseasonGames: v }))}
              min={0}
              max={4}
              step={1}
              formatValue={v => v === 0 ? 'Off' : `${v} games`}
            />
            <SettingRow
              label="Retirement Age"
              description="Minimum age before players consider retiring"
              value={draft.retirementAge}
              onChange={v => setDraft(d => ({ ...d, retirementAge: v }))}
              min={28}
              max={42}
              step={1}
              formatValue={v => `${v} yrs`}
            />
          </div>
        </Card>

        {/* Roster Management */}
        <Card className="mb-4">
          <CardHeader><CardTitle>Roster Management</CardTitle></CardHeader>
          <div className="space-y-4">
            <ToggleRow
              label="53-man roster limit"
              description="Forces each team to carry exactly 53 active players. Cuts and signings are validated against this cap."
              value={draft.rosterLimitEnabled !== false}
              onChange={v => setDraft(d => ({ ...d, rosterLimitEnabled: v }))}
              activeColor="bg-blue-500"
            />
            <ToggleRow
              label="Practice squad"
              description="Adds a 16-player practice squad. PS players are developed during the week and can be called up. [Coming soon]"
              value={false}
              onChange={() => {}}
              disabled
            />
            <ToggleRow
              label="Injured reserve"
              description="Adds IR slots with designated-for-return rules. Injured players can be placed on IR to open a roster spot. [Coming soon]"
              value={false}
              onChange={() => {}}
              disabled
            />
          </div>
        </Card>

        {/* God Mode */}
        <Card className="mb-4">
          <CardHeader>
            <div className="flex items-center gap-2">
              <CardTitle>God Mode</CardTitle>
              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-yellow-100 text-yellow-700 border border-yellow-300">
                Commissioner
              </span>
            </div>
          </CardHeader>
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-sec)]">
              Full control over your league. Edit players, force trades, and modify any team. Enabling God Mode permanently marks this league as modified.
            </p>
            {/* Tap target wraps the switch + label for a single ~44px-tall
                hit zone on touch devices. Lepromisedprince (4/26) flagged
                "had a hard time activating God mode on mobile" — the bare
                28×48px switch was undersized for thumb taps. */}
            <button
              onClick={() => {
                if (!draft.godMode && !draft.godModeUsed) {
                  setShowGodModeConfirm(true);
                  return;
                }
                setDraft(d => ({ ...d, godMode: !d.godMode, godModeUsed: true }));
              }}
              className="-ml-2 flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-[var(--surface-2)] transition-colors min-h-[44px]"
            >
              <span
                className={`
                  relative inline-flex h-7 w-12 items-center rounded-full transition-colors shrink-0
                  ${draft.godMode ? 'bg-yellow-500' : 'bg-gray-300'}
                `}
              >
                <span
                  className={`
                    inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform
                    ${draft.godMode ? 'translate-x-6' : 'translate-x-1'}
                  `}
                />
              </span>
              <span className={`text-sm font-semibold ${draft.godMode ? 'text-yellow-600' : 'text-[var(--text-sec)]'}`}>
                {draft.godMode ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>
        </Card>

        {/* BS Mode */}
        <Card className="mb-4">
          <CardHeader>
            <div className="flex items-center gap-2">
              <CardTitle>BS Mode</CardTitle>
              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 border border-amber-300">
                Experimental
              </span>
            </div>
          </CardHeader>
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-sec)]">
              Activates the Draft Lottery, QB Tier Pyramid, Ewing Theory, and Irrational Confidence Guys. Adds drama and variance to your league.
            </p>
            <button
              onClick={() => setDraft(d => ({ ...d, bsMode: !d.bsMode }))}
              className={`
                relative inline-flex h-7 w-12 items-center rounded-full transition-colors
                ${draft.bsMode ? 'bg-amber-500' : 'bg-gray-300'}
              `}
            >
              <span
                className={`
                  inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform
                  ${draft.bsMode ? 'translate-x-6' : 'translate-x-1'}
                `}
              />
            </button>
            <span className={`ml-2 text-sm font-semibold ${draft.bsMode ? 'text-amber-600' : 'text-[var(--text-sec)]'}`}>
              {draft.bsMode ? 'ON' : 'OFF'}
            </span>
          </div>
        </Card>

        {/* McAfee Mode */}
        <Card className="mb-4">
          <CardHeader>
            <div className="flex items-center gap-2">
              <CardTitle>McAfee Mode</CardTitle>
              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 border border-blue-300">
                Special Teams
              </span>
            </div>
          </CardHeader>
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-sec)]">
              Special teams actually matter. Punter ratings affect distance, kicker ratings affect PATs, kick/punt returns can break for TDs, fake punts and onside kicks happen. For the brand.
            </p>
            <button
              onClick={() => setDraft(d => ({ ...d, mcafeeMode: !d.mcafeeMode }))}
              className={`
                relative inline-flex h-7 w-12 items-center rounded-full transition-colors
                ${draft.mcafeeMode ? 'bg-blue-500' : 'bg-gray-300'}
              `}
            >
              <span
                className={`
                  inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform
                  ${draft.mcafeeMode ? 'translate-x-6' : 'translate-x-1'}
                `}
              />
            </button>
            <span className={`ml-2 text-sm font-semibold ${draft.mcafeeMode ? 'text-blue-600' : 'text-[var(--text-sec)]'}`}>
              {draft.mcafeeMode ? 'ON' : 'OFF'}
            </span>
          </div>
        </Card>

        {/* Chaos Draft Mode */}
        <Card className="mb-4">
          <CardHeader>
            <div className="flex items-center gap-2">
              <CardTitle>Chaos Draft</CardTitle>
              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-red-100 text-red-700 border border-red-300">
                Fun Mode
              </span>
            </div>
          </CardHeader>
          <div className="flex items-center justify-between">
            <p className="text-sm text-[var(--text-sec)] max-w-md">
              The JaMarcus Russell / Brock Purdy League. Every top prospect busts and every late-round pick booms. Scouting becomes essential — high picks are traps and the real stars are hiding at the bottom of the board. Applies to future draft classes only.
            </p>
            <button
              onClick={() => setDraft(d => ({ ...d, chaosDraft: !d.chaosDraft }))}
              className={`
                relative inline-flex h-7 w-12 items-center rounded-full transition-colors
                ${draft.chaosDraft ? 'bg-red-500' : 'bg-gray-300'}
              `}
            >
              <span
                className={`
                  inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform
                  ${draft.chaosDraft ? 'translate-x-6' : 'translate-x-1'}
                `}
              />
            </button>
            <span className={`ml-2 text-sm font-semibold ${draft.chaosDraft ? 'text-red-600' : 'text-[var(--text-sec)]'}`}>
              {draft.chaosDraft ? 'ON' : 'OFF'}
            </span>
          </div>
        </Card>

        {/* Draft Class Strength */}
        <Card className="mb-4">
          <CardHeader><CardTitle>Draft Class Strength</CardTitle></CardHeader>
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-sec)]">
              How talented generated draft classes are. &quot;Strong&quot; raises the top of the class the most (about +4 overall for first-round picks), &quot;Weak&quot; lowers it (about -3). Applies to classes the game generates from now on; a class that already exists and imported classes are not changed.
            </p>
            <div className="inline-flex rounded-lg border border-[var(--border)] overflow-hidden">
              {([['weak', 'Weak'], ['normal', 'Normal'], ['strong', 'Strong']] as const).map(([value, label]) => {
                const active = (draft.draftClassStrength ?? 'normal') === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDraft(d => ({ ...d, draftClassStrength: value }))}
                    className={`px-4 py-1.5 text-sm font-semibold transition-colors ${active ? 'bg-blue-500 text-white' : 'bg-white text-[var(--text-sec)] hover:bg-gray-50'}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </Card>

        {/* Big Moments */}
        <Card className="mb-4">
          <CardHeader><CardTitle>Celebrations</CardTitle></CardHeader>
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-sec)]">
              Cards that play after a sim for your team&apos;s walk-offs, comebacks, upsets, clinches and playoff results. &quot;Big only&quot; keeps the walk-offs, comebacks, clinches and playoff wins and drops the rest.
            </p>
            <div className="inline-flex rounded-lg border border-[var(--border)] overflow-hidden">
              {([['on', 'On'], ['big', 'Big only'], ['off', 'Off']] as const).map(([value, label]) => {
                const active = (draft.celebrations ?? 'on') === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDraft(d => ({ ...d, celebrations: value }))}
                    className={`px-4 py-1.5 text-sm font-semibold transition-colors ${active ? 'bg-blue-500 text-white' : 'bg-white text-[var(--text-sec)] hover:bg-gray-50'}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center">
              <button
                type="button"
                aria-label="Celebration sounds"
                aria-pressed={draft.celebrationSound !== false}
                disabled={(draft.celebrations ?? 'on') === 'off'}
                onClick={() => setDraft(d => ({ ...d, celebrationSound: !(d.celebrationSound !== false) }))}
                className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors disabled:opacity-40 ${
                  draft.celebrationSound !== false ? 'bg-blue-500' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    draft.celebrationSound !== false ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
              <span className="ml-2 text-sm font-semibold text-[var(--text-sec)]">
                Sound {draft.celebrationSound !== false ? 'on' : 'off'}
              </span>
            </div>
          </div>
        </Card>

        {/* Predicted Favorite (win % indicator) */}
        <Card className="mb-4">
          <CardHeader><CardTitle>Predicted Favorite</CardTitle></CardHeader>
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-sec)]">
              Show a win-probability badge on upcoming schedule games. Turn off for a blind viewing experience.
            </p>
            <button
              onClick={() => setDraft(d => ({ ...d, showPredictedFavorite: !(d.showPredictedFavorite !== false) }))}
              className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                draft.showPredictedFavorite !== false ? 'bg-blue-500' : 'bg-gray-300'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  draft.showPredictedFavorite !== false ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
            <span className={`ml-2 text-sm font-semibold ${draft.showPredictedFavorite !== false ? 'text-blue-600' : 'text-[var(--text-sec)]'}`}>
              {draft.showPredictedFavorite !== false ? 'ON' : 'OFF'}
            </span>
          </div>
        </Card>

        {/* Coach OVR on hiring market */}
        <Card className="mb-4">
          <CardHeader><CardTitle>Show Coach OVR on Hiring Market</CardTitle></CardHeader>
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-sec)]">
              When OFF, hiring candidates show a tier label (Elite / Above Average / Average / Below Average / Poor) plus a scheme-fit chip — but no exact OVR number. Already-hired coaches always show full OVR. Default OFF (tofftanaut ask: hiring should require evaluation).
            </p>
            <button
              onClick={() => setDraft(d => ({ ...d, showCoachOVR: !d.showCoachOVR }))}
              className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                draft.showCoachOVR ? 'bg-blue-500' : 'bg-gray-300'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  draft.showCoachOVR ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
            <span className={`ml-2 text-sm font-semibold ${draft.showCoachOVR ? 'text-blue-600' : 'text-[var(--text-sec)]'}`}>
              {draft.showCoachOVR ? 'ON' : 'OFF'}
            </span>
          </div>
        </Card>

        {/* AI Spotlight commentary — Premium */}
        <AiCommentaryCard
          value={draft.aiCommentary !== false}
          onChange={v => setDraft(d => ({ ...d, aiCommentary: v }))}
        />

        <PregameShowCard />

        {/* Switch Team */}
        <Card className="mb-4">
          <CardHeader><CardTitle>Switch Team</CardTitle></CardHeader>
          <div className="space-y-2">
            <p className="text-xs text-[var(--text-sec)]">
              Take control of a different franchise. Your current team will be managed by AI.
            </p>
            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
              {[...teams]
                .sort((a, b) => a.city.localeCompare(b.city))
                .map(t => (
                <button
                  key={t.id}
                  onClick={() => {
                    if (t.id === userTeamId) return;
                    switchTeam(t.id);
                    router.push('/');
                  }}
                  disabled={t.id === userTeamId}
                  className={`
                    flex flex-col items-center gap-1 p-2 rounded-lg border text-xs font-bold transition-all
                    ${t.id === userTeamId
                      ? 'border-blue-500 bg-blue-50 text-blue-700 cursor-default'
                      : 'border-[var(--border)] hover:border-blue-400 hover:bg-blue-50 cursor-pointer'}
                  `}
                >
                  <div
                    className="w-8 h-8 rounded-md flex items-center justify-center text-[10px] font-black text-white"
                    style={{ backgroundColor: t.primaryColor }}
                  >
                    {t.abbreviation}
                  </div>
                  <span className="truncate w-full text-center text-[10px]">{t.abbreviation}</span>
                </button>
              ))}
            </div>
          </div>
        </Card>

        {/* Current league info */}
        <Card>
          <CardHeader><CardTitle>Current League Status</CardTitle></CardHeader>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <span className="text-[var(--text-sec)]">Current Cap:</span>{' '}
              <span className="font-mono font-bold">${userTeam?.salaryCap}M</span>
            </div>
            <div>
              <span className="text-[var(--text-sec)]">Your Payroll:</span>{' '}
              <span className="font-mono font-bold">${userTeam?.totalPayroll.toFixed(1)}M</span>
            </div>
            <div>
              <span className="text-[var(--text-sec)]">Cap Space:</span>{' '}
              <span className={`font-mono font-bold ${(userTeam?.salaryCap ?? 0) - (userTeam?.totalPayroll ?? 0) > 0 ? 'text-green-600' : 'text-red-600'}`}>
                ${((userTeam?.salaryCap ?? 0) - (userTeam?.totalPayroll ?? 0)).toFixed(1)}M
              </span>
            </div>
            <div>
              <span className="text-[var(--text-sec)]">Next Season Cap:</span>{' '}
              <span className="font-mono font-bold">
                ~${((userTeam?.salaryCap ?? draft.salaryCap) * (1 + draft.capGrowthRate / 100)).toFixed(0)}M
              </span>
            </div>
          </div>
        </Card>
        {/* Import League File */}
        <Card>
          <CardHeader><CardTitle>Import League File</CardTitle></CardHeader>
          <ImportLeagueCard />
        </Card>

        {/* Start New Game — danger zone escape hatch */}
        <Card>
          <CardHeader><CardTitle>Start New Game</CardTitle></CardHeader>
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-sec)]">
              Wipe your current league and head back to team selection to start fresh
              with any team. This does not touch your saved slots — load an earlier
              save from Save/Load if you want your current franchise back.
            </p>
            <div className="rounded-lg border border-red-600/40 bg-red-600/10 p-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowNewGameConfirm(true)}
                className="!bg-red-600/20 !text-red-600 hover:!bg-red-600/30"
              >
                Start New Game
              </Button>
              <p className="text-[10px] text-[var(--text-sec)] mt-2">
                ⚠️ Ends your current league in progress. Save it first from Save/Load if you want to keep it.
              </p>
            </div>
          </div>
        </Card>
      </div>

      {/* God Mode first-enable confirmation — inline modal replaces the native
          window.confirm(), which is swallowed on some mobile browsers / PWAs. */}
      <Modal
        isOpen={showGodModeConfirm}
        onClose={() => setShowGodModeConfirm(false)}
        title="Enable God Mode?"
        maxWidth="sm"
      >
        <div className="px-6 py-5 space-y-4">
          <p className="text-sm text-[var(--text-sec)]">
            Enabling God Mode will permanently mark this league as modified and remove it from GM Rankings. This can&apos;t be undone.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => setShowGodModeConfirm(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                setDraft(d => ({ ...d, godMode: true, godModeUsed: true }));
                setShowGodModeConfirm(false);
              }}
            >
              Enable God Mode
            </Button>
          </div>
        </div>
      </Modal>

      {/* Start New Game confirmation — inline modal (window.confirm is swallowed
          on some mobile browsers / PWAs). */}
      <Modal
        isOpen={showNewGameConfirm}
        onClose={() => setShowNewGameConfirm(false)}
        title="Start a new game?"
        maxWidth="sm"
      >
        <div className="px-6 py-5 space-y-4">
          <p className="text-sm text-[var(--text-sec)]">
            This ends your current league in progress and returns you to team
            selection. Your saved slots are untouched — you can reload an earlier
            save from Save/Load. Continue?
          </p>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => setShowNewGameConfirm(false)}
              disabled={startingNewGame}
            >
              Cancel
            </Button>
            <Button
              onClick={handleStartNewGame}
              disabled={startingNewGame}
              className="!bg-red-600 hover:!bg-red-700"
            >
              {startingNewGame ? 'Starting…' : 'Start New Game'}
            </Button>
          </div>
        </div>
      </Modal>
    </GameShell>
  );
}

function ImportLeagueCard() {
  const { newLeague, userTeamId, teams } = useGameStore();
  const [importUrl, setImportUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userTeam = teams.find(t => t.id === userTeamId);

  async function handleImport() {
    if (!importUrl.trim()) return;
    setImporting(true);
    setError(null);
    setResult(null);
    try {
      await newLeague(userTeam?.abbreviation ?? 'BUF', importUrl.trim());
      setResult('League imported successfully! Page will refresh.');
    } catch {
      setError('Failed to import league file. Check the URL and try again.');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--text-sec)]">
        Import a league file from a URL to replace your current league with custom teams, players, and draft prospects.
        This will reset your current league progress.
      </p>
      <div className="flex gap-2">
        <input
          type="url"
          value={importUrl}
          onChange={(e) => setImportUrl(e.target.value)}
          placeholder="https://example.com/league-file.json"
          className="flex-1 px-3 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--surface-2)] outline-none focus:border-blue-500"
          onKeyDown={(e) => e.key === 'Enter' && handleImport()}
        />
        <Button size="sm" onClick={handleImport} disabled={importing || !importUrl.trim()}>
          {importing ? 'Importing...' : 'Import & Reset'}
        </Button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {result && <p className="text-xs text-green-600">{result}</p>}
      <p className="text-[10px] text-[var(--text-sec)]">
        ⚠️ This will replace your entire league. Save your current game first if you want to keep it.
      </p>
    </div>
  );
}
