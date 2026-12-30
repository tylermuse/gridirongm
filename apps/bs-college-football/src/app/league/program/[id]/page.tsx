'use client';

import { staffOf } from '@/lib/league/coaches';
import { useParams } from 'next/navigation';
import { Badge, RosterTables, ScheduleList } from '@/components/league/parts';
import { recordText, useLeague } from '@/lib/store/leagueStore';

export default function ProgramPage() {
  const { id } = useParams<{ id: string }>();
  const index = useLeague();
  const program = index?.programs.get(id);
  if (!index) return null;
  if (!program) return <p className="text-sm text-[var(--text-sec)]">That program is not in this league.</p>;
  const s = index.standings.get(program.id);
  const head = index.league ? staffOf(index.league, program).HC : undefined;
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Badge program={program} size={56} />
        <div>
          <h1 className="text-2xl font-black font-display tracking-tight leading-tight">{program.school} {program.nickname}</h1>
          <p className="text-sm text-[var(--text-sec)]">
            {recordText(s)}{s ? ` (${s.conferenceWins}-${s.conferenceLosses} in conference)` : ''} · {program.conference} · {program.state} · Prestige {program.prestige}
          </p>
          <p className="text-sm text-[var(--text-sec)]">
            Head coach: {program.id === index.user.id ? 'you' : head ? `${head.name}, since ${head.since}${head.wins || head.losses ? ` (${head.wins ?? 0}-${head.losses ?? 0})` : ''}` : 'none'}
          </p>
        </div>
      </div>
      <section>
        <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Schedule</h2>
        <ScheduleList index={index} programId={program.id} />
      </section>
      <section>
        <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Roster</h2>
        <RosterTables index={index} program={program} />
      </section>
    </div>
  );
}
