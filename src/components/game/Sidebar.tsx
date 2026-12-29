'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useGameStore, flushToStorage } from '@/lib/engine/store';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { getItem as idbGetItem, setItem as idbSetItem } from '@bs/core/storage';
import { getDeviceId, setCloudSyncEnabled } from '@bs/core/supabase/cloud-saves';
import { peekCloudAutosave, pullCloudAutosave } from '@/lib/data/cloudAutosave';
import { backupLeagueToFreeSlot } from '@/lib/saves/backupToFreeSlot';
import {
  SAVE_SLOT_NUMBERS,
  deleteSlot,
  downloadSlot,
  listSlots,
  localSlotKey,
  markSlotSaved,
  renameSlot,
  uploadPendingSlots,
  type SlotAccountState,
  type SlotView,
} from '@/lib/saves/cloudSlots';
import { formatRecord } from '@/types';
import { openFeedback } from '@bs/core/feedback/client';
import { pricingHref } from '@bs/core/analytics/paywall';
import { loginHref } from '@bs/core/analytics/signup';

const NAV_SECTIONS = [
  {
    label: 'League',
    items: [
      { href: '/', label: 'Dashboard', icon: '🏟️' },
      { href: '/standings', label: 'Standings', icon: '📊' },
      { href: '/playoffs', label: 'Playoffs', icon: '🏆' },
      { href: '/stats', label: 'Stats', icon: '📈' },
      { href: '/gm-rankings', label: 'Rankings', icon: '🏆' },
      { href: '/players', label: 'Player Search', icon: '🔍' },
      { href: '/news', label: 'News', icon: '📰' },
      { href: '/history', label: 'History', icon: '🗃️' },
      { href: '/hall-of-fame', label: 'Hall of Fame', icon: '🏛️' },
    ],
  },
  {
    label: 'Team',
    items: [
      { href: '/roster', label: 'Roster', icon: '👥' },
      { href: '/staff', label: 'Staff', icon: '🧑‍💼' },
      { href: '/finances', label: 'Finances', icon: '💰' },
    ],
  },
  {
    label: 'Players',
    items: [
      { href: '/re-sign', label: 'Re-signing', icon: '✍️' },
      { href: '/draft-preview', label: 'Draft Preview', icon: '🔭' },
      { href: '/draft', label: 'Draft', icon: '🎯' },
      { href: '/draft-recap', label: 'Draft Recap', icon: '📋' },
      { href: '/free-agency', label: 'Free Agency', icon: '🖊️' },
      { href: '/trades', label: 'Trades', icon: '🔄' },
    ],
  },
  {
    label: 'Other',
    items: [
      { href: '/settings', label: 'Settings', icon: '⚙️' },
    ],
  },
];

// Flat list for backward compatibility
const NAV_ITEMS = NAV_SECTIONS.flatMap(s => s.items);

const PHASE_LABELS: Record<string, string> = {
  preseason: 'Preseason',
  regular: 'Regular Season',
  playoffs: 'Playoffs',
  resigning: 'Re-signing',
  draft: 'Draft',
  freeAgency: 'Free Agency',
  offseason: 'Offseason',
};

const SLOT_STATUS: Record<SlotAccountState, string> = {
  synced: 'Synced to your account: the same slots on every device you sign in on.',
  off: 'Cloud sync is off on this device (Settings), so these slots are only in this browser.',
  'signed-out': 'Saved in this browser only. Sign in to use your slots on other devices.',
  unavailable: "Couldn't reach your account, so this shows this browser's slots.",
};

function SaveSlotPanel({ onClose }: { onClose: () => void }) {
  const { saveToSlot, loadFromSlot } = useGameStore();
  const [refreshKey, setRefreshKey] = useState(0);
  const [account, setAccount] = useState<SlotAccountState | null>(null);
  const [views, setViews] = useState<SlotView[]>(SAVE_SLOT_NUMBERS.map(slot => ({ slot, source: 'empty' as const, meta: null, needsUpload: false })));
  const [otherDeviceLeague, setOtherDeviceLeague] = useState<{ updatedAt: string } | null>(null);
  const [editingSlot, setEditingSlot] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [confirmDeleteSlot, setConfirmDeleteSlot] = useState<number | null>(null);
  const [saveFailedSlot, setSaveFailedSlot] = useState<number | null>(null);
  const [busySlot, setBusySlot] = useState<number | 'current' | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const uploadedOnce = useRef(false);

  // A slot is a copy of the autosave, so the autosave has to land first. Either
  // write can be refused by the browser (storage full or blocked); say so
  // instead of leaving a button that does nothing.
  async function handleSave(slot: number) {
    setSaveFailedSlot(null);
    try {
      if (!(await flushToStorage())) throw new Error('autosave did not land');
      await saveToSlot(slot);
      const data = await idbGetItem(localSlotKey(slot));
      if (!data) throw new Error('slot write did not land');
      await markSlotSaved(slot, data);
      setRefreshKey(k => k + 1);
    } catch (err) {
      console.error('[save-slot] save failed', err);
      setSaveFailedSlot(slot);
    }
  }

  useEffect(() => {
    let live = true;
    (async () => {
      const res = await listSlots();
      if (!live) return;
      setAccount(res.account);
      setViews(res.slots);
      // Slots this device has that the account doesn't: send them up once per
      // opening, then redraw so the panel shows them as synced.
      if (res.account === 'synced' && !uploadedOnce.current && res.slots.some(v => v.needsUpload)) {
        uploadedOnce.current = true;
        void uploadPendingSlots(res.slots).then(() => { if (live) setRefreshKey(k => k + 1); });
      }
      if (res.account === 'synced' || res.account === 'off') {
        const remote = await peekCloudAutosave();
        if (!live) return;
        setOtherDeviceLeague(
          remote?.device_id && remote.device_id !== getDeviceId() ? { updatedAt: remote.updated_at } : null,
        );
      }
    })();
    return () => { live = false; };
  }, [refreshKey]);

  async function handleLoad(view: SlotView) {
    setLoadError(null);
    if (view.source === 'local') {
      await loadFromSlot(view.slot);
      return;
    }
    if (view.source !== 'cloud' || !view.meta) return;
    setBusySlot(view.slot);
    const json = await downloadSlot(view.slot, view.meta);
    if (!json) {
      setBusySlot(null);
      setLoadError("Couldn't download that save. Check your connection and try again.");
      return;
    }
    await loadFromSlot(view.slot);
  }

  // The league last played on another device signed in to this account.
  async function handleLoadOtherDevice() {
    setLoadError(null);
    setBusySlot('current');
    try {
      const json = await pullCloudAutosave();
      if (!json) throw new Error('download failed');
      // Keep the league open here: it goes to a free slot before being replaced.
      if (useGameStore.getState().teams.length > 0) {
        await flushToStorage();
        if ((await backupLeagueToFreeSlot()) === 0) {
          setBusySlot(null);
          setLoadError('All 5 slots are full. Delete one first so the league open here is kept.');
          return;
        }
      }
      await idbSetItem('gridiron-gm-autosave', json);
      setCloudSyncEnabled(true);
      window.location.reload();
    } catch {
      setBusySlot(null);
      setLoadError("Couldn't download that league. Check your connection and try again.");
    }
  }

  async function handleDelete(view: SlotView) {
    await deleteSlot(view.slot, view.meta);
    setConfirmDeleteSlot(null);
    setSaveFailedSlot(null);
    setRefreshKey(k => k + 1);
    // A deleted slot frees room: if the autosave was being refused, try it again now.
    void flushToStorage();
  }

  async function handleRename(view: SlotView) {
    await renameSlot(view.slot, editName.trim() || null, view);
    setEditingSlot(null);
    setRefreshKey(k => k + 1);
  }

  function getSlotLabel(view: SlotView) {
    const meta = view.meta;
    if (!meta) return 'Empty';
    if (meta.name) return meta.name;
    return `${meta.teamAbbr} S${meta.season} (${meta.wins}-${meta.losses})`;
  }

  return (
    <div className="mb-2 md:absolute md:bottom-full md:left-0 md:right-0 bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3 shadow-xl z-50 max-h-[60vh] overflow-y-auto">
      <div className="text-xs font-bold text-[var(--text-sec)] uppercase tracking-wider mb-1">Save Slots</div>
      {account && (
        <p className="text-[11px] leading-snug text-[var(--text-sec)] mb-2">{SLOT_STATUS[account]}</p>
      )}
      {otherDeviceLeague && (
        <div className="mb-3 rounded border border-blue-500/30 bg-blue-500/5 p-2">
          <p className="text-[11px] leading-snug text-[var(--text)] mb-1">
            Your latest league from another device
            <span className="text-[var(--text-sec)]"> (saved {new Date(otherDeviceLeague.updatedAt).toLocaleString()})</span>
          </p>
          <button
            onClick={handleLoadOtherDevice}
            disabled={busySlot !== null}
            className="w-full text-xs py-1 rounded bg-blue-600 text-white hover:bg-blue-700 transition-colors disabled:opacity-60"
          >
            {busySlot === 'current' ? 'Loading…' : 'Load it'}
          </button>
        </div>
      )}
      {loadError && (
        <p role="alert" className="mb-2 text-[11px] leading-snug text-red-600">{loadError}</p>
      )}
      {views.map(view => {
        const slot = view.slot;
        const meta = view.meta;
        return (
          <div key={slot} className="mb-2">
            <div className="flex items-center gap-1 mb-1">
              <span className="text-xs text-[var(--text-sec)] font-medium shrink-0">Slot {slot}:</span>
              {editingSlot === slot ? (
                <input
                  autoFocus
                  className="flex-1 text-xs bg-[var(--surface-2)] border border-[var(--border)] rounded px-1.5 py-0.5 text-[var(--text)] outline-none focus:border-blue-500"
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') handleRename(view); if (e.key === 'Escape') setEditingSlot(null); }}
                  onBlur={() => handleRename(view)}
                  placeholder={meta ? `${meta.teamAbbr} S${meta.season}` : 'Name...'}
                />
              ) : (
                <>
                  <span className="text-xs text-[var(--text-sec)] truncate flex-1">
                    {getSlotLabel(view)}
                    {view.source === 'cloud' && <span className="text-blue-600"> · from another device</span>}
                  </span>
                  {meta && (
                    <button
                      onClick={() => { setEditingSlot(slot); setEditName(meta.name ?? ''); }}
                      className="text-[10px] text-[var(--text-sec)] hover:text-blue-500 transition-colors shrink-0"
                      title="Rename save"
                    >
                      ✏️
                    </button>
                  )}
                </>
              )}
            </div>
            {confirmDeleteSlot === slot ? (
              <div className="flex gap-1">
                <button
                  onClick={() => handleDelete(view)}
                  className="flex-1 text-xs py-1 rounded bg-red-600/20 text-red-600 hover:bg-red-600/30 transition-colors font-medium"
                >
                  Confirm Delete
                </button>
                <button
                  onClick={() => setConfirmDeleteSlot(null)}
                  className="flex-1 text-xs py-1 rounded bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)] transition-colors"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex gap-1">
                <button
                  onClick={() => handleSave(slot)}
                  disabled={busySlot !== null}
                  className="flex-1 text-xs py-1 rounded bg-blue-600/20 text-blue-600 hover:bg-blue-600/30 transition-colors"
                >
                  Save
                </button>
                {meta && (
                  <>
                    <button
                      onClick={() => handleLoad(view)}
                      disabled={busySlot !== null}
                      className="flex-1 text-xs py-1 rounded bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)] transition-colors"
                    >
                      {busySlot === slot ? 'Loading…' : 'Load'}
                    </button>
                    <button
                      onClick={() => setConfirmDeleteSlot(slot)}
                      className="text-xs py-1 px-2 rounded bg-red-600/10 text-red-500 hover:bg-red-600/20 hover:text-red-600 transition-colors"
                      title="Delete this save"
                    >
                      ✕
                    </button>
                  </>
                )}
              </div>
            )}
            {saveFailedSlot === slot && (
              <p role="alert" className="mt-1 text-[11px] leading-snug text-red-600">
                Couldn&apos;t save. This browser&apos;s storage is full or blocked.
              </p>
            )}
          </div>
        );
      })}
      <button
        onClick={onClose}
        className="w-full text-xs py-1 rounded text-[var(--text-sec)] hover:text-[var(--text)] transition-colors mt-1"
      >
        Close
      </button>
    </div>
  );
}

function AccountSection() {
  const { user, tier, isAdmin, isFoundingMember, signOut, loading } = useSubscription();
  const pathname = usePathname();

  if (loading && !user) return null;

  if (!user) {
    return (
      <div className="p-3 border-b md:border-b-0 md:border-t border-[var(--border)]">
        <Link
          href={loginHref('sidebar', { mode: 'signup', next: pathname || '/' })}
          className="flex items-center justify-center w-full text-sm py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors font-bold"
        >
          Sign Up Free
        </Link>
        <Link
          href={loginHref('sidebar', { next: pathname || '/' })}
          className="flex items-center justify-center w-full min-h-10 md:min-h-0 text-sm md:text-xs py-1.5 mt-1.5 rounded-lg bg-blue-600/10 text-blue-600 hover:bg-blue-600/20 transition-colors font-medium"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="p-3 border-b md:border-b-0 md:border-t border-[var(--border)]">
      <div className="flex items-center gap-2 mb-2">
        <div className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold shrink-0">
          {user.email?.[0]?.toUpperCase() ?? '?'}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-xs font-medium truncate">{user.email}</div>
          {isFoundingMember && (
            <div className="text-[9px] font-bold text-amber-600">⭐ Founding Member</div>
          )}
        </div>
      </div>
      {/* The only persistent upgrade path in the game. Before this, a free user
          could only reach /pricing by exhausting scout points in the draft or
          intel reports in free agency — which is why just 7% of players had
          ever seen the pricing page. Gate on entitlement, not raw tier: a
          founder/admin's tier can resolve to 'free' before fetchSubscription
          completes (see SubscriptionProvider), so check the flags explicitly. */}
      {tier === 'free' && !isFoundingMember && !isAdmin && (
        <Link
          href={pricingHref('sidebar')}
          className="block text-sm md:text-[10px] text-center py-2.5 md:py-1.5 mb-1.5 md:mb-1 rounded-lg md:rounded bg-blue-600 text-white hover:bg-blue-700 transition-colors font-bold"
        >
          ⚡ Upgrade to Premium
        </Link>
      )}
      {isAdmin && (
        <Link
          href="/admin/analytics"
          className="block text-[10px] text-center py-1 mb-1 rounded bg-amber-100 text-amber-700 hover:bg-amber-200 transition-colors font-medium"
        >
          📊 Analytics
        </Link>
      )}
      <div className="flex gap-1">
        <button
          onClick={async () => {
            try { await signOut(); } catch { /* ignore sign out errors */ }
            window.location.href = loginHref('sidebar_signout');
          }}
          className="flex-1 min-h-10 md:min-h-0 text-sm md:text-[10px] text-center py-1 rounded-lg md:rounded bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)] transition-colors"
        >
          Sign Out
        </button>
      </div>
    </div>
  );
}

export function Sidebar({ onNavigate }: { onNavigate?: () => void } = {}) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    season, week, phase, teams, userTeamId, resetLeague,
    newsItems, resigningPlayers, tradeProposals, freeAgents, draftOrder, draftResults,
    leagueSettings, expansionDraft, newsLastReadWeek, newsLastReadSeason,
  } = useGameStore();
  const userTeam = teams.find(t => t.id === userTeamId);
  const [showSavePanel, setShowSavePanel] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const unreadNews = newsItems.filter(n =>
    n.isUserTeam && (n.season > newsLastReadSeason || (n.season === newsLastReadSeason && n.week > newsLastReadWeek))
  ).length;
  const pendingTrades = tradeProposals.filter(p => p.status === 'pending').length;

  function getBadge(href: string): { text: string; variant: 'blue' | 'red' | 'amber' } | null {
    if (href === '/news' && unreadNews > 0) return { text: String(unreadNews > 99 ? '99+' : unreadNews), variant: 'blue' };
    if (href === '/trades' && pendingTrades > 0) return { text: String(pendingTrades), variant: 'red' };
    if (href === '/re-sign' && phase === 'resigning' && resigningPlayers.length > 0)
      return { text: String(resigningPlayers.length), variant: 'amber' };
    if (href === '/draft' && phase === 'draft' && draftOrder[0] === userTeamId)
      return { text: 'Your Pick!', variant: 'red' };
    if (href === '/free-agency' && phase === 'freeAgency' && freeAgents.length > 0)
      return { text: 'FA Open', variant: 'amber' };
    return null;
  }

  return (
    <aside className="w-[260px] min-w-[260px] shrink-0 bg-[var(--surface)] border-r border-[var(--border)] flex flex-col h-[100dvh] sticky top-0 overflow-y-auto md:overflow-visible">
      {/* Phones: the whole drawer scrolls, so the nav keeps its full height
          instead of being squeezed behind the pinned blocks below it. The nav
          and feedback button are ordered last there, so the account and
          Save/Load / New League controls sit at the top instead of below a
          long scroll (Tyler 12/29). */}
      <div className="p-4 border-b border-[var(--border)]">
        <h1 className="text-xl font-extrabold tracking-tight">
          <span className="text-blue-600">BS</span>
          <span className="text-[var(--text-sec)]"> Football</span>
        </h1>
      </div>

      {userTeam && (
        <div className="p-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2 mb-1">
            <TeamLogo
              abbreviation={userTeam.abbreviation}
              primaryColor={userTeam.primaryColor}
              secondaryColor={userTeam.secondaryColor} logoUrl={userTeam.logoUrl}
              size="md"
            />
            <div>
              <div className="text-sm font-bold">{userTeam.city}</div>
              <div className="text-xs text-[var(--text-sec)]">{userTeam.name}</div>
            </div>
          </div>
          <div className="mt-2 text-xs text-[var(--text-sec)]">
            {formatRecord(userTeam.record)}
          </div>
        </div>
      )}

      <div className="p-3 border-b border-[var(--border)] text-xs">
        <div className="text-[var(--text-sec)]">
          Season {season} · Week {week} · <span style={{ color: 'var(--team-primary)' }}>{PHASE_LABELS[phase] ?? phase}</span>
        </div>
      </div>

      <nav className="order-1 md:order-none flex-none md:flex-1 md:min-h-0 p-2 md:overflow-y-auto">
        {NAV_SECTIONS.map(section => {
          const visibleItems = section.items.filter(item => {
            if (item.href === '/trades') {
              if (phase === 'playoffs') return false;
              const deadlineWeek = leagueSettings?.tradeDeadlineWeek ?? 12;
              if (phase === 'regular' && week > deadlineWeek + 1) return false;
            }
            if (item.href === '/draft-recap' && draftResults.length === 0) return false;
            return true;
          });
          // Inject QB Pyramid link into League section when BS Mode is active
          if (section.label === 'League' && leagueSettings?.bsMode) {
            visibleItems.push({ href: '/qb-pyramid', label: 'QB Pyramid', icon: '🔺' });
          }
          // Inject Expansion link into Other section. Gate it on the same
          // conditions the engine enforces — God Mode on AND the re-signing or
          // free agency phase — so the link never leads to a silent no-op.
          if (section.label === 'Other') {
            const canExpand = (leagueSettings?.godMode ?? false)
              && (phase === 'freeAgency' || phase === 'resigning');
            if (canExpand || expansionDraft) {
              visibleItems.unshift({ href: '/expansion', label: 'Expansion', icon: '🏗️' });
            }
          }
          if (visibleItems.length === 0) return null;
          return (
            <div key={section.label} className="mb-2">
              <div className="text-[9px] font-bold uppercase tracking-widest text-[var(--text-sec)]/50 px-3 pt-2 pb-1">{section.label}</div>
              {visibleItems.map(item => {
          // Some entries cover multiple URLs via shared tab bars — highlight
          // the parent nav entry whichever sibling URL the user is on.
          const sharedRankings = item.href === '/gm-rankings' && (pathname === '/awards' || pathname === '/power-rankings' || pathname === '/top-100');
          const sharedNews = item.href === '/news' && pathname === '/recap';
          const active = pathname === item.href || sharedRankings || sharedNews;
          const badge = getBadge(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={`
                flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium mb-0.5
                transition-colors
                ${active
                  ? 'bg-[var(--team-primary-light)] text-[var(--team-primary)]'
                  : 'text-[var(--text-sec)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]'}
              `}
            >
              <span className="text-base">{item.icon}</span>
              <span className="flex-1">{item.label}</span>
              {badge && (
                <span className={`text-xs rounded-full px-1.5 py-0.5 min-w-[20px] text-center font-bold ${
                  badge.variant === 'red' ? 'bg-red-600 text-white' :
                  badge.variant === 'amber' ? 'bg-amber-500 text-black' :
                  'bg-blue-600 text-white'
                }`}>
                  {badge.text}
                </span>
              )}
            </Link>
          );
              })}
            </div>
          );
        })}
      </nav>

      {/* Feedback entry point */}
      <div className="order-1 md:order-none px-2 pb-2 space-y-1">
        {/* Pinned (outside the scrolling nav) so it's always in view: the
            Booth owns the bottom-right corner on game screens, so this is the
            in-game door to the feedback modal. */}
        <button
          onClick={() => { onNavigate?.(); openFeedback(); }}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left bg-blue-600/10 text-blue-700 hover:bg-blue-600/20 transition-colors"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          <span className="min-w-0">
            <span className="block text-sm font-semibold leading-tight">Feedback &amp; questions</span>
            <span className="block text-[11px] text-blue-700/70 leading-tight mt-0.5">Report a bug, suggest an idea, ask</span>
          </span>
        </button>
      </div>

      {/* Account section */}
      <AccountSection />

      {/* Footer: save/reset controls */}
      <div className="p-3 border-b md:border-b-0 md:border-t border-[var(--border)] relative">
        {showSavePanel && <SaveSlotPanel onClose={() => setShowSavePanel(false)} />}

        <div className="flex gap-1">
          <button
            onClick={() => setShowSavePanel(v => !v)}
            className="flex-1 min-h-10 md:min-h-0 text-sm md:text-xs font-medium py-1.5 rounded-lg bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)] transition-colors"
          >
            Save/Load
          </button>
          {confirmReset ? (
            <button
              onClick={async () => {
                // Explicit nuke: in-memory reset, persisted-state wipe, then a
                // hard navigation so the homepage mounts fresh and can't see
                // any rehydrated remnants of the old league.
                resetLeague();
                setConfirmReset(false);
                try {
                  await flushToStorage();
                  // Belt-and-suspenders: also clear the persist middleware's
                  // own storage record so onRehydrateStorage can't bring back
                  // the old userTeamId on a future load.
                  await (useGameStore as unknown as { persist?: { clearStorage?: () => Promise<void> | void } })
                    .persist?.clearStorage?.();
                } catch (err) {
                  console.error('[New League] storage clear failed', err);
                }
                // Hard navigate (not router.push) so React/Zustand don't
                // carry over any in-memory state from the previous mount —
                // some users were getting routed back to their old team.
                window.location.href = '/';
              }}
              className="flex-1 min-h-10 md:min-h-0 text-sm md:text-xs font-medium py-1.5 rounded-lg bg-red-600/20 text-red-600 hover:bg-red-600/30 transition-colors"
            >
              Confirm?
            </button>
          ) : (
            <button
              onClick={() => setConfirmReset(true)}
              className="flex-1 min-h-10 md:min-h-0 text-sm md:text-xs font-medium py-1.5 rounded-lg bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)] transition-colors"
            >
              New League
            </button>
          )}
        </div>
        <div className="hidden md:block text-center text-[9px] text-[var(--text-sec)]/40 py-1">v0.13</div>
      </div>
    </aside>
  );
}
