'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { listLeagues, deleteLeague, renameLeague, type LeagueSaveMeta } from '@/lib/persistence/db';
import { HOOPS_LEAGUE_TEAMS } from '@/lib/data/teams';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { NewsFeed } from '@/components/feed/NewsFeed';
import { TeamHero } from '@/components/dashboard/TeamHero';
import { TradeOffersBanner } from '@/components/dashboard/TradeOffersBanner';
import { TradeArrivalNote } from '@/components/trade/TradeArrivalNote';
import { OwnerObjectivesCard } from '@/components/owner/OwnerObjectivesCard';
import { NextMatchupCard } from '@/components/dashboard/NextMatchup';
import { DashboardRow } from '@/components/dashboard/DashboardRow';
import { EditorialWidgets } from '@/components/dashboard/EditorialWidgets';
import { TeamSpotlight } from '@/components/show/TeamSpotlight';
import { HoopsVideoShow } from '@/components/videoShow/HoopsVideoShow';
import { TeamLeaders } from '@/components/dashboard/TeamLeaders';
import { useWatchLive } from '@/components/live/WatchLiveProvider';
import { CloudRestoreBanner } from '@/components/settings/CloudRestoreBanner';
import { ApprovalRings, TrophyCase } from '@/components/dashboard/MetaWidgets';
import { InjuryReport } from '@/components/dashboard/InjuryReport';
import { GamePlanModal } from '@/components/modals/GamePlanModal';
import { ConfirmModal } from '@/components/modals/ConfirmModal';
import { Modal } from '@/components/modals/Modal';
import { nextAction } from '@/lib/ui/nextAction';
import { useRouter } from 'next/navigation';
import { canAdvanceSeason } from '@/lib/season';
import { getBracket } from '@/lib/playoffs';
import { getDraft } from '@/lib/draft';
import { getGmFired, getGmOpenings } from '@/lib/approval';
import { isGodMode } from '@/lib/godMode/godMode';
import { capRoom } from '@/lib/freeAgency';
import { getTeamPicks } from '@/lib/trade';
import type { BasketballPlayer, BasketballTeam } from '@bs/sport-basketball';
import HeroVideo from './HeroVideo';
import { GuestAuthLinks } from '@/components/shell/GuestAuthLinks';

/**
 * BS Hoops home — port of bs-football's TeamPicker pattern.
 *
 *   - Top: hero (BS HOOPS lockup + tagline)
 *   - Resume card (if there's a saved league)
 *   - Spectator card (dashed border, watch-only)
 *   - Search input
 *   - 30 team grid: each card shows the TeamLogo + city + nickname
 *
 * Clicking a team starts a new league and stamps that team as userTeamId
 * before navigating to /league.
 *
 * Rendered by the server page app/page.tsx, which passes the crawlable
 * <HomeIntro/> as `intro`. It's shown ONLY in the pre-league splash — the
 * server always renders the splash (the saved league loads client-side), so the
 * intro is in the SSR HTML, but it never clutters the in-league dashboard.
 */

/** A real NBA team on the start screen (built server-side from the bundled 2026-27 roster file). */
export interface RealPickerTeam {
  abbreviation: string;
  city: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl?: string;
  record: string | null;
}

export default function HomeApp({ intro, realTeams = [], realFile }: { intro?: ReactNode; realTeams?: RealPickerTeam[]; realFile?: string }) {
  const { league, loading, error, newLeague, continueLatest, loadLeague, pickUserTeam, clearActive, enterOffseason, importLeagueFromUrl } = useLeagueStore();
  // Start-screen league choice, like BS Football's: the real 2026-27 NBA season
  // by default, or a fictional league of parody teams.
  const [leagueChoice, setLeagueChoice] = useState<'real' | 'fictional'>(realTeams.length && realFile ? 'real' : 'fictional');
  const playingReal = leagueChoice === 'real' && realTeams.length > 0 && !!realFile;
  const router = useRouter();
  // The live viewer lives in the shell (WatchLiveProvider) so the top bar can
  // offer Watch Live on every page.
  const { watchLive } = useWatchLive();
  const [gamePlanOpen, setGamePlanOpen] = useState(false);

  // God Mode "Force Win / Force Loss". Each click forces one game, re-renders
  // the whole dashboard and saves the league; spam-clicking stacked those up
  // (69 rage clicks/week). Paint a busy state first, ignore clicks while one is
  // in flight, and hold the lock briefly so clicks queued during the work land
  // on a disabled button instead of forcing extra games.
  const forcingRef = useRef(false);
  const [forcing, setForcing] = useState<'win' | 'loss' | null>(null);
  async function handleForceGame(win: boolean) {
    if (forcingRef.current) return;
    forcingRef.current = true;
    setForcing(win ? 'win' : 'loss');
    const started = Date.now();
    try {
      // Let the busy state paint before the synchronous work starts.
      await new Promise<void>(resolve => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        requestAnimationFrame(() => setTimeout(finish, 0));
        setTimeout(finish, 150);
      });
      await useLeagueStore.getState().forceUserGame(win);
    } finally {
      const left = 500 - (Date.now() - started);
      if (left > 0) await new Promise(r => setTimeout(r, left));
      forcingRef.current = false;
      setForcing(null);
    }
  }
  const [saves, setSaves] = useState<LeagueSaveMeta[]>([]);
  const saveIds = useMemo(() => saves.map(s => s.id), [saves]);
  const [showLoadList, setShowLoadList] = useState(false);
  const [search, setSearch] = useState('');
  const [pickingAbbr, setPickingAbbr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const all = await listLeagues();
      if (!cancelled) setSaves(all);
    })();
    return () => { cancelled = true; };
  }, [league]);

  async function handlePick(abbreviation: string, spectator = false) {
    setPickingAbbr(abbreviation);
    try {
      if (playingReal && realFile) {
        // Real season: import the bundled roster file (mid-season, real records),
        // then take the team. Same path as "Start a league with this roster" on /rosters.
        const ok = await importLeagueFromUrl(realFile);
        if (!ok) return;
        const imported = useLeagueStore.getState().league;
        const picked = spectator ? null : imported?.teams.find(t => t.abbreviation === abbreviation);
        if (picked) await pickUserTeam(picked.id);
        const sd = useLeagueStore.getState().league?.sportData as { draft?: unknown; postDraftImport?: boolean } | undefined;
        if (picked && sd?.draft) router.push('/draft');
        else if (picked && sd?.postDraftImport) router.push('/re-sign');
        return;
      }
      await newLeague();
      if (!spectator) {
        // After newLeague, the store's league has the freshly generated
        // teams with new IDs; find the one matching the chosen abbreviation.
        const state = useLeagueStore.getState();
        const picked = state.league?.teams.find(t => t.abbreviation === abbreviation);
        if (picked) {
          await pickUserTeam(picked.id);
        }
      }
    } finally {
      setPickingAbbr(null);
    }
  }

  // Take over a club WITHIN the current league after being fired. Must NOT call
  // newLeague() — that regenerates a fictional league and wipes the imported
  // rosters (BUG-23 data loss). pickUserTeam clears the fired flag, sets the new
  // userTeamId on the existing league, and drops the GM into the live offseason
  // (pending draft, own picks, AI free agency not yet run).
  async function handleTakeover(teamId: BasketballTeam['id'], abbreviation: string) {
    setPickingAbbr(abbreviation);
    try {
      await pickUserTeam(teamId);
    } finally {
      setPickingAbbr(null);
    }
  }

  // In-app modals instead of window.confirm / window.prompt (native dialogs
  // block the page and look nothing like the rest of the game).
  const [deleteTarget, setDeleteTarget] = useState<LeagueSaveMeta | null>(null);
  const [renameTarget, setRenameTarget] = useState<LeagueSaveMeta | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  async function confirmDelete() {
    if (!deleteTarget) return;
    await deleteLeague(deleteTarget.id);
    setDeleteTarget(null);
    setSaves(await listLeagues());
  }

  async function confirmRename() {
    const name = renameDraft.trim();
    if (!renameTarget || !name) return;
    await renameLeague(renameTarget.id, name);
    setRenameTarget(null);
    setSaves(await listLeagues());
  }

  // ---------------- League loaded ----------------
  if (league) {
    const userTeam = league.userTeamId ? league.teams.find(t => t.id === league.userTeamId) : null;
    const bracket = getBracket(league);
    const draft = getDraft(league);
    const fired = getGmFired(league);
    const seasonOver = canAdvanceSeason(league);
    const champion = seasonOver && bracket?.championTeamId
      ? (league.teams.find(t => t.id === bracket.championTeamId) as BasketballTeam | undefined)
      : undefined;
    return (
      <div className="max-w-6xl mx-auto p-3 sm:p-5 md:p-8">
        {userTeam ? (
          <>
            <TeamHero league={league} team={userTeam as BasketballTeam} />
            <TradeOffersBanner league={league} />
            <TradeArrivalNote league={league} />
          </>
        ) : (
          // R2-4: lead with the current season so the headline reads as the
          // active state, not the league founding year. League name was
          // surfacing as "BS Hoops 2026" (the year the save was created)
          // adjacent to "Season 2029 · Draft" — those two years contradicted
          // each other on first glance. Now the current season is the lockup
          // and the league name is the smaller meta label underneath.
          <div className="flex flex-wrap items-baseline gap-4 mb-6">
            <h1
              className="text-2xl font-black font-display uppercase tracking-tight"
              style={{ fontFamily: 'var(--font-display)', color: 'var(--accent)' }}
            >
              {league.currentSeason} {nextAction(league).phaseLabel}
            </h1>
            <span className="text-[var(--text-sec)] text-sm">
              {league.displayName}
            </span>
          </div>
        )}

        {fired && !league.userTeamId && (() => {
          const openingIds = getGmOpenings(league);
          const stored = openingIds
            .map(id => league.teams.find(t => t.id === id) as BasketballTeam | undefined)
            .filter((t): t is BasketballTeam => !!t);
          // Fallback for saves made before openings were tracked: the worst few
          // other clubs by record. Never offer the team that just fired you.
          const base = stored.length
            ? stored
            : [...(league.teams as BasketballTeam[])]
                .sort((a, b) => (a.record.wins - a.record.losses) - (b.record.wins - b.record.losses))
                .slice(0, 6);
          const openings = base.filter(t => t.id !== fired.teamId).slice(0, 5);
          return (
            <div className="mb-8 rounded-xl border-2 p-5" style={{ borderColor: '#dc2626', background: 'color-mix(in srgb, #dc2626 8%, transparent)' }}>
              <div className="flex items-center gap-4 mb-4">
                <div className="text-3xl">📉</div>
                <div className="min-w-0">
                  <div className="font-bold">You were fired by the {fired.teamName}</div>
                  <div className="text-sm text-[var(--text-sec)]">
                    Ownership ran out of patience after the {fired.season} season. {openings.length} club{openings.length === 1 ? '' : 's'} with a front-office vacancy want to talk — pick your next job.
                  </div>
                </div>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {openings.map(t => {
                  // Per-team situation summary so you can tell a rebuild from a
                  // retool at a glance (FEAT-20).
                  const players = t.playerIds
                    .map(id => league.players[id] as BasketballPlayer | undefined)
                    .filter((p): p is BasketballPlayer => !!p);
                  const top = [...players].sort((a, b) => b.ratings.overall - a.ratings.overall).slice(0, 2);
                  const avgAge = players.length ? players.reduce((s, p) => s + p.age, 0) / players.length : 0;
                  const young = players.filter(p => p.age <= 23).length;
                  const cap = capRoom(league, t.id);
                  const r1 = getTeamPicks(league, t.id).filter(p => p.round === 1);
                  const extra1 = r1.filter(p => p.originalTeamId !== t.id).length;
                  return (
                    <button
                      key={t.id}
                      onClick={() => void handleTakeover(t.id, t.abbreviation)}
                      disabled={pickingAbbr != null}
                      className="rounded-lg border bg-[var(--surface)] p-3 text-left hover:border-[var(--accent)] transition-colors disabled:opacity-50"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <div className="flex items-center gap-2 mb-2">
                        <TeamLogo abbreviation={t.abbreviation} primaryColor={t.primaryColor} secondaryColor={t.secondaryColor} size="sm" />
                        <span className="min-w-0">
                          <span className="font-bold text-sm block truncate">{t.city} {t.name}</span>
                          <span className="text-[11px] text-[var(--text-sec)]">{t.record.wins}-{t.record.losses}</span>
                        </span>
                      </div>
                      <div className="space-y-0.5 text-[11px] text-[var(--text-sec)]">
                        <div className="truncate">
                          <span className="opacity-60">Core: </span>
                          {top.length ? top.map(p => `${p.lastName} ${p.ratings.overall}`).join(' · ') : '—'}
                        </div>
                        <div>
                          <span className="opacity-60">Cap: </span>
                          {cap >= 0 ? `$${(cap / 1e6).toFixed(1)}M space` : `$${(-cap / 1e6).toFixed(1)}M over`}
                          <span className="opacity-60"> · Age </span>{avgAge.toFixed(1)}y
                        </div>
                        <div>
                          <span className="opacity-60">Picks: </span>
                          {r1.length} 1st{r1.length === 1 ? '' : 's'}{extra1 > 0 ? ` (${extra1} extra)` : ''}
                          <span className="opacity-60"> · Young </span>{young}
                        </div>
                      </div>
                      <div className="mt-2 text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>Take the job →</div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* R2-3: when the user has been fired and has not yet taken a new job,
            suppress the draft / season-over CTAs and the bottom action row.
            Otherwise the home dashboard had three competing "primary" paths
            (the openings list, the draft banner, "Enter League") all asking
            for the same click. Sequence it: take a job first, *then* surface
            the draft / season-over CTAs once they have a team. */}
        {/* The draft object lives for the whole offseason, so only point at
            /draft while the draft itself is live; re-sign / FA steps are
            driven by the top bar (football has no dashboard CTA for them). */}
        {fired && !league.userTeamId ? null : draft && !draft.complete ? (
          <div
            className="mb-8 rounded-xl border-2 p-5 flex flex-wrap items-center gap-4"
            style={{ borderColor: 'var(--accent)', background: 'color-mix(in srgb, var(--accent) 8%, transparent)' }}
          >
            <div className="text-3xl">🎟️</div>
            <div className="min-w-0 flex-1">
              <div className="font-bold">{draft.season} Draft is on the clock</div>
              <div className="text-sm text-[var(--text-sec)]">
                {`Pick ${draft.currentPick + 1} of ${draft.picks.length}. Make your selections, then start the season.`}
              </div>
            </div>
            <Link href="/draft">
              <Button variant="primary" size="lg">
                Continue Draft →
              </Button>
            </Link>
          </div>
        ) : !draft && seasonOver && (
          <div
            className="mb-8 rounded-xl border-2 p-5 flex flex-wrap items-center gap-4"
            style={{ borderColor: 'var(--accent)', background: 'color-mix(in srgb, var(--accent) 8%, transparent)' }}
          >
            <div className="text-3xl">🏁</div>
            <div className="min-w-0 flex-1">
              <div className="font-bold">Season {league.currentSeason} is complete</div>
              <div className="text-sm text-[var(--text-sec)]">
                {champion
                  ? `${champion.city} ${champion.name} are your champions. `
                  : ''}
                Age your league and head into the {league.currentSeason + 1} Draft.
              </div>
            </div>
            <Button
              variant="primary"
              size="lg"
              disabled={loading}
              onClick={() => {
                void (async () => {
                  const ok = await enterOffseason();
                  if (ok) router.push('/draft');
                })();
              }}
            >
              {loading ? 'Working…' : 'Enter Offseason →'}
            </Button>
          </div>
        )}

        {/* Dashboard order mirrors football's: approval + owner objectives
            right under the hero, the achievements strip, next game beside
            the availability report, then the standings / cap / stats row,
            leaders + news, and the show last. Phones lead with the next game,
            the thing you came here to act on. */}
        {userTeam && (
          <>
            <div className="flex flex-col md:contents">
              <div className="flex flex-col md:flex-row gap-4 mb-4 md:items-stretch">
                <ApprovalRings team={userTeam as BasketballTeam} className="md:w-60 shrink-0" />
                <OwnerObjectivesCard league={league} team={userTeam as BasketballTeam} className="flex-1 min-w-0" />
              </div>
              <TrophyCase league={league} team={userTeam as BasketballTeam} />
              <div className="order-first md:order-none grid gap-4 mb-4 md:mb-6 md:grid-flow-col md:auto-cols-fr">
                <NextMatchupCard league={league} team={userTeam as BasketballTeam} onWatchLive={() => void watchLive()} onGamePlan={() => setGamePlanOpen(true)} loading={loading} className="" />
                <InjuryReport league={league} team={userTeam as BasketballTeam} className="" />
              </div>
            </div>
            {isGodMode(league) && (
              <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--accent)', background: 'color-mix(in srgb, var(--accent) 6%, transparent)' }}>
                <span className="font-bold" style={{ color: 'var(--accent)' }}>🛠️ God Mode</span>
                <span className="text-[var(--text-sec)]">Force your next game:</span>
                <button onClick={() => void handleForceGame(true)} disabled={!!forcing} aria-busy={forcing === 'win' || undefined} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold disabled:opacity-60 disabled:cursor-progress" style={{ background: 'var(--accent)', color: '#fff' }}>
                  {forcing === 'win' && <span aria-hidden="true" className="inline-block w-3 h-3 rounded-full border-2 border-current border-t-transparent animate-spin" />}
                  Force Win
                </button>
                <button onClick={() => void handleForceGame(false)} disabled={!!forcing} aria-busy={forcing === 'loss' || undefined} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold border disabled:opacity-60 disabled:cursor-progress" style={{ borderColor: 'var(--border)' }}>
                  {forcing === 'loss' && <span aria-hidden="true" className="inline-block w-3 h-3 rounded-full border-2 border-current border-t-transparent animate-spin" />}
                  Force Loss
                </button>
              </div>
            )}
            <DashboardRow league={league} team={userTeam as BasketballTeam} />
            <TeamLeaders league={league} team={userTeam as BasketballTeam} />
          </>
        )}

        <div className="grid lg:grid-cols-3 gap-4 mb-6">
          {/* Main column */}
          <div className="lg:col-span-2">
            {userTeam && <EditorialWidgets league={league} team={userTeam as BasketballTeam} />}

            {/* No bottom button row when you run a team — like football's
                dashboard, the sidebar already covers navigation and the
                old "Enter League →" pointed back at the league you're in.
                Between jobs (fired, or spectating) keep the escape hatches. */}
            {!userTeam && (
              <div className="flex flex-wrap gap-3">
                <Link href="/standings">
                  <Button variant="secondary" size="lg">{fired ? 'Browse Standings' : 'Standings'}</Button>
                </Link>
                {!fired && (
                  <Link href="/league">
                    <Button variant="secondary" size="lg">All Teams</Button>
                  </Link>
                )}
                <Button variant="ghost" size="lg" onClick={clearActive}>
                  ← Back to menu
                </Button>
              </div>
            )}

          </div>

          {/* News sidebar */}
          <aside className="lg:col-span-1">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-bold">League News</h2>
              <Link href="/news" className="text-xs font-semibold hover:underline" style={{ color: 'var(--accent)' }}>
                View all →
              </Link>
            </div>
            <NewsFeed league={league} max={6} />
          </aside>
        </div>

        {/* Team Spotlight closes the dashboard, as on football. */}
        {userTeam && (
          <>
            <div className="mb-4"><HoopsVideoShow league={league} /></div>
            <div className="mb-6"><TeamSpotlight league={league} compact /></div>
          </>
        )}

        {userTeam && (
          <GamePlanModal teamId={userTeam.id} open={gamePlanOpen} onClose={() => setGamePlanOpen(false)} />
        )}
      </div>
    );
  }

  // ---------------- Splash ----------------
  const pickerTeams: Array<{ abbreviation: string; city: string; name: string; primaryColor: string; secondaryColor: string; logoUrl?: string; record?: string | null }> =
    playingReal ? realTeams : HOOPS_LEAGUE_TEAMS;
  const filtered = pickerTeams
    .filter(t =>
      !search ||
      t.city.toLowerCase().includes(search.toLowerCase()) ||
      t.name.toLowerCase().includes(search.toLowerCase()) ||
      t.abbreviation.toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) => a.city.localeCompare(b.city));

  return (
    <div className="min-h-screen flex flex-col items-center">
      {/* Hero banner — full-bleed court backdrop with the wordmark over it. */}
      <div className="w-full relative overflow-hidden" style={{ background: 'radial-gradient(120% 90% at 50% 110%, #2a1808 0%, #120c16 55%, #0a0a0f 100%)' }}>
        {/* Court key lines */}
        <svg className="absolute inset-0 w-full h-full" preserveAspectRatio="xMidYMax slice" viewBox="0 0 400 200" fill="none" aria-hidden>
          <g stroke="#ffffff" strokeOpacity="0.07" strokeWidth="1.4">
            <circle cx="200" cy="210" r="58" />
            <circle cx="200" cy="210" r="30" />
            <rect x="170" y="150" width="60" height="80" />
            <path d="M118 230 A 100 100 0 0 1 282 230" />
          </g>
          <circle cx="200" cy="62" r="120" fill="#E66B00" fillOpacity="0.10" />
        </svg>
        {/* Guests: sign up or sign in before picking a team. */}
        <div className="absolute z-20 top-3 right-3 sm:top-4 sm:right-6"><GuestAuthLinks placement="hero" /></div>
        <div className="relative z-10 flex flex-col items-center text-center px-4 pt-16 pb-12 sm:pt-20 sm:pb-16">
          <span className="text-[10px] sm:text-xs uppercase tracking-[0.3em] text-white/40 mb-2">Franchise Basketball · Parody GM Sim</span>
          {/* h2, not h1: the splash's single h1 is the server-rendered one in
              HomeIntro, which crawlers see (this hero is client-only). */}
          <h2 className="text-6xl sm:text-8xl font-black tracking-tighter leading-none" style={{ fontFamily: 'var(--font-display)' }}>
            <span style={{ color: 'var(--accent)' }}>BS</span> <span className="text-white">HOOPS</span>
          </h2>
          <p className="text-white/70 text-base sm:text-xl mt-4 max-w-xl">
            30 cities. 60 prospects. One banner. Build your dynasty and run the franchise.
          </p>
          {/* Football's hero CTA: a real button down to the team picker, plus
              "Continue" when a save exists. */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => document.getElementById('team-picker')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="px-7 py-3.5 rounded-xl font-bold text-white shadow-lg transition-all hover:brightness-110 active:scale-[0.98]"
              style={{ background: 'var(--accent)', boxShadow: '0 10px 25px -5px rgba(230,107,0,0.45)' }}
            >
              Pick your team — play free →
            </button>
            {saves.length > 0 && (
              <button
                onClick={() => void continueLatest()}
                disabled={loading}
                className="px-5 py-3.5 rounded-xl font-semibold text-white border border-white/25 bg-white/5 hover:bg-white/10 transition-colors disabled:opacity-50"
              >
                Continue your league →
              </button>
            )}
          </div>
          <p className="text-white/45 text-xs mt-4">Play free as a guest — no download. Create a free account to save across devices.</p>
          <div className="mt-8 w-full max-w-3xl rounded-xl overflow-hidden ring-1 ring-white/15 shadow-2xl shadow-black/40">
            <HeroVideo />
          </div>
        </div>
      </div>

      <div className="w-full flex flex-col items-center px-4 sm:px-8 py-10 max-w-5xl">
      {error && (
        <div className="mb-6 px-4 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 text-sm">
          {error}
        </div>
      )}

      <CloudRestoreBanner localIds={saveIds} />

      {/* Resume saved game */}
      {saves.length > 0 && (
        <div className="mb-6 max-w-md w-full">
          <button
            onClick={() => void continueLatest()}
            disabled={loading}
            className="w-full flex items-center justify-between p-4 rounded-xl border-2 border-[var(--accent)] bg-[var(--accent)]/5
                       hover:bg-[var(--accent)]/10 hover:shadow-lg hover:shadow-[var(--accent-glow)] transition-all group"
          >
            <div className="flex items-center gap-3 text-left">
              <div
                className="w-10 h-10 rounded-full text-white flex items-center justify-center text-sm font-black shrink-0"
                style={{ background: 'var(--accent)', fontFamily: 'var(--font-display)' }}
              >
                {(saves[0].displayName ?? 'BS').slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="text-sm font-bold" style={{ color: 'var(--accent)' }}>
                  Continue League
                </div>
                <div className="text-xs text-[var(--text-sec)]">
                  Season {saves[0].currentSeason} · {humanPhase(saves[0].currentPhase)} · {saves[0].teamCount} teams
                </div>
              </div>
            </div>
            <div className="text-[var(--accent)] text-xl group-hover:translate-x-1 transition-transform">→</div>
          </button>
          <div className="text-center mt-2">
            <button
              onClick={() => setShowLoadList(s => !s)}
              className="text-xs text-[var(--text-sec)] hover:text-[var(--accent)] underline-offset-4 hover:underline"
            >
              {showLoadList ? 'Hide' : 'Or browse'} {saves.length} saved {saves.length === 1 ? 'league' : 'leagues'}
            </button>
          </div>
        </div>
      )}

      {/* Browseable saved leagues */}
      {showLoadList && saves.length > 0 && (
        <div className="mb-6 max-w-2xl w-full">
          <CardHeader>
            <CardTitle>Saved leagues</CardTitle>
          </CardHeader>
          <div className="space-y-2">
            {saves.map(s => (
              <Card key={s.id} className="flex items-center gap-3 !p-4">
                <div className="flex-1 min-w-0">
                  <div className="font-bold truncate">{s.displayName}</div>
                  <div className="text-xs text-[var(--text-sec)] truncate">
                    Season {s.currentSeason} · {humanPhase(s.currentPhase)} · {s.teamCount} teams · {s.playerCount} players
                  </div>
                  <div className="text-xs text-[var(--text-sec)] opacity-70 mt-0.5">
                    Saved {new Date(s.updatedAt).toLocaleString()}
                  </div>
                </div>
                <Button size="sm" onClick={() => void loadLeague(s.id)}>Load</Button>
                <Button size="sm" variant="ghost" onClick={() => { setRenameTarget(s); setRenameDraft(s.displayName); }} title="Rename save">✎</Button>
                <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(s)} title="Delete save">✕</Button>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Search */}
      {/* League choice (BS Football's pattern): real season by default, or fictional. */}
      {realTeams.length > 0 && realFile && (
        <div className="w-full max-w-4xl mb-4 grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Which league to play">
          {([
            { key: 'real', title: 'Real 2026-27 NBA season', sub: 'Real rosters and records. Pick up the season where it is right now.' },
            { key: 'fictional', title: 'Fictional league', sub: 'Parody teams and made-up players. A fresh season from opening night.' },
          ] as const).map(opt => (
            <button
              key={opt.key}
              role="radio"
              aria-checked={leagueChoice === opt.key}
              onClick={() => setLeagueChoice(opt.key)}
              disabled={!!pickingAbbr || loading}
              className={`p-4 rounded-xl border-2 text-left transition-all disabled:opacity-60 ${
                leagueChoice === opt.key
                  ? 'border-[var(--accent)] bg-[var(--accent)]/5 shadow-md shadow-[var(--accent-glow)]'
                  : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]'
              }`}
            >
              <div className={`text-base font-bold ${leagueChoice === opt.key ? 'text-[var(--accent)]' : ''}`}>{opt.title}</div>
              <div className="text-xs text-[var(--text-sec)] mt-0.5">{opt.sub}</div>
            </button>
          ))}
        </div>
      )}

      <input
        id="team-picker"
        type="text"
        placeholder="Search teams…"
        value={search}
        onChange={e => setSearch(e.target.value)}
        className="w-full max-w-md mb-4 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm focus:outline-none focus:border-[var(--accent)] scroll-mt-24"
      />

      {/* Spectator card */}
      <button
        onClick={() => void handlePick('', true)}
        disabled={!!pickingAbbr || loading}
        className="w-full max-w-4xl mb-3 group flex items-center gap-3 p-3 rounded-xl border-2 border-dashed border-[var(--border)] bg-[var(--surface)]
                   hover:border-[var(--accent)] hover:shadow-lg hover:shadow-[var(--accent-glow)] transition-all text-left disabled:opacity-50"
      >
        <div className="w-12 h-12 rounded-lg bg-[var(--surface-2)] flex items-center justify-center text-2xl shrink-0">
          👁
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold">Spectator (no team)</div>
          <div className="text-xs text-[var(--text-sec)]">Watch all 30 AI-controlled teams play out the season. No managing.</div>
        </div>
        <div className="text-[var(--accent)] text-xl group-hover:translate-x-1 transition-transform shrink-0">→</div>
      </button>

      {/* Import a league file (opening-night NBA, BBGM/ZenGM) */}
      <Link
        href="/rosters"
        className="w-full max-w-4xl mb-3 group flex items-center gap-3 p-3 rounded-xl border-2 border-dashed border-[var(--border)] bg-[var(--surface)]
                   hover:border-[var(--accent)] hover:shadow-lg hover:shadow-[var(--accent-glow)] transition-all text-left"
      >
        <div className="w-12 h-12 rounded-lg bg-[var(--surface-2)] flex items-center justify-center text-2xl shrink-0">
          📥
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold">Import a league file</div>
          <div className="text-xs text-[var(--text-sec)]">Opening-night NBA rosters, or your own BBGM/ZenGM league file.</div>
        </div>
        <div className="text-[var(--accent)] text-xl group-hover:translate-x-1 transition-transform shrink-0">→</div>
      </Link>

      {/* Team grid (skeletons while a saved league is loading) */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-w-4xl w-full">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]"
            >
              <div className="w-12 h-12 rounded-xl bg-[var(--surface-2)] animate-pulse shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-3 w-3/4 rounded bg-[var(--surface-2)] animate-pulse" />
                <div className="h-2.5 w-1/2 rounded bg-[var(--surface-2)] animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-w-4xl w-full">
        {filtered.map(team => {
          const isPicking = pickingAbbr === team.abbreviation;
          return (
            <button
              key={team.abbreviation}
              onClick={() => void handlePick(team.abbreviation)}
              disabled={!!pickingAbbr || loading}
              className="group flex items-center gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]
                         hover:border-[var(--accent)] hover:shadow-lg hover:shadow-[var(--accent-glow)] transition-all text-left
                         disabled:opacity-50 disabled:cursor-wait"
            >
              <TeamLogo
                abbreviation={team.abbreviation}
                primaryColor={team.primaryColor}
                secondaryColor={team.secondaryColor}
                logoUrl={team.logoUrl}
                size="lg"
              />
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">{team.city}</div>
                <div className="text-xs text-[var(--text-sec)] truncate">
                  {isPicking ? 'Starting…' : `${team.name}${team.record ? ` · ${team.record}` : ''}`}
                </div>
              </div>
            </button>
          );
        })}
      </div>
      )}
      </div>
      {intro}

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete saved league?"
        body={<>Delete <strong>{deleteTarget?.displayName}</strong>? This can&apos;t be undone.</>}
        confirmLabel="Delete league"
        tone="danger"
        onConfirm={() => void confirmDelete()}
      />
      <Modal open={!!renameTarget} onClose={() => setRenameTarget(null)} title="Rename league" maxWidthClass="max-w-sm">
        <form
          onSubmit={e => { e.preventDefault(); void confirmRename(); }}
          className="space-y-4"
        >
          <input
            autoFocus
            value={renameDraft}
            onChange={e => setRenameDraft(e.target.value)}
            maxLength={60}
            className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm focus:outline-none focus:border-[var(--accent)]"
            aria-label="League name"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button type="submit" disabled={!renameDraft.trim()}>Save</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

/** Saves store the engine's raw phase key ("regular_season") — show it as words. */
function humanPhase(raw: string | undefined): string {
  if (!raw) return 'In progress';
  return raw.replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase());
}

// ===========================================================================
// Bits
// ===========================================================================

