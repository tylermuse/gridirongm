'use client';

import { staffOf } from '@/lib/league/coaches';
import { useParams } from 'next/navigation';
import { Badge, Chip, RosterTables, ScheduleList } from '@/components/league/parts';
import { recordText, useLeague } from '@/lib/store/leagueStore';

export default function ProgramPage() {
  const { id } = useParams<{ id: string }>();
  const index = useLeague();
  const program = index?.programs.get(id);
  if (!index) return null;
  if (!program) return <p className="text-sm text-[var(--text-sec)]">That program is not in this league.</p>;
  const s = index.standings.get(program.id);
  const head = index.league ? staffOf(index.league, program).HC : undefined;
  const mine = program.id === index.user.id;
  const played = (s?.wins ?? 0) + (s?.losses ?? 0);
  const tile = (value: number | string, label: string, tone = '') => (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-center">
      <div className={`text-2xl font-black tabular-nums ${tone}`}>{value}</div>
      <div className="text-xs text-[var(--text-sec)]">{label}</div>
    </div>
  );
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <Badge program={program} size={56} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-black leading-tight">{program.school} {program.nickname}</h1>
            {mine && <Chip tone="blue" size="sm">Your Team</Chip>}
          </div>
          <p className="text-sm text-[var(--text-sec)]">
            {program.conference} · {recordText(s)}{played ? ` (${((s?.wins ?? 0) / played).toFixed(3)})` : ''}{s ? ` · ${s.conferenceWins}-${s.conferenceLosses} in conference` : ''} · {program.state}
          </p>
          <p className="text-sm text-[var(--text-sec)]">
            Head coach: {mine ? 'you' : head ? `${head.name}, since ${head.since}${head.wins || head.losses ? ` (${head.wins ?? 0}-${head.losses ?? 0})` : ''}` : 'none'}
          </p>
        </div>
        <div className="text-right">
          <div className="text-xl font-black tabular-nums">{Math.round(program.prestige)}</div>
          <div className="text-xs text-[var(--text-sec)]">Prestige</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tile(s?.wins ?? 0, 'Wins', 'text-green-600')}
        {tile(s?.losses ?? 0, 'Losses', 'text-red-600')}
        {tile(s?.pointsFor ?? 0, 'Pts For')}
        {tile(s?.pointsAgainst ?? 0, 'Pts Against')}
      </div>
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
        <h2 className="mb-4 text-lg font-bold">Schedule</h2>
        <ScheduleList index={index} programId={program.id} />
      </section>
      <section>
        <h2 className="mb-3 text-lg font-bold">Roster</h2>
        <RosterTables index={index} program={program} />
      </section>
    </div>
  );
}
