'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { useLeagueOrHydrate } from '@/lib/store/useLeagueOrHydrate';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { Skeleton, SkeletonList } from '@/components/ui/Skeleton';
import { LiveViewer } from '@/components/live/LiveViewer';
import { dropConfetti } from '@/lib/ui/confetti';
import { getContrastText } from '@/lib/ui/ratingColor';
import { getBracket, isRegularSeasonComplete, teamPath } from '@/lib/playoffs';
import type { PathState, PlayoffBracket, PlayoffSeries } from '@/lib/playoffs';
import {
  BracketHeading,
  PathCard,
  PlayInStrip,
  StackedBracket,
  WideBracket,
  type BracketView,
} from '@/components/playoffs/Bracket';
import type { BasketballTeam } from '@bs/sport-basketball';

/**
 * /playoffs — the postseason bracket (Phase 2D-1).
 *
 * States:
 *   - Regular season still running → prompt to finish it on /standings.
 *   - Regular season done, no bracket → "Start Playoffs" CTA.
 *   - Bracket live → the user's team with its road to the Finals, then the
 *     bracket as a tree with connector lines (components/playoffs/Bracket):
 *     East ← Finals → West at xl+, and below that the two conference trees
 *     stacked around the Finals, three columns wide, so a phone shows who
 *     plays whom without side-scrolling. The play-in sits above the tree
 *     while it is being played and below it once it is settled. Sim buttons
 *     spin individually (only the clicked one shows busy).
 *   - Champion crowned → banner in the champion's colors + confetti.
 */

type SimKey = 'watch' | 'day' | 'round' | 'all';

const ROUND_SHORT: Record<number, string> = {
  0: 'Play-In', 1: 'First Round', 2: 'Conf. Semis', 3: 'Conf. Finals', 4: 'Finals',
};

type UserStatus =
  | { kind: 'champion' }
  | { kind: 'runnerUp' }
  | { kind: 'eliminated'; round: number }
  | { kind: 'active' }
  | { kind: 'missed' };

/** Where the user's team stands. A play-in loss that drops the team into the
 *  8-seed game (loserNext) is not an elimination. */
function userPlayoffStatus(bracket: PlayoffBracket, uid: string): UserStatus {
  if (bracket.championTeamId === uid) return { kind: 'champion' };
  if (bracket.runnerUpTeamId === uid) return { kind: 'runnerUp' };
  const all = [...(bracket.playIn ?? []), ...bracket.rounds.flat()];
  const mine = all.filter(s => s.teamA === uid || s.teamB === uid);
  if (mine.length === 0) return { kind: 'missed' };
  const knockout = mine.find(s => s.winnerTeamId && s.winnerTeamId !== uid && !s.loserNext);
  if (knockout) return knockout.round === 4 ? { kind: 'runnerUp' } : { kind: 'eliminated', round: knockout.round };
  return { kind: 'active' };
}

/** `detail` is dropped on phones, where the pill shares a row with the team
 *  name and the road below it already names the round. */
function statusPill(status: UserStatus): { label: string; detail?: string; cls: string } {
  switch (status.kind) {
    case 'champion': return { label: '🏆 Champions', cls: 'bg-amber-500/15 text-amber-600' };
    case 'runnerUp': return { label: 'Runner-Up', cls: 'bg-blue-500/15 text-blue-600' };
    case 'eliminated': return { label: 'Eliminated', detail: ROUND_SHORT[status.round] ?? `Round ${status.round}`, cls: 'bg-red-500/15 text-red-600' };
    case 'active': return { label: 'In the Playoffs', cls: 'bg-green-500/15 text-green-600' };
    case 'missed': return { label: 'Missed Playoffs', cls: 'bg-[var(--surface-2)] text-[var(--text-sec)]' };
  }
}

/** Heading over the user's step-by-step road on the status card. */
function pathTitle(status: UserStatus): string {
  if (status.kind === 'champion') return 'Your title run';
  if (status.kind === 'active') return 'Your path to the Finals';
  return 'Your playoff run';
}

/** "Up next" line for the user's live (both teams set, undecided) series. */
function upNextLabel(bracket: PlayoffBracket, uid: string, teamById: Map<string, BasketballTeam>): string | null {
  const all = [...(bracket.playIn ?? []), ...bracket.rounds.flat()];
  const live = all
    .filter(s => (s.teamA === uid || s.teamB === uid) && s.teamA && s.teamB && !s.winnerTeamId)
    .sort((a, b) => b.round - a.round)[0];
  if (!live) return null;
  const oppId = live.teamA === uid ? live.teamB : live.teamA;
  const opp = oppId ? teamById.get(oppId) : undefined;
  const vs = opp ? `${opp.city} ${opp.name}` : 'TBD';
  const roundName = live.round === 0 ? `Play-In (${live.roundName})` : ROUND_SHORT[live.round] ?? live.roundName;
  if ((live.winsNeeded ?? 4) === 1) return `Up next: ${roundName} vs ${vs}`;
  const my = live.teamA === uid ? live.winsA : live.winsB;
  const their = live.teamA === uid ? live.winsB : live.winsA;
  const game = live.winsA + live.winsB + 1;
  const series = my === their ? `series tied ${my}–${their}` : my > their ? `you lead ${my}–${their}` : `you trail ${my}–${their}`;
  return `Up next: ${roundName} vs ${vs} · Game ${game}, ${series}`;
}

export default function PlayoffsPage() {
  const { league, loading, error } = useLeagueOrHydrate();
  const { startPlayoffs, simPlayoffDay, simPlayoffRound, simAllPlayoffs, watchNextPlayoffGame, loading: storeLoading } = useLeagueStore();
  const [watching, setWatching] = useState<{ userGameId: string; dayGameIds: string[] } | null>(null);
  // Which of this page's buttons is working — only that one spins.
  const [pending, setPending] = useState<SimKey | null>(null);

  const bracket = league ? getBracket(league) : null;
  const teamById = useMemo(() => {
    const m = new Map<string, BasketballTeam>();
    if (league) for (const t of league.teams) m.set(t.id, t as BasketballTeam);
    return m;
  }, [league]);

  // The user's road through the bracket, and the final score of each play-in
  // game (a single game reads better as 112-104 than as 1-0).
  const userId = league?.userTeamId ?? null;
  const steps = useMemo(() => (bracket && userId ? teamPath(bracket, userId) : []), [bracket, userId]);
  const scores = useMemo(() => {
    const out = new Map<string, { a: number; b: number }>();
    if (!league || !bracket) return out;
    const byGame = new Map<string, PlayoffSeries>();
    for (const s of bracket.playIn ?? []) if (s.gameIds[0]) byGame.set(s.gameIds[0], s);
    if (byGame.size === 0) return out;
    for (const g of league.games) {
      const s = byGame.get(g.id);
      if (!s || !g.finalScore) continue;
      const aIsHome = g.homeTeamId === s.teamA;
      out.set(s.id, {
        a: aIsHome ? g.finalScore.home : g.finalScore.away,
        b: aIsHome ? g.finalScore.away : g.finalScore.home,
      });
    }
    return out;
  }, [league, bracket]);

  const router = useRouter();
  // When the clinching game is simmed, drop confetti and go straight to the
  // season awards page — no manual "View all awards" click. Event-driven (fires
  // once, from the sim action), so revisiting /playoffs later still shows the
  // bracket + the champion banner's manual awards link rather than bouncing.
  async function runPlayoffSim(key: SimKey, fn: () => Promise<{ champion: string | null } | null>) {
    setPending(key);
    try {
      const res = await fn();
      if (res?.champion) {
        dropConfetti();
        router.push('/awards');
      }
    } finally {
      setPending(null);
    }
  }

  if (loading) return <Loading />;
  if (!league) return <NotFound message={error ?? 'No league loaded.'} />;

  // --- No bracket yet ---
  if (!bracket) {
    const regularDone = isRegularSeasonComplete(league);
    return (
      <Shell title="Playoffs">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          {regularDone ? (
            <EmptyState
              icon="🏆"
              title="The regular season is in the books"
              message="Seed the field and tip off the postseason. The top 6 in each conference are locked in; seeds 7–10 fight through the play-in for the last two spots. Higher seeds get home court."
              action={{ label: 'Start Playoffs →', onClick: () => void startPlayoffs() }}
            />
          ) : (
            <EmptyState
              icon="🏀"
              title="16 teams. One survives."
              message="Finish the 82-game grind first — the bracket sets once every regular-season game is in the books."
            />
          )}
        </div>
        {!regularDone && (
          <div className="mt-4 text-center">
            <Link href="/standings" className="text-sm font-semibold hover:underline" style={{ color: 'var(--accent)' }}>
              Go to Standings →
            </Link>
          </div>
        )}
      </Shell>
    );
  }

  // --- Bracket live ---
  const finals = bracket.rounds[3];

  const champion = bracket.championTeamId ? teamById.get(bracket.championTeamId) : null;

  // The user can watch live while their team is still alive in the bracket.
  const uid = league.userTeamId;
  const userTeam = uid ? teamById.get(uid) : undefined;
  const status = uid ? userPlayoffStatus(bracket, uid) : null;
  const canWatch = !bracket.complete && status?.kind === 'active';
  const upNext = uid && !bracket.complete ? upNextLabel(bracket, uid, teamById) : null;
  const busyAny = storeLoading || pending !== null;

  async function handleWatchPlayoff() {
    setPending('watch');
    try {
      const res = await watchNextPlayoffGame();
      if (res) setWatching({ userGameId: res.userGameId, dayGameIds: res.dayGameIds });
    } finally {
      setPending(null);
    }
  }

  const subtitle = bracket.complete
    ? (champion ? `The ${champion.city} ${champion.name} are the ${bracket.season} champions` : `${bracket.season} champion crowned`)
    : upNext ?? `Day ${bracket.dayIndex} · best-of-7 every round`;

  // Compact on phones so the four fit one row and the bracket starts sooner.
  const simBtn = 'max-sm:px-2.5 max-sm:py-1.5 max-sm:text-xs max-sm:gap-1.5';
  const simButtons = !bracket.complete && (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
      {canWatch && (
        <Button variant="primary" className={simBtn} busy={pending === 'watch'} disabled={busyAny} onClick={() => void handleWatchPlayoff()}>
          ▶ Watch Live
        </Button>
      )}
      <Button variant={canWatch ? 'secondary' : 'primary'} className={simBtn} busy={pending === 'day'} disabled={busyAny} onClick={() => void runPlayoffSim('day', simPlayoffDay)}>
        Sim Day
      </Button>
      <Button variant="secondary" className={simBtn} busy={pending === 'round'} disabled={busyAny} onClick={() => void runPlayoffSim('round', simPlayoffRound)}>
        Sim Round
      </Button>
      <Button variant="secondary" className={simBtn} busy={pending === 'all'} disabled={busyAny} onClick={() => void runPlayoffSim('all', simAllPlayoffs)}>
        {/* One child, so the button's flex gap does not split the label. */}
        <span>Sim All<span className="max-sm:hidden"> Playoffs</span></span>
      </Button>
    </div>
  );

  const finalsSeries = finals[0];
  const userIsChampion = !!uid && bracket.championTeamId === uid;

  const view: BracketView = {
    bracket,
    teamById,
    userTeamId: uid ?? null,
    path: new Map<string, PathState>(steps.map(st => [st.series.id, st.state])),
    scores,
  };
  // Phones read top to bottom, so the user's own conference goes first.
  const userConference = uid ? bracket.seedInfo[uid]?.conference : undefined;
  const playIn = bracket.playIn ?? [];
  const playInLive = playIn.some(s => !s.winnerTeamId);
  const playInBlock = playIn.length > 0 && (
    <section className={playInLive ? 'mb-7' : 'mt-8'}>
      <BracketHeading>{playInLive ? 'Play-In Tournament' : 'Play-In Results'}</BracketHeading>
      {/* Side by side at xl, East on the left like the bracket; stacked below
          that, with the user's conference first. */}
      <div className="grid gap-5 xl:grid-cols-2 xl:gap-8 max-w-xl xl:max-w-none mx-auto">
        {(['Eastern', 'Western'] as const).map(conf => (
          <div key={conf} className={conf === 'Western' && userConference === 'Western' ? 'max-xl:order-first' : undefined}>
            <PlayInStrip view={view} conference={conf} />
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <Shell title={`${bracket.season} Playoffs`} subtitle={subtitle} right={simButtons || undefined}>
      {champion && (
        <ChampionBanner
          champion={champion}
          season={bracket.season}
          finals={finalsSeries}
          teamById={teamById}
          userIsChampion={userIsChampion}
        />
      )}

      {userTeam && status && (
        <PathCard view={view} team={userTeam} pill={statusPill(status)} title={pathTitle(status)} steps={steps} />
      )}

      {/* The play-in leads while it is the live action… */}
      {playInLive && playInBlock}

      {/* xl+: the symmetric tree, East running right and West running left
          into the Finals. */}
      <div className="hidden xl:block">
        <WideBracket view={view} />
      </div>

      {/* Below xl: the two conference trees stacked around the Finals. */}
      <div className="xl:hidden">
        <StackedBracket view={view} top={userConference ?? 'Eastern'} />
      </div>

      {/* …and drops under the bracket once it is settled. */}
      {!playInLive && playInBlock}

      {watching && (
        <LiveViewer userGameId={watching.userGameId} dayGameIds={watching.dayGameIds} onClose={() => setWatching(null)} pregame />
      )}
    </Shell>
  );
}

// ===========================================================================
// Status + champion
// ===========================================================================

/** Perceived brightness (0–255) — swaps a near-white primary for the secondary. */
function brightness(hex: string): number {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return 0;
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000;
}

function ChampionBanner({
  champion, season, finals, teamById, userIsChampion,
}: {
  champion: BasketballTeam;
  season: number;
  finals: PlayoffSeries | undefined;
  teamById: Map<string, BasketballTeam>;
  userIsChampion: boolean;
}) {
  const bg = brightness(champion.primaryColor) > 200 && champion.secondaryColor ? champion.secondaryColor : champion.primaryColor;
  const fg = getContrastText(bg);
  // Finals result, champion's wins first.
  let result: string | null = null;
  if (finals?.winnerTeamId && finals.teamA && finals.teamB) {
    const champIsA = finals.teamA === champion.id;
    const runnerId = champIsA ? finals.teamB : finals.teamA;
    const runner = teamById.get(runnerId);
    const cw = champIsA ? finals.winsA : finals.winsB;
    const rw = champIsA ? finals.winsB : finals.winsA;
    result = `Def. ${runner ? `${runner.city} ${runner.name}` : 'TBD'} ${cw}–${rw} in the Finals`;
  }
  return (
    <div
      className="mb-6 rounded-2xl px-6 py-8 text-center relative overflow-hidden"
      style={{ background: bg, color: fg }}
    >
      <div className="text-5xl mb-2" aria-hidden>🏆</div>
      <div className="flex items-center justify-center gap-3">
        <TeamLogo abbreviation={champion.abbreviation} primaryColor={champion.primaryColor} secondaryColor={champion.secondaryColor} size="lg" />
        <span className="text-2xl sm:text-3xl font-black">{champion.city} {champion.name}</span>
      </div>
      <div className="text-sm font-semibold uppercase tracking-widest mt-2" style={{ opacity: 0.8 }}>{season} Champions</div>
      {result && <div className="mt-1 text-sm tabular-nums" style={{ opacity: 0.75 }}>{result}</div>}
      {userIsChampion && <div className="mt-3 text-lg font-bold">🎉 Congratulations — you won the title!</div>}
      <div className="mt-5">
        <Link
          href="/awards"
          className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors hover:brightness-110"
          style={{ background: `color-mix(in srgb, ${fg} 18%, transparent)`, color: fg }}
        >
          🏆 View Season Awards →
        </Link>
      </div>
    </div>
  );
}

// ===========================================================================
// Page chrome
// ===========================================================================

function Shell({ title, subtitle, right, children }: { title: string; subtitle?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <main className="max-w-6xl mx-auto p-3 sm:p-5 md:p-8">
      <PageHeader title={title} subtitle={subtitle} right={right} className="mb-6" />
      {children}
    </main>
  );
}

function Loading() {
  return (
    <main className="max-w-6xl mx-auto p-3 sm:p-5 md:p-8">
      <Skeleton className="h-8 w-48 mb-6" />
      <SkeletonList rows={6} />
    </main>
  );
}

function NotFound({ message }: { message: string }) {
  return (
    <main className="max-w-4xl mx-auto p-3 sm:p-5 md:p-8">
      <p className="mb-4">{message}</p>
      <Link href="/" className="text-sm font-semibold hover:underline" style={{ color: 'var(--accent)' }}>
        Start or load a league
      </Link>
    </main>
  );
}
