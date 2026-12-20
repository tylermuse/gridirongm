'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useLeagueOrHydrate } from '@/lib/store/useLeagueOrHydrate';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { Badge } from '@/components/ui/Badge';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { PageHeader } from '@/components/ui/PageHeader';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { PlayerName, usePlayerModal } from '@/components/modals/PlayerModalProvider';
import { TeamRosterModal } from '@/components/modals/TeamRosterModal';
import { regularSeasonStatsByPlayer } from '@/lib/stats/seasonStats';
import { regularSeasonStatsByTeam, type TeamSeasonAggregate } from '@/lib/stats/teamSeasonStats';
import { leagueStatBasis } from '@/lib/stats/statBasis';
import { powerScore } from '@/lib/stats/powerScore';
import { buildAdvancedContext, type AdvancedLine } from '@/lib/stats/advancedLeague';
import { SkeletonList } from '@/components/ui/Skeleton';
import type { BasketballPlayer, BasketballStats, BasketballTeam } from '@bs/sport-basketball';

/**
 * /stats — League Stats, three tabs (football parity):
 *   1. League Leaders — per-game + shooting % leaderboards (chip-selectable
 *      category) as a table: # · Player · Pos · Team · GP · stat
 *   2. Team Stats     — ratings + offensive/defensive shooting splits per team
 *   3. Power Rankings — compact ranked table by the same formula
 *      `/power-rankings` uses (`@/lib/stats/powerScore`), with a link out to
 *      the rich card view
 *
 * Aggregated from box scores (player.seasonStats isn't maintained), qualified
 * by games / attempts so small samples don't top the boards. Player names open
 * the shared player card; team chips / names open the team roster modal.
 */

interface Cat {
  key: string;
  label: string;
  unit?: string;
  value: (s: BasketballStats, adv: AdvancedLine) => number;
  /** Minimum attempts to qualify (per game, scaled by the leader's games). */
  qualify?: (s: BasketballStats, gpMin: number) => boolean;
  fmt: (v: number) => string;
}

const ONE = (v: number) => v.toFixed(1);
const PCT = (v: number) => `${(v * 100).toFixed(1)}%`;
const SIGNED = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;

const CATEGORIES: Cat[] = [
  { key: 'pts', label: 'Points', unit: 'PPG', value: s => s.points / s.gamesPlayed, fmt: ONE },
  { key: 'reb', label: 'Rebounds', unit: 'RPG', value: s => s.totalRebounds / s.gamesPlayed, fmt: ONE },
  { key: 'ast', label: 'Assists', unit: 'APG', value: s => s.assists / s.gamesPlayed, fmt: ONE },
  { key: 'stl', label: 'Steals', unit: 'SPG', value: s => s.steals / s.gamesPlayed, fmt: ONE },
  { key: 'blk', label: 'Blocks', unit: 'BPG', value: s => s.blocks / s.gamesPlayed, fmt: ONE },
  { key: '3pm', label: '3-Pointers', unit: '3PM', value: s => s.threePointsMade / s.gamesPlayed, fmt: ONE },
  { key: 'fg', label: 'FG%', value: s => (s.fieldGoalsAttempted ? s.fieldGoalsMade / s.fieldGoalsAttempted : 0), qualify: (s, gp) => s.fieldGoalsAttempted >= gp * 5, fmt: PCT },
  { key: '3p', label: '3P%', value: s => (s.threePointsAttempted ? s.threePointsMade / s.threePointsAttempted : 0), qualify: (s, gp) => s.threePointsAttempted >= gp * 1.5, fmt: PCT },
  { key: 'ft', label: 'FT%', value: s => (s.freeThrowsAttempted ? s.freeThrowsMade / s.freeThrowsAttempted : 0), qualify: (s, gp) => s.freeThrowsAttempted >= gp * 1.5, fmt: PCT },
  // Advanced (formulas: lib/stats/advanced.ts). Qualifiers keep low-volume
  // shooters / garbage-time guys off the boards.
  { key: 'ts', label: 'TS%', value: (_s, a) => a.ts, qualify: (s, gp) => s.fieldGoalsAttempted >= gp * 6, fmt: PCT },
  { key: 'efg', label: 'eFG%', value: (_s, a) => a.efg, qualify: (s, gp) => s.fieldGoalsAttempted >= gp * 6, fmt: PCT },
  { key: 'pm', label: '+/−', unit: '+/− per game', value: (_s, a) => a.plusMinusPg, qualify: (s) => s.minutes / Math.max(1, s.gamesPlayed) >= 15, fmt: SIGNED },
  { key: 'usg', label: 'USG%', value: (_s, a) => a.usg / 100, qualify: (s) => s.minutes / Math.max(1, s.gamesPlayed) >= 20, fmt: PCT },
  { key: 'per', label: 'PER', value: (_s, a) => a.per, qualify: (s) => s.minutes / Math.max(1, s.gamesPlayed) >= 15, fmt: ONE },
];

type Tab = 'leaders' | 'teams' | 'power';

const TAB_OPTIONS = [
  { value: 'leaders', label: 'League Leaders' },
  { value: 'teams', label: 'Team Stats' },
  { value: 'power', label: 'Power Rankings' },
] as const satisfies ReadonlyArray<{ value: Tab; label: string }>;

const WIN_C = '#10b981';
const LOSS_C = '#dc2626';

/** Shared table-header style (football: `text-xs uppercase tracking-wider`). */
const HEAD_ROW = 'text-xs uppercase tracking-wider text-[var(--text-sec)]';

export default function StatsPage() {
  const { league, loading, error } = useLeagueOrHydrate();
  const openPlayer = usePlayerModal();
  const [tab, setTab] = useState<Tab>('leaders');
  const [catKey, setCatKey] = useState('pts');
  const [viewTeamId, setViewTeamId] = useState<string | null>(null);

  const statsMap = useMemo(() => (league ? regularSeasonStatsByPlayer(league) : new Map()), [league]);
  const adv = useMemo(() => (league ? buildAdvancedContext(league) : null), [league]);
  const teamStatsMap = useMemo(() => (league ? regularSeasonStatsByTeam(league) : new Map<string, TeamSeasonAggregate>()), [league]);
  const teamById = useMemo(() => {
    const m = new Map<string, BasketballTeam>();
    if (league) for (const t of league.teams) m.set(t.id, t as BasketballTeam);
    return m;
  }, [league]);

  const leaders = useMemo(() => {
    if (!league) return [];
    const cat = CATEGORIES.find(c => c.key === catKey)!;
    const players = league.players as Record<string, BasketballPlayer>;
    const maxGp = Math.max(1, ...[...statsMap.values()].map(s => (s as BasketballStats).gamesPlayed));
    const gpMin = Math.max(1, Math.floor(maxGp * 0.4));
    const rows: { player: BasketballPlayer; value: number; gp: number }[] = [];
    for (const [pid, s] of statsMap as Map<string, BasketballStats>) {
      const p = players[pid];
      if (!p || s.gamesPlayed < gpMin) continue;
      if (cat.qualify && !cat.qualify(s, gpMin)) continue;
      rows.push({ player: p, value: cat.value(s, adv!.forPlayer(pid, s)), gp: s.gamesPlayed });
    }
    return rows.sort((a, b) => b.value - a.value).slice(0, 20);
  }, [league, statsMap, catKey, adv]);

  if (loading && !league) return <Shell><SkeletonList rows={8} /></Shell>;
  if (!league) return <Shell><p>{error ?? 'No league loaded.'}</p></Shell>;

  const anyGames = league.games.some(g => g.status === 'played');
  const cat = CATEGORIES.find(c => c.key === catKey)!;
  const userTeamId = league.userTeamId;

  // Team Stats — offense + defense shooting splits, sorted by per-game point diff.
  const teamRows = (league.teams as BasketballTeam[]).map(t => {
    const agg = teamStatsMap.get(t.id) ?? { off: null, def: null, gp: 0 };
    // Points come from the record and cover every game. Everything else comes
    // from box scores, so it is per game that HAS one (agg.gp): real results
    // imported as scores only would otherwise drag every average down.
    const recordGp = t.record.wins + t.record.losses + (t.record.otherResults ?? 0);
    const gp = recordGp || agg.gp;
    const boxGp = agg.gp;
    const ppg = gp ? t.record.pointsFor / gp : 0;
    const oppPpg = gp ? t.record.pointsAgainst / gp : 0;
    const diff = ppg - oppPpg;
    const off = agg.off as BasketballStats | null;
    const def = agg.def as BasketballStats | null;
    const fgPct = off && off.fieldGoalsAttempted ? off.fieldGoalsMade / off.fieldGoalsAttempted : 0;
    const tpPct = off && off.threePointsAttempted ? off.threePointsMade / off.threePointsAttempted : 0;
    const oppFgPct = def && def.fieldGoalsAttempted ? def.fieldGoalsMade / def.fieldGoalsAttempted : 0;
    const oppTpPct = def && def.threePointsAttempted ? def.threePointsMade / def.threePointsAttempted : 0;
    const astPg = off && boxGp ? off.assists / boxGp : 0;
    const tovPg = off && boxGp ? off.turnovers / boxGp : 0;
    const stlPg = off && boxGp ? off.steals / boxGp : 0;
    const blkPg = off && boxGp ? off.blocks / boxGp : 0;
    const rt = adv?.teamRatings.get(t.id);
    return { team: t, gp, boxGp, ppg, oppPpg, diff, fgPct, tpPct, oppFgPct, oppTpPct, astPg, tovPg, stlPg, blkPg,
      ortg: rt?.ortg ?? 0, drtg: rt?.drtg ?? 0, net: rt?.net ?? 0, pace: rt?.pace ?? 0 };
  }).sort((a, b) => b.diff - a.diff);
  // While some played games carry a score only (a real season's results so
  // far), say what the box-score columns cover.
  const statBasis = leagueStatBasis(league);
  const teamStatsNote = statBasis.scoreOnlyGames.size === 0 ? null
    : statBasis.firstStatDay != null
      ? `PPG, Opp and Diff are full season. Every other column is since day ${statBasis.firstStatDay}.`
      : 'PPG, Opp and Diff are full season. The other columns start with the first simmed game.';

  // Power Rankings — shared `powerScore` helper so this compact tab and the
  // standalone /power-rankings card view always agree on numbers.
  const powerRows = (league.teams as BasketballTeam[])
    .map(team => ({ team, score: powerScore(team) }))
    .sort((a, b) => b.score - a.score);

  const teamName = (t: BasketballTeam, isUser: boolean) => (
    <button
      type="button"
      onClick={() => setViewTeamId(t.id)}
      className={`flex items-center gap-2 text-left transition-colors hover:text-[var(--accent)] ${isUser ? 'text-[var(--accent)] font-bold' : 'font-semibold'}`}
    >
      <TeamLogo abbreviation={t.abbreviation} primaryColor={t.primaryColor} secondaryColor={t.secondaryColor} size="xs" />
      <span className="whitespace-nowrap">{t.city} {t.name}</span>
    </button>
  );

  return (
    <Shell>
      <PageHeader
        quickNav="stats"
        title="League Stats"
        subtitle={`Season ${league.currentSeason} · regular season`}
      />

      {!anyGames ? (
        // EPIC-I: stronger empty state. The bare one-liner left ~60% of the
        // viewport blank — read like an error. Promote to a centered card
        // with an icon, a clear primary action, and a "what you'll see"
        // preview so the page reads as intentional, not unfinished.
        <div className="rounded-xl border border-dashed p-8 sm:p-12 flex flex-col items-center text-center" style={{ borderColor: 'var(--border)' }}>
          <div className="text-5xl mb-3" aria-hidden>📊</div>
          <h2 className="text-lg font-black mb-1" style={{ fontFamily: 'var(--font-display)' }}>No games yet</h2>
          <p className="text-sm text-[var(--text-sec)] max-w-md mb-5">
            League leaders, team rankings, and play-by-play stats populate once games are played.
            Sim a day from the top bar to see who&apos;s balling out.
          </p>
          <Link
            href="/"
            className="text-sm font-bold rounded-lg px-4 py-2 text-white transition active:scale-95"
            style={{ background: 'var(--accent)' }}
          >
            Go to dashboard →
          </Link>
          <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-[var(--text-sec)] max-w-2xl">
            {[
              { icon: '🏀', label: 'League leaders by PPG, RPG, APG, BLK, STL, 3PM' },
              { icon: '🏆', label: 'Team rankings: offense, defense, pace, +/−' },
              { icon: '📈', label: 'Per-game splits, hot/cold streaks, last-10 form' },
            ].map(b => (
              <div key={b.label} className="rounded-lg border p-3 bg-[var(--surface)]" style={{ borderColor: 'var(--border)' }}>
                <div className="text-2xl mb-1" aria-hidden>{b.icon}</div>
                <div>{b.label}</div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          <SegmentedControl options={TAB_OPTIONS} value={tab} onChange={setTab} variant="primary" className="mb-5 max-w-full overflow-x-auto no-scrollbar" />

          {tab === 'leaders' && (
            <Card>
              <CardHeader className="mb-3">
                <CardTitle>League Leaders</CardTitle>
                <span className="text-xs text-[var(--text-sec)]">{cat.label}{cat.unit ? ` · ${cat.unit}` : ''}</span>
              </CardHeader>
              <div className="flex flex-wrap gap-1.5 mb-4">
                {CATEGORIES.map(c => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setCatKey(c.key)}
                    className={`text-xs font-bold rounded-full px-3 py-1 border transition-colors active:scale-95 ${
                      catKey === c.key
                        ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                        : 'border-[var(--border)] text-[var(--text-sec)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              {leaders.length === 0 ? (
                <p className="text-sm text-[var(--text-sec)] text-center py-8">No qualified players yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className={HEAD_ROW}>
                        <th className="text-center pb-2 w-8">#</th>
                        <th className="text-left pb-2">Player</th>
                        <th className="text-center pb-2">Pos</th>
                        <th className="text-center pb-2">Team</th>
                        <th className="text-center pb-2">GP</th>
                        <th className="text-right pb-2 pr-2 whitespace-nowrap">{cat.unit ?? cat.label}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leaders.map((r, i) => {
                        // EPIC-H: a secondary stat line (PPG/RPG/APG · MPG) so
                        // the row earns its width.
                        const s = statsMap.get(r.player.id) as BasketballStats | undefined;
                        const gp = s?.gamesPlayed ?? 0;
                        const secondary = gp > 0 && s
                          ? `${(s.points / gp).toFixed(1)} / ${(s.totalRebounds / gp).toFixed(1)} / ${(s.assists / gp).toFixed(1)} · ${(s.minutes / gp).toFixed(1)} MP`
                          : null;
                        const teamId = r.player.rosterSlot?.teamId;
                        const t = teamId ? teamById.get(teamId) : undefined;
                        const isUser = !!teamId && teamId === userTeamId;
                        return (
                          <tr
                            key={r.player.id}
                            onClick={() => openPlayer(r.player.id)}
                            className={`border-t border-[var(--border)] cursor-pointer transition-colors hover:bg-[var(--surface-2)] ${isUser ? 'bg-[var(--accent)]/5' : ''}`}
                          >
                            <td className="py-2 text-center text-xs tabular-nums text-[var(--text-sec)]">{i + 1}</td>
                            <td className="py-2 pr-2 min-w-0">
                              <div className="flex items-baseline gap-1 min-w-0">
                                <PlayerName
                                  playerId={r.player.id}
                                  firstName={r.player.firstName}
                                  lastName={r.player.lastName}
                                  className={`font-semibold truncate transition-colors hover:text-[var(--accent)] ${isUser ? 'text-[var(--accent)]' : ''}`}
                                />
                                {isUser && <span className="text-xs shrink-0" style={{ color: 'var(--accent)' }}>(You)</span>}
                              </div>
                              {secondary && (
                                <div className="text-[10px] text-[var(--text-sec)] tabular-nums truncate">{secondary}</div>
                              )}
                            </td>
                            <td className="py-2 text-center"><Badge>{r.player.sportData.position}</Badge></td>
                            <td className="py-2 text-center">
                              {t ? (
                                <button
                                  type="button"
                                  onClick={e => { e.stopPropagation(); setViewTeamId(t.id); }}
                                  title={`View ${t.city} ${t.name} roster`}
                                  className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 transition-colors hover:bg-[var(--border)]/50"
                                >
                                  <TeamLogo abbreviation={t.abbreviation} primaryColor={t.primaryColor} secondaryColor={t.secondaryColor} size="xs" />
                                  <span className="hidden sm:inline text-xs font-bold text-[var(--text-sec)]">{t.abbreviation}</span>
                                </button>
                              ) : (
                                <span className="text-xs text-[var(--text-sec)]">FA</span>
                              )}
                            </td>
                            <td className="py-2 text-center tabular-nums text-[var(--text-sec)]">{r.gp}</td>
                            <td className="py-2 pr-2 text-right text-base font-black tabular-nums" style={{ color: 'var(--accent)' }}>{cat.fmt(r.value)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'teams' && (
            <Card>
              <CardHeader className="mb-3">
                <CardTitle>Team Statistics</CardTitle>
                <span className="text-xs text-[var(--text-sec)]">Per game · sorted by point differential</span>
              </CardHeader>
              {teamStatsNote && <p className="text-xs text-[var(--text-sec)] mb-3">{teamStatsNote}</p>}
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[1040px] sticky-col">
                  <thead>
                    <tr className={HEAD_ROW}>
                      <th className="px-2 pb-2 text-left">Team</th>
                      <th className="px-2 pb-2 text-right">PPG</th>
                      <th className="px-2 pb-2 text-right">Opp</th>
                      <th className="px-2 pb-2 text-right">Diff</th>
                      <th className="px-2 pb-2 text-right" title="Points scored per 100 possessions">ORtg</th>
                      <th className="px-2 pb-2 text-right" title="Points allowed per 100 possessions">DRtg</th>
                      <th className="px-2 pb-2 text-right" title="ORtg − DRtg">Net</th>
                      <th className="px-2 pb-2 text-right" title="Possessions per 48 minutes">Pace</th>
                      <th className="px-2 pb-2 text-right">FG%</th>
                      <th className="px-2 pb-2 text-right">3P%</th>
                      <th className="px-2 pb-2 text-right">AST</th>
                      <th className="px-2 pb-2 text-right">TOV</th>
                      <th className="px-2 pb-2 text-right" title="Opponent FG%">oFG%</th>
                      <th className="px-2 pb-2 text-right" title="Opponent 3P%">o3P%</th>
                      <th className="px-2 pb-2 text-right">STL</th>
                      <th className="px-2 pb-2 text-right">BLK</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teamRows.map((r, i) => {
                      const isUser = r.team.id === userTeamId;
                      // No box-score games yet: a dash, not a 0.0 that reads as a stat.
                      const box = (v: string) => (r.boxGp > 0 ? v : '—');
                      return (
                        <tr key={r.team.id} className={`border-t border-[var(--border)] transition-colors hover:bg-[var(--surface-2)] ${isUser ? 'bg-[var(--accent)]/5' : ''}`}>
                          {/* Pinned cell is opaque (sticky-col), so it carries the user tint itself. */}
                          <td className="px-2 py-2" style={isUser ? { background: 'color-mix(in srgb, var(--accent) 5%, var(--surface))' } : undefined}>
                            <div className="flex items-center gap-2">
                              <span className="text-xs tabular-nums text-[var(--text-sec)] w-5 shrink-0">{i + 1}</span>
                              {teamName(r.team, isUser)}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">{r.ppg.toFixed(1)}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{r.oppPpg.toFixed(1)}</td>
                          <td className="px-2 py-2 text-right tabular-nums font-semibold" style={{ color: r.diff >= 0 ? WIN_C : LOSS_C }}>{r.diff >= 0 ? '+' : ''}{r.diff.toFixed(1)}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{box(r.ortg.toFixed(1))}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{box(r.drtg.toFixed(1))}</td>
                          <td className="px-2 py-2 text-right tabular-nums font-semibold" style={r.boxGp > 0 ? { color: r.net >= 0 ? WIN_C : LOSS_C } : undefined}>{box(`${r.net >= 0 ? '+' : ''}${r.net.toFixed(1)}`)}</td>
                          <td className="px-2 py-2 text-right tabular-nums text-[var(--text-sec)]">{box(r.pace.toFixed(1))}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{box((r.fgPct * 100).toFixed(1))}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{box((r.tpPct * 100).toFixed(1))}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{box(r.astPg.toFixed(1))}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{box(r.tovPg.toFixed(1))}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{box((r.oppFgPct * 100).toFixed(1))}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{box((r.oppTpPct * 100).toFixed(1))}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{box(r.stlPg.toFixed(1))}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{box(r.blkPg.toFixed(1))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {tab === 'power' && (
            <Card>
              <CardHeader className="mb-3">
                <div>
                  <CardTitle>Power Rankings</CardTitle>
                  {/* Plain-English read of lib/stats/powerScore.ts:
                      winPct·100 + season point diff ÷ 10 + 2 per win in the last 5. */}
                  <p className="text-xs text-[var(--text-sec)] mt-0.5">
                    Score = win % (as 0–100) + season point differential ÷ 10 + 2 per win in the last 5 games.
                    Record drives it; margin and recent form nudge teams up or down.
                  </p>
                </div>
                <Link href="/power-rankings" className="text-xs font-bold hover:underline shrink-0" style={{ color: 'var(--accent)' }}>
                  See full rankings →
                </Link>
              </CardHeader>
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[520px] sticky-col">
                  <thead>
                    <tr className={HEAD_ROW}>
                      <th className="px-2 pb-2 text-left">Team</th>
                      <th className="px-2 pb-2 text-center">Record</th>
                      <th className="px-2 pb-2 text-right" title="Season point differential">Diff</th>
                      <th className="px-2 pb-2 text-center" title="Last five results, oldest → newest">Last 5</th>
                      <th className="px-2 pb-2 pr-2 text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {powerRows.map((r, i) => {
                      const isUser = r.team.id === userTeamId;
                      const last5 = ((r.team.record.streak ?? []) as string[]).slice(-5);
                      const pd = r.team.record.pointsFor - r.team.record.pointsAgainst;
                      return (
                        <tr key={r.team.id} className={`border-t border-[var(--border)] transition-colors hover:bg-[var(--surface-2)] ${isUser ? 'bg-[var(--accent)]/5' : ''}`}>
                          {/* Pinned cell is opaque (sticky-col), so it carries the user tint itself. */}
                          <td className="px-2 py-2" style={isUser ? { background: 'color-mix(in srgb, var(--accent) 5%, var(--surface))' } : undefined}>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold tabular-nums w-5 shrink-0 text-center" style={{ color: i < 3 ? '#d97706' : 'var(--text-sec)' }}>{i + 1}</span>
                              {teamName(r.team, isUser)}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-center tabular-nums text-[var(--text-sec)]">{r.team.record.wins}-{r.team.record.losses}</td>
                          <td className="px-2 py-2 text-right tabular-nums" style={{ color: pd > 0 ? WIN_C : pd < 0 ? LOSS_C : undefined }}>{pd > 0 ? '+' : ''}{pd}</td>
                          <td className="px-2 py-2 text-center tabular-nums font-semibold tracking-wider">
                            {last5.length === 0 ? <span className="text-[var(--text-sec)]">—</span> : last5.map((c, k) => (
                              <span key={k} style={{ color: c === 'W' ? WIN_C : c === 'L' ? LOSS_C : undefined }}>{c}</span>
                            ))}
                          </td>
                          <td className="px-2 py-2 pr-2 text-right tabular-nums font-semibold" style={{ color: 'var(--accent)' }}>{r.score.toFixed(1)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}

      <TeamRosterModal
        teamId={viewTeamId}
        onClose={() => setViewTeamId(null)}
        onPlayerClick={pid => { setViewTeamId(null); openPlayer(pid); }}
      />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="max-w-5xl mx-auto p-3 sm:p-5 md:p-8">{children}</main>;
}
