'use client';

import { useMemo, useState } from 'react';
import {
  ROUND_OPTIONS,
  recordLabel,
  slotsForRounds,
  type MockDraftData,
  type MockRounds,
} from '@/lib/mockDraft/engine';
import { Button } from '@/components/ui/Button';
import { TeamLogo } from '@/components/ui/TeamLogo';

export type Speed = 'instant' | 'fast' | 'slow';

const SPEEDS: { id: Speed; label: string }[] = [
  { id: 'instant', label: 'Instant' },
  { id: 'fast', label: 'Fast' },
  { id: 'slow', label: 'Slow' },
];

const MAX_PICKS_SHOWN = 3;

function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</div>
      <div className="inline-flex rounded-lg bg-gray-100 p-1">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={option.id === value}
            onClick={() => onChange(option.id)}
            className={`px-4 py-1.5 text-sm font-semibold rounded-md transition-colors ${
              option.id === value ? 'bg-white text-gray-900 shadow-sm ring-1 ring-black/5' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SetupScreen({
  data,
  notice,
  initialRounds,
  initialUserTids,
  initialSpeed,
  onStart,
}: {
  data: MockDraftData;
  notice: string | null;
  initialRounds: MockRounds;
  initialUserTids: number[];
  initialSpeed: Speed;
  onStart: (settings: { rounds: MockRounds; userTids: number[]; speed: Speed }) => void;
}) {
  const allTids = useMemo(() => data.teams.map((t) => t.tid), [data]);
  const startedWithAll = initialUserTids.length === allTids.length;

  const [rounds, setRounds] = useState<MockRounds>(initialRounds);
  const [speed, setSpeed] = useState<Speed>(initialSpeed);
  const [allTeams, setAllTeams] = useState(startedWithAll);
  const [selected, setSelected] = useState<number[]>(startedWithAll ? [] : initialUserTids);

  /** Each team's picks in the chosen rounds. A team can have none: its pick may have been traded. */
  const picksByTeam = useMemo(() => {
    const map = new Map<number, number[]>(allTids.map((tid) => [tid, []]));
    for (const slot of slotsForRounds(data, rounds)) map.get(slot.tid)?.push(slot.pick);
    return map;
  }, [data, rounds, allTids]);

  const teamsInOrder = useMemo(() => {
    const firstPick = (tid: number) => picksByTeam.get(tid)?.[0] ?? Infinity;
    return [...data.teams].sort((a, b) => firstPick(a.tid) - firstPick(b.tid));
  }, [data, picksByTeam]);

  // Dropping to fewer rounds can leave a selected team with nothing to draft.
  const eligibleSelected = selected.filter((tid) => (picksByTeam.get(tid)?.length ?? 0) > 0);
  const canStart = allTeams || eligibleSelected.length > 0;

  function toggleTeam(tid: number) {
    setAllTeams(false);
    setSelected((current) => (current.includes(tid) ? current.filter((t) => t !== tid) : [...current, tid]));
  }

  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      {notice && (
        <p role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:px-5">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap items-end gap-x-8 gap-y-3 border-b border-gray-200 px-4 py-4 sm:px-5">
        <Segmented
          label="Rounds"
          options={ROUND_OPTIONS.map((r) => ({ id: r, label: String(r) }))}
          value={rounds}
          onChange={setRounds}
        />
        <Segmented label="Speed" options={SPEEDS} value={speed} onChange={setSpeed} />
      </div>

      <div className="px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Pick your team</h2>
            <p className="text-sm text-gray-500">One, several, or all 32. Listed in draft order.</p>
          </div>
          <button
            type="button"
            aria-pressed={allTeams}
            onClick={() => {
              setAllTeams((on) => !on);
              setSelected([]);
            }}
            className={`px-3 py-1.5 text-sm font-semibold rounded-lg border transition-colors ${
              allTeams
                ? 'bg-blue-600 border-blue-600 text-white'
                : 'bg-white border-gray-300 text-gray-800 hover:border-blue-500'
            }`}
          >
            {allTeams ? 'All 32 ✓' : 'All 32'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
          {teamsInOrder.map((team) => {
            const picks = picksByTeam.get(team.tid) ?? [];
            const hasPick = picks.length > 0;
            const isSelected = allTeams ? hasPick : eligibleSelected.includes(team.tid);
            const shown = picks.slice(0, MAX_PICKS_SHOWN).map((p) => `#${p}`).join(', ');
            const extra = picks.length - MAX_PICKS_SHOWN;
            return (
              <button
                key={team.tid}
                type="button"
                aria-pressed={isSelected}
                disabled={!hasPick}
                onClick={() => toggleTeam(team.tid)}
                className={`relative flex items-center gap-2.5 overflow-hidden rounded-lg border py-2 pl-3.5 pr-2 text-left transition-colors ${
                  isSelected
                    ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600'
                    : 'border-gray-200 bg-white hover:border-blue-400 hover:bg-gray-50'
                } ${hasPick ? '' : 'opacity-50 cursor-not-allowed'}`}
              >
                <span className="absolute inset-y-0 left-0 w-1.5" style={{ backgroundColor: team.colors[0] }} aria-hidden="true" />
                <TeamLogo abbreviation={team.abbrev} primaryColor={team.colors[0]} secondaryColor={team.colors[1]} logoUrl={team.imgURL || undefined} logoOnWhite size="md" />
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-gray-900 truncate">
                    {team.abbrev} <span className="font-normal text-gray-500">{recordLabel(team)}</span>
                  </span>
                  <span className="block text-xs text-gray-500 truncate tabular-nums">
                    {hasPick ? `${shown}${extra > 0 ? ` +${extra}` : ''}` : rounds === 1 ? 'No 1st-round pick' : 'No pick'}
                  </span>
                </span>
                {isSelected && <span className="ml-auto text-sm font-bold text-blue-700" aria-hidden="true">✓</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-gray-200 bg-gray-50 px-4 py-3 sm:px-5">
        <Button
          size="lg"
          disabled={!canStart}
          onClick={() => onStart({ rounds, speed, userTids: allTeams ? allTids : eligibleSelected })}
        >
          Start draft
        </Button>
        <Button variant="ghost" onClick={() => onStart({ rounds, speed, userTids: [] })}>
          Or watch the AI draft
        </Button>
        <span className="ml-auto text-sm text-gray-500">
          {allTeams
            ? `Drafting for all 32 teams · ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`
            : eligibleSelected.length > 0
              ? `Drafting for ${eligibleSelected.length} ${eligibleSelected.length === 1 ? 'team' : 'teams'} · ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`
              : 'Choose a team to start'}
        </span>
      </div>
    </div>
  );
}
