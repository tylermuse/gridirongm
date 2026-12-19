'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { trackEvent } from '@bs/core/analytics/track';
import { loginHref } from '@bs/core/analytics/signup';
import { createClient } from '@bs/core/supabase/client';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { SavedMockToast } from '@/components/mock/SavedMockToast';
import { MOCK_SAVED_EVENT, saveMock, stashPendingMock, type SavedMockInput } from '@/lib/savedMocks';
import { savedMockFor } from '@/lib/mockDraft/savedMock';
import { GradePill } from './GradePill';
import {
  classGrade,
  isAllTeams,
  type DraftSettings,
  type MadePick,
  type MockDraftData,
  type MockTeam,
  type ReplayResult,
} from '@/lib/mockDraft/engine';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TeamLogo } from '@/components/ui/TeamLogo';

/** The standard 2026 league, same file and start mode as the card on /rosters. */
const ROSTER_FILE = 'FBGM_NFL_Roster_2026_Updated.json';

function PickRow({ pick, team, via }: { pick: MadePick; team?: MockTeam; via?: string }) {
  const { prospect, slot, grade } = pick;
  return (
    <li className={`flex items-center gap-2 px-3 py-2 text-sm border-b border-[var(--border)] last:border-b-0 ${pick.isUser ? 'bg-amber-50' : ''}`}>
      <span className="w-7 shrink-0 text-xs font-semibold tabular-nums text-[var(--text-sec)]">{slot.pick}</span>
      {team && <TeamLogo abbreviation={team.abbrev} primaryColor={team.colors[0]} secondaryColor={team.colors[1]} logoUrl={team.imgURL || undefined} logoOnWhite size="xs" />}
      {team && (
        <span className="w-20 shrink-0 text-xs text-[var(--text-sec)] truncate">
          {team.abbrev}
          {via && ` via ${via}`}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-[var(--text)]">
        <span className="font-semibold">
          {prospect.firstName} {prospect.lastName}
        </span>{' '}
        <span className="text-[var(--text-sec)]">
          {prospect.pos}, {prospect.college}
        </span>
      </span>
      <GradePill grade={grade} />
    </li>
  );
}

function ShareButton({ data, shareQuery, primaryTeam }: { data: MockDraftData; shareQuery: string; primaryTeam?: MockTeam }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [shareUrl, setShareUrl] = useState('');
  const { user } = useSubscription();

  async function handleShare() {
    if (primaryTeam) trackEvent('mock_bridge', { team: primaryTeam.abbrev, action: 'share', signedIn: !!user });
    const url = `${window.location.origin}/mock-draft?${shareQuery}`;
    const title = primaryTeam
      ? `My ${data.draftYear} ${primaryTeam.name} mock draft`
      : `My ${data.draftYear} NFL mock draft`;

    // Desktop browsers can expose navigator.share too, but a copied link is what people want there.
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title, url });
        trackEvent('mock_draft_share', { method: 'native' });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Share sheet unavailable: fall through to copying.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
      trackEvent('mock_draft_share', { method: 'clipboard' });
    } catch {
      setShareUrl(url);
      setStatus('failed');
      trackEvent('mock_draft_share', { method: 'manual' });
    }
  }

  return (
    <div>
      <Button variant="secondary" size="lg" onClick={handleShare}>
        {status === 'copied' ? 'Link copied' : 'Share'}
      </Button>
      {status === 'failed' && (
        <label className="block mt-2 text-xs text-blue-50">
          Copy this link:
          <input
            readOnly
            value={shareUrl}
            onFocus={(e) => e.target.select()}
            className="block w-full mt-1 px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          />
        </label>
      )}
    </div>
  );
}

/**
 * "Save this mock". Signed in, it saves on the spot. A guest gets the same
 * slim prompt the game shows after a first game (GuestBackupPrompt, PR #794),
 * worded for this mock; the mock is stashed in localStorage before they leave
 * for sign-up, and PendingMockSaver writes it once they're back signed in.
 */
function useSaveMock(mock: SavedMockInput | null) {
  const { user, loading } = useSubscription();
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'prompt'>('idle');
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'error' } | null>(null);
  const [enabled] = useState(() => !!createClient());

  // Back from sign-up: PendingMockSaver saves the stashed copy of this mock, so don't offer to save it twice.
  const shareParams = mock?.shareParams;
  useEffect(() => {
    if (!shareParams) return;
    const onSaved = (e: Event) => {
      if ((e as CustomEvent<string>).detail === shareParams) setStatus('saved');
    };
    window.addEventListener(MOCK_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(MOCK_SAVED_EVENT, onSaved);
  }, [shareParams]);

  async function save() {
    if (!mock || loading || status === 'saving' || status === 'saved') return;
    trackEvent('mock_bridge', { team: mock.team, action: 'save', signedIn: !!user });
    if (!user) {
      setStatus('prompt');
      return;
    }
    setStatus('saving');
    const res = await saveMock(mock);
    if (res.ok) {
      setStatus('saved');
      setToast({ message: 'Saved to My Mocks', tone: 'ok' });
      trackEvent('mock_saved', { team: mock.team, postAuth: false });
    } else {
      setStatus('idle');
      setToast({ message: 'Couldn’t save this mock. Try again.', tone: 'error' });
    }
  }

  const clearToast = useCallback(() => setToast(null), []);
  return { enabled: enabled && !!mock, status, save, dismiss: () => setStatus('idle'), toast, clearToast };
}

function SaveMockPrompt({ mock, teamName, shareQuery, onDismiss }: { mock: SavedMockInput; teamName: string; shareQuery: string; onDismiss: () => void }) {
  const router = useRouter();
  const next = `/mock-draft?${shareQuery}`;
  function go(mode: 'signup' | 'signin') {
    stashPendingMock(mock);
    trackEvent('mock_save_prompt_clicked', { team: mock.team, mode });
    router.push(loginHref('mock_results', { mode: mode === 'signup' ? 'signup' : undefined, reason: 'mock', next }));
  }
  return (
    <div
      role="status"
      className="mt-4 flex flex-col gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-left sm:flex-row sm:items-center sm:gap-4"
    >
      <p className="min-w-0 flex-1 text-sm text-blue-900">
        <span className="font-semibold">Create a free account to save your {teamName} mock.</span>{' '}
        It goes in My Mocks, so you can pull it up on any device.
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <button
          onClick={() => go('signup')}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-blue-700"
        >
          Create free account
        </button>
        <button
          onClick={() => go('signin')}
          className="rounded-lg px-2 py-1.5 text-xs font-semibold text-blue-900 transition-colors hover:underline"
        >
          Sign in
        </button>
        <button
          onClick={onDismiss}
          className="rounded-lg px-2 py-1.5 text-xs font-medium text-blue-900/70 transition-colors hover:text-blue-900"
        >
          Not now
        </button>
      </div>
    </div>
  );
}

export function ResultsScreen({
  data,
  settings,
  replay,
  asOf,
  shareQuery,
  onRunAnother,
}: {
  data: MockDraftData;
  settings: DraftSettings;
  replay: ReplayResult;
  asOf: string;
  shareQuery: string;
  onRunAnother: () => void;
}) {
  const teams = useMemo(() => new Map(data.teams.map((t) => [t.tid, t])), [data]);
  const allTeams = isAllTeams(data, settings.userTids);

  const userClasses = useMemo(
    () =>
      settings.userTids
        .map((tid) => ({ team: teams.get(tid), picks: replay.picks.filter((p) => p.slot.tid === tid) }))
        .filter((c): c is { team: MockTeam; picks: MadePick[] } => Boolean(c.team) && c.picks.length > 0),
    [settings.userTids, teams, replay.picks],
  );

  const rounds = useMemo(() => {
    const byRound = new Map<number, MadePick[]>();
    for (const pick of replay.picks) {
      byRound.set(pick.slot.round, [...(byRound.get(pick.slot.round) ?? []), pick]);
    }
    return [...byRound.entries()];
  }, [replay.picks]);

  // All-32 and AI-only mocks have no one team to hand off to, so the CTA opens the plain picker.
  const primaryTeam = allTeams ? undefined : userClasses[0]?.team;
  // With one team, the game can open at this draft with these picks made (startAtMockDraft).
  const savedMock = useMemo(
    () => (primaryTeam ? savedMockFor(data, settings, replay, primaryTeam.tid, shareQuery) : null),
    [data, settings, replay, primaryTeam, shareQuery],
  );
  const saver = useSaveMock(savedMock);
  const { user } = useSubscription();

  const leagueHref = `/?roster=/rosters/${ROSTER_FILE}?v=${asOf}&startMode=regular${
    primaryTeam ? `&team=${primaryTeam.abbrev}&mock=${encodeURIComponent(shareQuery)}` : ''
  }`;
  // One team: play the real season from this week with the class queued for its draft (/mock-draft/play).
  const playHref = primaryTeam ? `/mock-draft/play?mock=${encodeURIComponent(shareQuery)}` : leagueHref;

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-blue-600 p-5 text-white shadow-sm sm:p-6">
        <h2 className="text-lg font-bold">
          {primaryTeam
            ? `Keep going: run the ${primaryTeam.name} from Week ${data.currentWeek}, with this class queued for the ${data.draftYear} draft`
            : `Take over any team at Week ${data.currentWeek} and draft this class for real next spring`}
        </h2>
        <p className="text-sm text-blue-50 mt-1 mb-4 max-w-3xl">
          {primaryTeam
            ? `Take over the real ${primaryTeam.name} roster as it stands this week. When the ${data.draftYear} draft reaches your picks, it takes these players if they're still on the board. You can always pick by hand. Free, in your browser, no sign-up.`
            : `In BS Football, the ${data.draftYear} draft comes after you finish the ${data.season} season. It's free to play in your browser.`}
        </p>
        <div className="flex flex-wrap items-start gap-3">
          <Link
            href={playHref}
            onClick={() => {
              trackEvent('mock_draft_cta_click', { team: primaryTeam?.abbrev ?? null, rounds: settings.rounds });
              if (primaryTeam) trackEvent('mock_bridge', { team: primaryTeam.abbrev, action: 'play', signedIn: !!user });
            }}
            className="inline-flex items-center justify-center px-6 py-3 rounded-lg bg-white text-blue-700 hover:bg-blue-50 font-semibold shadow-sm transition-colors"
          >
            {primaryTeam ? `Play the ${primaryTeam.name} season with this class →` : 'Play this class in BS Football →'}
          </Link>
          {saver.enabled && (
            <Button variant="secondary" size="lg" onClick={saver.save} disabled={saver.status === 'saving' || saver.status === 'saved'}>
              {saver.status === 'saved' ? 'Saved ✓' : saver.status === 'saving' ? 'Saving…' : 'Save this mock'}
            </Button>
          )}
          <ShareButton data={data} shareQuery={shareQuery} primaryTeam={primaryTeam} />
          <Button variant="ghost" size="lg" onClick={onRunAnother} className="!text-white hover:!bg-white/15">
            Run another mock
          </Button>
        </div>
        {saver.status === 'prompt' && savedMock && primaryTeam && (
          <SaveMockPrompt mock={savedMock} teamName={primaryTeam.name} shareQuery={shareQuery} onDismiss={saver.dismiss} />
        )}
        {(primaryTeam || user) && (
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-blue-50">
            {primaryTeam && (
              <Link
                href={leagueHref}
                onClick={() => trackEvent('mock_draft_cta_click', { team: primaryTeam.abbrev, rounds: settings.rounds, variant: 'start_at_draft' })}
                className="underline"
              >
                Or skip ahead: sim to the {data.draftYear} draft with these picks made
              </Link>
            )}
            {user && <Link href="/mock-draft/mine" className="font-semibold underline">My Mocks</Link>}
          </p>
        )}
      </div>
      {saver.toast && <SavedMockToast message={saver.toast.message} tone={saver.toast.tone} onDone={saver.clearToast} />}

      {userClasses.length > 0 && (
        <section>
          <h2 className="text-lg font-bold text-gray-900 mb-2">{userClasses.length === 1 ? 'Your class' : 'Your classes'}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {userClasses.map(({ team, picks }) => {
              const grade = classGrade(picks) ?? '';
              return (
                <Card key={team.tid} className="!p-0 overflow-hidden shadow-sm">
                  <div className="h-1.5" style={{ backgroundColor: team.colors[0] }} aria-hidden="true" />
                  <div className="flex items-center gap-3 p-4 border-b border-[var(--border)]">
                    <TeamLogo abbreviation={team.abbrev} primaryColor={team.colors[0]} secondaryColor={team.colors[1]} logoUrl={team.imgURL || undefined} logoOnWhite size="lg" />
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-[var(--text)] truncate">
                        {team.region} {team.name}
                      </div>
                      <div className="text-xs text-[var(--text-sec)]">
                        {picks.length} {picks.length === 1 ? 'pick' : 'picks'}
                      </div>
                    </div>
                    <div className="text-center shrink-0">
                      <GradePill grade={grade} size="lg" />
                      <div className="text-[10px] uppercase tracking-wide text-[var(--text-sec)] mt-1">Class</div>
                    </div>
                  </div>
                  <ul>
                    {picks.map((pick) => (
                      <PickRow key={pick.slot.pick} pick={{ ...pick, isUser: false }} />
                    ))}
                  </ul>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      <section className="space-y-4">
        {rounds.map(([round, picks]) => (
          <div key={round}>
            <h2 className="text-lg font-bold text-gray-900 mb-2">Round {round}</h2>
            <ul className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
              {picks.map((pick) => (
                <PickRow
                  key={pick.slot.pick}
                  pick={pick}
                  team={teams.get(pick.slot.tid)}
                  via={pick.slot.tid !== pick.slot.originalTid ? teams.get(pick.slot.originalTid)?.abbrev : undefined}
                />
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
