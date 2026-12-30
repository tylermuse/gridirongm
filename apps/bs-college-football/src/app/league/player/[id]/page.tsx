'use client';

import { classLabel } from '@/lib/league/types';
import { useParams } from 'next/navigation';
import { ProgramLink, border, card } from '@/components/league/parts';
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

export default function PlayerPage() {
  const { id } = useParams<{ id: string }>();
  const index = useLeague();
  const player = index?.players.get(id);
  if (!index) return null;
  if (!player) return <p className="text-sm text-[var(--text-sec)]">That player is not in this league.</p>;
  const program = player.teamId ? index.programs.get(player.teamId) : undefined;
  const line = index.stats.get(player.id) as unknown as Record<string, number> | undefined;
  const ratings = player.ratings as unknown as Record<string, number>;
  const shown = STATS.filter(([key]) => line?.[key]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold">{player.firstName} {player.lastName}</h1>
        <p className="text-sm text-[var(--text-sec)]">
          {player.subPosition ?? player.position} · {classLabel(player.classYear)} · {player.height}, {player.weight} lb · from {player.homeState}
          {program && <> · <ProgramLink program={program} /></>}
          {player.portal && <> · In the transfer portal, leaving {index.programs.get(player.portal.from)?.school}</>}
          {player.transfer && <> · Transferred from {index.programs.get(player.transfer.from)?.school} after {player.transfer.season}</>}
        </p>
        <p className="mt-1 text-sm text-[var(--text-sec)]">
          {player.stars}-star recruit · {player.real ? 'On the real roster' : 'Generated player'}. Ratings are made by the game, not taken from real life.
        </p>
      </div>
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[['OVR', player.ratings.overall], ['POT', player.potential]].map(([label, value]) => (
          <div key={label} className={`${card} p-3`} style={border}>
            <p className="text-xs font-semibold text-[var(--text-sec)]">{label}</p><p className="text-2xl font-extrabold">{value}</p>
          </div>
        ))}
      </section>
      <section>
        <h2 className="mb-2 text-sm font-bold">Ratings</h2>
        <dl className={`${card} grid grid-cols-2 gap-x-6 gap-y-1 p-4 text-sm sm:grid-cols-3`} style={border}>
          {RATINGS.map(([key, label]) => (
            <div key={key} className="flex justify-between"><dt className="text-[var(--text-sec)]">{label}</dt><dd className="font-semibold tabular-nums">{ratings[key]}</dd></div>
          ))}
        </dl>
      </section>
      <section>
        <h2 className="mb-2 text-sm font-bold">{index.league.meta.season} season</h2>
        {shown.length ? (
          <dl className={`${card} grid grid-cols-2 gap-x-6 gap-y-1 p-4 text-sm sm:grid-cols-3`} style={border}>
            {shown.map(([key, label]) => (
              <div key={key} className="flex justify-between"><dt className="text-[var(--text-sec)]">{label}</dt><dd className="font-semibold tabular-nums">{line![key]}</dd></div>
            ))}
          </dl>
        ) : <p className="text-sm text-[var(--text-sec)]">No stats yet this season.</p>}
      </section>
    </div>
  );
}
