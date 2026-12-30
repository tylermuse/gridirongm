'use client';

import { useMemo } from 'react';
import { classLabel } from '@/lib/league/types';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Badge, Chip, Panel, ProgramLink, ovrTone } from '@/components/league/parts';
import { ratingScale, standingLabel } from '@/lib/league/standing';
import { useLeague } from '@/lib/store/leagueStore';

const RATINGS: [string, string][] = [
  ['speed', 'Speed'], ['strength', 'Strength'], ['agility', 'Agility'], ['awareness', 'Awareness'], ['stamina', 'Stamina'],
  ['throwing', 'Throwing'], ['catching', 'Catching'], ['carrying', 'Carrying'], ['blocking', 'Blocking'],
  ['tackling', 'Tackling'], ['coverage', 'Coverage'], ['passRush', 'Pass rush'], ['kicking', 'Kicking'],
];
const STATS: [string, string][] = [
  ['gamesPlayed', 'Games'], ['passCompletions', 'Completions'], ['passAttempts', 'Pass attempts'], ['passYards', 'Pass yards'], ['passTDs', 'Pass TD'],
  ['interceptions', 'Interceptions thrown'], ['rushAttempts', 'Carries'], ['rushYards', 'Rush yards'], ['rushTDs', 'Rush TD'],
  ['receptions', 'Receptions'], ['receivingYards', 'Receiving yards'], ['receivingTDs', 'Receiving TD'], ['fumbles', 'Fumbles'],
  ['tackles', 'Tackles'], ['tacklesForLoss', 'Tackles for loss'], ['sacks', 'Sacks'], ['defensiveINTs', 'Interceptions'],
  ['passDeflections', 'Passes defended'], ['forcedFumbles', 'Forced fumbles'], ['sacksAllowed', 'Sacks allowed'],
  ['fieldGoalsMade', 'Field goals made'], ['fieldGoalAttempts', 'Field goal attempts'], ['extraPointsMade', 'Extra points made'],
  ['puntAttempts', 'Punts'], ['puntYards', 'Punt yards'],
];

/** A rating's colour: BS Football's steps for a single rating. */
const tone = (v: number) => (v >= 80 ? 'green' : v >= 65 ? 'blue' : v >= 50 ? 'amber' : 'red');
const TEXT = { green: 'text-green-600', blue: 'text-blue-600', amber: 'text-amber-600', red: 'text-red-600' };
const BAR = { green: 'bg-green-500', blue: 'bg-blue-500', amber: 'bg-amber-500', red: 'bg-red-500' };

export default function PlayerPage() {
  const { id } = useParams<{ id: string }>();
  const index = useLeague();
  const player = index?.players.get(id);
  const scale = useMemo(() => (index ? ratingScale(index.league.players) : null), [index]);
  if (!index || !scale) return null;
  if (!player) return <p className="text-sm text-[var(--text-sec)]">That player is not in this league.</p>;
  const program = player.teamId ? index.programs.get(player.teamId) : undefined;
  const line = index.stats.get(player.id) as unknown as Record<string, number> | undefined;
  const ratings = player.ratings as unknown as Record<string, number>;
  const shown = STATS.filter(([key]) => line?.[key]);
  const standing = scale.of(player);
  const national = standing && standingLabel(standing);
  const position = player.subPosition ?? player.position;
  // The ratings that matter at his position come first: the ones he is best at.
  const shownRatings = RATINGS.filter(([key]) => ratings[key] !== undefined).sort((x, y) => ratings[y[0]] - ratings[x[0]]);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <nav aria-label="Breadcrumb" className="text-xs text-[var(--text-sec)]">
        <Link href="/league/roster" className="hover:text-[var(--text)]">Roster</Link> / <span className="text-[var(--text)]">{player.firstName} {player.lastName}</span>
      </nav>

      <Panel>
        <div className="flex items-start gap-4">
          <div className="flex shrink-0 flex-col items-center gap-1">
            {program ? <Badge program={program} size={56} /> : <div className="h-14 w-14 rounded-lg bg-[var(--surface-2)]" />}
            <span className="text-[10px] font-bold text-[var(--text-sec)]">{position}</span>
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-black leading-tight">{player.firstName} {player.lastName}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <Chip size="sm">{position}</Chip>
              <span className="text-[var(--text-sec)]">{classLabel(player.classYear)}</span>
              <span className="text-[var(--text-sec)]">{player.height}, {player.weight} lb</span>
              <span className="text-[var(--text-sec)]">from {player.homeState}</span>
              {program && <ProgramLink program={program} className="font-medium" />}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="font-bold text-amber-500" aria-label={`${player.stars}-star recruit`}>{'★'.repeat(player.stars)}</span>
              <span className="text-[var(--text-sec)]">{player.stars}-star recruit</span>
              <span className="text-amber-600">Potential: {player.potential}</span>
            </div>
            {(player.portal || player.transfer) && (
              <p className="mt-2 text-xs text-[var(--text-sec)]">
                {player.portal && <>In the transfer portal, leaving {index.programs.get(player.portal.from)?.school}. </>}
                {player.transfer && <>Transferred from {index.programs.get(player.transfer.from)?.school} after {player.transfer.season}.</>}
              </p>
            )}
          </div>
          <div className="shrink-0 text-right">
            <div className={`text-4xl font-black leading-none tabular-nums ${ovrTone(scale, player.ratings.overall).text}`}>{player.ratings.overall}</div>
            <div className="mt-1 text-xs text-[var(--text-sec)]">Overall</div>
          </div>
        </div>
        <p className="mt-3 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-sec)]">
          {player.real ? 'On the real roster' : 'Generated player'}. Ratings are made by the game, not taken from real life.
        </p>
      </Panel>

      {standing && (
        <Panel title="National standing">
          <p className="text-lg font-extrabold">{national ?? `No. ${standing.positionRank} ${player.position}`}</p>
          <p className="mt-1 text-xs text-[var(--text-sec)]">
            {national && <>No. {standing.positionRank} of {standing.positionCount.toLocaleString()} at {player.position}. </>}
            The best 1% of players are {scale.top1} or better; the best in the country is {scale.best}.
          </p>
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Panel title="Ratings">
          <dl className="space-y-1.5 text-sm">
            {shownRatings.map(([key, label]) => (
              <div key={key} className="flex items-center gap-3">
                <dt className="w-24 shrink-0 text-xs text-[var(--text-sec)]">{label}</dt>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]" aria-hidden="true">
                  <div className={`h-full rounded-full ${BAR[tone(ratings[key])]}`} style={{ width: `${Math.max(2, Math.min(100, ratings[key]))}%` }} />
                </div>
                <dd className={`w-7 shrink-0 text-right text-xs font-bold tabular-nums ${TEXT[tone(ratings[key])]}`}>{ratings[key]}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel title="Season Stats" action={<span className="text-xs text-[var(--text-sec)]">{index.league.meta.season}</span>}>
          {shown.length ? (
            <dl className="space-y-1 text-sm">
              {shown.map(([key, label]) => (
                <div key={key} className="flex justify-between border-t border-[var(--border)] pt-1 first:border-t-0 first:pt-0"><dt className="text-[var(--text-sec)]">{label}</dt><dd className="font-semibold tabular-nums">{line![key].toLocaleString()}</dd></div>
              ))}
            </dl>
          ) : <p className="text-sm text-[var(--text-sec)]">No stats this season.</p>}
        </Panel>
      </div>
    </div>
  );
}
