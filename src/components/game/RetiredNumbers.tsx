'use client';

import type { Team } from '@/types';

type Retired = NonNullable<Team['retiredNumbers']>[number];

/** One retired number as a hanging banner in the team's colours. */
export function NumberBanner({ entry, team, raise = false }: { entry: Retired; team: Pick<Team, 'primaryColor' | 'secondaryColor'>; raise?: boolean }) {
  return (
    <div className={`flex w-[76px] shrink-0 flex-col items-center ${raise ? 'banner-raise' : ''}`}>
      <div className="h-1.5 w-full rounded-t bg-slate-400" />
      <div
        className="flex w-[68px] flex-col items-center px-1 pt-2 pb-4 text-white shadow-md"
        style={{
          background: team.primaryColor || '#1e3a8a',
          borderBottom: `4px solid ${team.secondaryColor || '#f59e0b'}`,
          clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 86%, 0 100%)',
        }}
      >
        <div className="text-3xl font-black leading-none tabular-nums">{entry.number}</div>
        <div className="mt-1 w-full truncate text-center text-[9px] font-bold uppercase tracking-wide opacity-90">
          {entry.playerName.split(' ').slice(1).join(' ') || entry.playerName}
        </div>
      </div>
    </div>
  );
}

/** A team's retired numbers in the order they went up. `raiseNumber` animates one of them going up. */
export function RetiredNumbersRow({ team, raiseNumber }: { team: Team; raiseNumber?: number }) {
  const retired = team.retiredNumbers ?? [];
  if (!retired.length) return null;
  return (
    <div className="flex flex-wrap justify-center gap-3">
      {retired.map(r => (
        <div key={`${r.number}-${r.playerId}`} title={`#${r.number} ${r.playerName}, retired ${r.season}`}>
          <NumberBanner entry={r} team={team} raise={r.number === raiseNumber} />
        </div>
      ))}
    </div>
  );
}
