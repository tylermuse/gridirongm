'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { Badge, Chip, GameRow, Panel, ordinal, readableOn } from '@/components/league/parts';
import { TeamSpotlight } from '@/components/show/TeamSpotlight';
import { staffView } from '@/lib/league/coaches';
import { KIND_LABEL, headlines } from '@/lib/league/news';
import { nilView } from '@/lib/league/nil';
import { rankPrograms } from '@/lib/league/rankings';
import { REGULAR_SEASON_WEEKS, classLabel, type CollegePlayer, type PlayerSeasonStats } from '@/lib/league/types';
import { recordText, useLeague, type LeagueView } from '@/lib/store/leagueStore';

const money = (k: number) => (k >= 1000 ? `$${(k / 1000).toFixed(k % 1000 ? 1 : 0)}M` : `$${k.toLocaleString()}K`);
const SEAT = [['🙂', 'Safe'], ['😐', 'Warm'], ['😠', 'Hot']];

type Leader = { row: PlayerSeasonStats; player: CollegePlayer };

/** Yards a game for every program and the season's leaders, from one pass over the season's stat lines. */
function seasonNumbers(index: LeagueView) {
  const yards = new Map<string, { pass: number; rush: number }>();
  const best: Record<'pass' | 'rush' | 'rec' | 'sack', Leader | null> = { pass: null, rush: null, rec: null, sack: null };
  const mine: Record<'pass' | 'rush' | 'rec' | 'def', Leader | null> = { pass: null, rush: null, rec: null, def: null };
  const lead = (now: Leader | null, next: Leader, key: keyof PlayerSeasonStats) =>
    (Number(next.row[key] ?? 0) > Number(now?.row[key] ?? 0) ? next : now);
  for (const row of index.stats.values()) {
    const team = yards.get(row.teamId) ?? { pass: 0, rush: 0 };
    team.pass += row.passYards ?? 0; team.rush += row.rushYards ?? 0;
    yards.set(row.teamId, team);
    const player = index.players.get(row.playerId);
    if (!player) continue;
    const entry = { row, player };
    best.pass = lead(best.pass, entry, 'passYards'); best.rush = lead(best.rush, entry, 'rushYards');
    best.rec = lead(best.rec, entry, 'receivingYards'); best.sack = lead(best.sack, entry, 'sacks');
    if (row.teamId !== index.user.id) continue;
    mine.pass = lead(mine.pass, entry, 'passYards'); mine.rush = lead(mine.rush, entry, 'rushYards');
    mine.rec = lead(mine.rec, entry, 'receivingYards'); mine.def = lead(mine.def, entry, 'tackles');
  }

  // Where your program stands in the country in each number.
  const lines = [...index.programs.values()].flatMap(p => {
    const s = index.standings.get(p.id), games = (s?.wins ?? 0) + (s?.losses ?? 0);
    if (!s || !games) return [];
    const y = yards.get(p.id) ?? { pass: 0, rush: 0 };
    return [{ id: p.id, ppg: s.pointsFor / games, opp: s.pointsAgainst / games, pass: y.pass / games, rush: y.rush / games, total: y.pass + y.rush }];
  });
  const me = lines.find(l => l.id === index.user.id);
  const place = (key: 'ppg' | 'opp' | 'pass' | 'rush' | 'total', lowIsGood = false) =>
    1 + lines.filter(l => (lowIsGood ? l[key] < me![key] : l[key] > me![key])).length;
  const team = me && [
    { label: 'PPG', value: me.ppg.toFixed(1), rank: place('ppg') },
    { label: 'Opp PPG', value: me.opp.toFixed(1), rank: place('opp', true) },
    { label: 'Pass YDS/G', value: Math.round(me.pass).toString(), rank: place('pass') },
    { label: 'Rush YDS/G', value: Math.round(me.rush).toString(), rank: place('rush') },
    { label: 'Total YDS', value: Math.round(me.total).toLocaleString(), rank: place('total') },
  ];
  return { best, mine, team };
}

const empty = <div className="py-4 text-center text-sm text-[var(--text-sec)]">The season hasn&apos;t started. Sim some games!</div>;

/** The league's front page, laid out as BS Football's dashboard: your program, the next game, then cards of standings, numbers and news. */
export default function LeagueHomePage() {
  const index = useLeague();
  const league = index?.league;
  const top = useMemo(() => (league ? headlines(league, 5) : []), [league]);
  const ranking = useMemo(() => (index ? rankPrograms(index.league, { playersById: index.players }) : null), [index]);
  const numbers = useMemo(() => (index ? seasonNumbers(index) : null), [index]);
  const nil = useMemo(() => (league ? nilView(league) : null), [league]);
  const job = useMemo(() => (league ? staffView(league) : null), [league]);
  if (!index || !league || !ranking || !numbers) return null;

  const { user } = index;
  const standing = index.standings.get(user.id);
  const wins = standing?.wins ?? 0, losses = standing?.losses ?? 0;
  const order = league.meta.postseason?.ranking ?? ranking.order;
  const rank = order.indexOf(user.id) + 1;
  const on = readableOn(user.primaryColor);
  const playing = league.meta.week < REGULAR_SEASON_WEEKS && (league.meta.phase === 'preseason' || league.meta.phase === 'regular');
  const nextGame = playing ? index.gamesByWeek.get(league.meta.week + 1)?.find(g => g.homeId === user.id || g.awayId === user.id) : undefined;
  const opponent = nextGame && index.programs.get(nextGame.homeId === user.id ? nextGame.awayId : nextGame.homeId);
  const lastWeek = index.gamesByWeek.get(league.meta.week) ?? [];
  const hurt = [...index.players.values()].filter(p => p.teamId === user.id && p.injury && p.injury.weeksLeft > 0)
    .sort((a, b) => (b.injury?.weeksLeft ?? 0) - (a.injury?.weeksLeft ?? 0));
  const roster = [...index.players.values()].filter(p => p.teamId === user.id).length;
  const conference = [...index.programs.values()].filter(p => p.conference === user.conference)
    .map(p => ({ p, s: index.standings.get(p.id) }))
    .sort((a, b) => (b.s?.conferenceWins ?? 0) - (a.s?.conferenceWins ?? 0) || (a.s?.conferenceLosses ?? 0) - (b.s?.conferenceLosses ?? 0)
      || (b.s?.wins ?? 0) - (a.s?.wins ?? 0) || a.p.school.localeCompare(b.p.school));
  const windowStart = Math.max(0, Math.min(conference.findIndex(c => c.p.id === user.id) - 2, conference.length - 5));
  const hasStats = !!numbers.team;
  const { best, mine } = numbers;
  const leagueLeaders = [
    best.pass && { label: 'Pass YDS', ...best.pass, stat: best.pass.row.passYards ?? 0 },
    best.rush && { label: 'Rush YDS', ...best.rush, stat: best.rush.row.rushYards ?? 0 },
    best.rec && { label: 'Rec YDS', ...best.rec, stat: best.rec.row.receivingYards ?? 0 },
    best.sack && { label: 'Sacks', ...best.sack, stat: best.sack.row.sacks ?? 0 },
  ].filter(l => !!l && l.stat > 0) as (Leader & { label: string; stat: number })[];
  const teamLeaders = [
    mine.pass && { label: 'Passing', ...mine.pass, stat: `${mine.pass.row.passYards ?? 0} YDS, ${mine.pass.row.passTDs ?? 0} TD, ${mine.pass.row.interceptions ?? 0} INT`, n: mine.pass.row.passYards ?? 0 },
    mine.rush && { label: 'Rushing', ...mine.rush, stat: `${mine.rush.row.rushYards ?? 0} YDS, ${mine.rush.row.rushTDs ?? 0} TD`, n: mine.rush.row.rushYards ?? 0 },
    mine.rec && { label: 'Receiving', ...mine.rec, stat: `${mine.rec.row.receivingYards ?? 0} YDS, ${mine.rec.row.receivingTDs ?? 0} TD`, n: mine.rec.row.receivingYards ?? 0 },
    mine.def && { label: 'Defense', ...mine.def, stat: `${mine.def.row.tackles ?? 0} TKL, ${mine.def.row.sacks ?? 0} SCK`, n: mine.def.row.tackles ?? 0 },
  ].filter(l => !!l && l.n > 0) as (Leader & { label: string; stat: string })[];
  const row = 'flex justify-between';
  const dim = 'text-[var(--text-sec)]';

  return (
    <div className="flex flex-col gap-4">
      {/* Your program, on its own colour. */}
      <div className="flex flex-col gap-3 rounded-xl px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5" style={{ background: user.primaryColor, color: on }}>
        <div className="flex shrink-0 items-center gap-3 sm:block">
          <Badge program={user} size={64} inverse />
          <div className="min-w-0 sm:hidden">
            <h2 className="text-xl font-black leading-tight">{user.school}</h2>
            <h2 className="text-xl font-black leading-tight">{user.nickname}</h2>
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="hidden text-2xl font-black sm:block">{user.school} {user.nickname}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 sm:gap-3">
            <Chip size="md" tone={wins > losses ? 'green' : wins < losses ? 'red' : 'default'}>{wins}-{losses}</Chip>
            {job && <span className="whitespace-nowrap text-xs font-bold sm:text-sm">{SEAT[job.seat]?.[0]} Job: {SEAT[job.seat]?.[1]}</span>}
            <span className="whitespace-nowrap text-xs opacity-85 sm:text-sm">{user.conference}</span>
            {rank > 0 && rank <= 25 && <span className="whitespace-nowrap text-xs font-bold sm:text-sm">No. {rank}</span>}
            {nil && <span className="whitespace-nowrap text-xs opacity-85 sm:text-sm">{money(nil.total)} NIL</span>}
          </div>
        </div>
      </div>

      {(nextGame && opponent || hurt.length > 0) && (
        <div className={`grid grid-cols-1 gap-4 ${nextGame && opponent && hurt.length > 0 ? 'md:grid-cols-2' : ''}`}>
          {nextGame && opponent && (
            <div className="overflow-hidden rounded-xl border border-blue-200 bg-gradient-to-r from-[var(--surface)] to-blue-50">
              <div className="flex items-center justify-between gap-3 p-3 sm:p-5">
                <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                  <Badge program={opponent} size={40} />
                  <div className="min-w-0">
                    <div className="text-xs font-medium uppercase tracking-wider text-[var(--text-sec)]">Week {nextGame.week} · {nextGame.homeId === user.id ? 'Home' : 'Away'}</div>
                    <div className="mt-0.5 text-base font-black leading-tight sm:text-lg">{nextGame.homeId === user.id ? 'vs' : '@'} {opponent.school} {opponent.nickname}</div>
                    <div className="text-sm font-medium text-[var(--text-sec)]">{recordText(index.standings.get(opponent.id))}</div>
                  </div>
                </div>
                <Link href="/league/live" className="inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white shadow-lg shadow-blue-600/20 transition-all hover:bg-blue-700 active:scale-[0.98] sm:px-6 sm:py-2.5 sm:text-base">
                  Watch Live
                </Link>
              </div>
            </div>
          )}
          {hurt.length > 0 && (
            <Panel title={`Injury Report (${hurt.length})`}>
              <div className="max-h-36 space-y-1 overflow-y-auto">
                {hurt.map(p => (
                  <div key={p.id} className="flex items-center justify-between px-1 py-0.5 text-sm">
                    <Link href={`/league/player/${p.id}`} className="flex items-center gap-2 hover:text-blue-600">
                      <Chip tone="red">{p.position}</Chip>
                      <span className="font-medium">{p.firstName} {p.lastName}</span>
                      <span className={`text-xs ${dim}`}>{p.ratings.overall} OVR</span>
                    </Link>
                    <div className={`text-xs ${dim}`}>
                      <span className="text-red-600">{p.injury?.type}</span>
                      <span className="ml-2">{p.injury?.weeksLeft}w</span>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </div>
      )}

      <TeamSpotlight league={league} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Panel title={`${user.conference} Standings`} action={<Link href="/league/standings" className="text-xs text-blue-600 hover:underline sm:hidden">Full →</Link>}>
          <table className="w-full text-sm">
            <thead>
              <tr className={`text-xs ${dim}`}>
                <th className="pb-2 text-left font-bold">Team</th>
                <th className="pb-2 text-center font-bold">Conf</th>
                <th className="pb-2 text-center font-bold">W</th>
                <th className="pb-2 text-right font-bold">L</th>
              </tr>
            </thead>
            <tbody>
              {conference.map(({ p, s }, i) => {
                // As BS Football: the top ten on a wide screen (and always your own row), five around you on a phone.
                const wide = i < 10 || p.id === user.id, near = i >= windowStart && i < windowStart + 5;
                if (!wide && !near) return null;
                return (
                <tr key={p.id} className={`border-t border-[var(--border)] ${near ? '' : 'hidden sm:table-row'} ${wide ? '' : 'sm:hidden'} ${p.id === user.id ? 'font-semibold text-blue-600' : ''}`}>
                  <td className="py-1 text-left">
                    <Link href={`/league/program/${p.id}`} className="flex items-center gap-1.5 hover:underline">
                      <span className={`w-4 text-[10px] ${dim}`}>{i + 1}</span>
                      <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: p.primaryColor }} />
                      <span className="truncate">{p.abbreviation}</span>
                    </Link>
                  </td>
                  <td className="py-1 text-center">{s?.conferenceWins ?? 0}-{s?.conferenceLosses ?? 0}</td>
                  <td className="py-1 text-center">{s?.wins ?? 0}</td>
                  <td className="py-1 text-right">{s?.losses ?? 0}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>

        <Panel title="NIL Money" action={<Link href="/league/nil" className="text-xs text-blue-600 hover:underline sm:hidden">Details →</Link>}>
          {nil && (
            <div className="space-y-2 text-sm">
              <div className={row}><span className={dim}>Budget</span><span className="font-bold text-green-600">{money(nil.total)}</span></div>
              <div className={row}><span className={dim}>Keeping Players</span><span className="font-bold">{money(nil.pots.retain)}</span></div>
              <div className={row}><span className={dim}>Transfer Portal</span><span className="font-bold">{money(nil.pots.portal)}</span></div>
              <div className={row}><span className={dim}>Recruits</span><span className="font-bold">{money(nil.pots.recruits)}</span></div>
              <div className="my-1 border-t border-[var(--border)]" />
              <div className={row}><span className={dim}>Paid Players</span><span className="font-bold">{nil.paid.length}</span></div>
              <div className={row}><span className={dim}>Prestige</span><span className="font-bold">{Math.round(user.prestige)}</span></div>
              <div className={`${row} items-center`}>
                <span className={dim}>Roster</span>
                <span className="flex items-center gap-2"><span className="font-bold">{roster} / {league.meta.rosterLimit}</span><Link href="/league/roster" className="text-xs text-blue-600 hover:underline">Manage →</Link></span>
              </div>
            </div>
          )}
        </Panel>

        <Panel title="Team Stats" className={hasStats ? '' : 'hidden md:block'}>
          {!numbers.team ? empty : (
            <div className="space-y-2 text-sm">
              {numbers.team.map(stat => (
                <div key={stat.label} className={row}>
                  <span className={dim}>{stat.label}</span>
                  <span><span className="font-bold">{stat.value}</span> <span className={`text-xs ${dim}`}>({ordinal(stat.rank)})</span></span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Panel title="League Leaders" className={hasStats ? '' : 'hidden md:block'}>
          {!leagueLeaders.length ? empty : (
            <div className="space-y-3">
              {leagueLeaders.map(l => (
                <div key={l.label} className="flex items-center justify-between text-sm">
                  <div>
                    <div className={`text-xs ${dim}`}>{l.label}</div>
                    <Link href={`/league/player/${l.player.id}`} className="font-semibold transition-colors hover:text-blue-600">{l.player.firstName[0]}. {l.player.lastName}</Link>
                    <span className={`ml-1 text-xs ${dim}`}>{index.programs.get(l.row.teamId)?.abbreviation}</span>
                  </div>
                  <div className="text-xs font-bold">{l.stat}</div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Team Leaders" className={hasStats ? '' : 'hidden md:block'}>
          {!teamLeaders.length ? empty : (
            <div className="space-y-3">
              {teamLeaders.map(l => (
                <div key={l.label} className="flex items-center justify-between text-sm">
                  <div>
                    <div className={`text-xs ${dim}`}>{l.label}</div>
                    <Link href={`/league/player/${l.player.id}`} className="font-semibold transition-colors hover:text-blue-600">{l.player.firstName} {l.player.lastName}</Link>
                    <div className={`text-[10px] ${dim}`}>{classLabel(l.player.classYear)} · OVR {l.player.ratings.overall} · POT {l.player.potential}</div>
                  </div>
                  <div className={`text-right text-xs ${dim}`}>{l.stat}</div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Recent News" action={<Link href="/league/news" className="text-xs text-blue-600 hover:underline">View All</Link>}>
          {top.length === 0 ? <div className={`py-4 text-center text-sm ${dim}`}>No news yet. Sim games to see headlines.</div> : (
            <div className="space-y-2">
              {top.map(item => {
                const yours = item.kind === 'yours' || item.programId === user.id;
                const href = item.gameId ? `/league/game/${item.gameId}` : item.playerId ? `/league/player/${item.playerId}` : item.programId ? `/league/program/${item.programId}` : '/league/news';
                return (
                  <Link key={item.id} href={href} className={`block rounded-lg p-2 text-xs transition-colors hover:brightness-95 ${yours ? 'border border-blue-500/20 bg-blue-500/10' : 'bg-[var(--surface-2)]'}`}>
                    <div className="mb-0.5 flex items-center gap-1.5">
                      <span className={`text-[10px] uppercase ${dim}`}>{KIND_LABEL[item.kind]}</span>
                      {yours && <span className="text-[10px] font-bold text-blue-600">YOUR TEAM</span>}
                    </div>
                    <div>{item.headline}</div>
                  </Link>
                );
              })}
            </div>
          )}
        </Panel>
      </div>

      {lastWeek.length > 0 && (
        <Panel title={`Week ${league.meta.week} Scores`} action={<span className={`text-xs ${dim}`}>{lastWeek.length} games</span>}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {lastWeek.map(g => <GameRow key={g.id} index={index} game={g} />)}
          </div>
        </Panel>
      )}

      {league.meta.week === 0 && (
        <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-4 text-sm text-[var(--text-sec)]">
          The season has not started. Set your depth chart, look over the schedule, then press “Sim Week 1”.
        </p>
      )}
    </div>
  );
}
