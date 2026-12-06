'use client';

import { useMemo, useState } from 'react';
import {
  ROUND_OPTIONS,
  houseMock,
  prospectTier,
  recordLabel,
  slotsForRounds,
  teamDraftNeeds,
  type MockDraftData,
  type MockRounds,
  type MockTeam,
} from '@/lib/mockDraft/engine';
import { Tag, TeamBadge, TierPill, textOn } from '@/components/marketing/ToolUi';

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

  const picked = allTeams ? [] : eligibleSelected.map((tid) => data.teams.find((t) => t.tid === tid)).filter((t): t is MockTeam => !!t);
  const solo = picked.length === 1 ? picked[0] : undefined;
  const roundsLabel = `${rounds} ${rounds === 1 ? 'round' : 'rounds'}`;
  const start = () => onStart({ rounds, speed, userTids: allTeams ? allTids : eligibleSelected });

  return (
    <div>
      {notice && (
        <p role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {notice}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Team picker. No overflow-hidden: it would stop the phone Start bar sticking. */}
        <section className="rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-4 py-3 sm:px-5">
            <div>
              <h2 className="text-lg font-bold text-gray-900">Pick your team</h2>
              <p className="text-sm text-gray-500">One, several, or all 32. In draft order.</p>
            </div>
            <button
              type="button"
              aria-pressed={allTeams}
              onClick={() => {
                setAllTeams((on) => !on);
                setSelected([]);
              }}
              className={`rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors ${
                allTeams ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white text-gray-800 hover:border-blue-500'
              }`}
            >
              {allTeams ? 'All 32 ✓' : 'Draft for all 32'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 p-3 sm:grid-cols-3 sm:p-4 xl:grid-cols-4">
            {teamsInOrder.map((team) => {
              const picks = picksByTeam.get(team.tid) ?? [];
              const hasPick = picks.length > 0;
              const isSelected = allTeams ? hasPick : eligibleSelected.includes(team.tid);
              const color = team.colors[0] ?? '#334155';
              const extra = picks.length - MAX_PICKS_SHOWN;
              return (
                <button
                  key={team.tid}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={!hasPick}
                  onClick={() => toggleTeam(team.tid)}
                  className={`group relative overflow-hidden rounded-xl border text-left transition-shadow ${
                    isSelected ? 'border-blue-600 shadow-md ring-2 ring-blue-600' : 'border-gray-200 shadow-sm hover:shadow-md'
                  } ${hasPick ? '' : 'cursor-not-allowed opacity-45 grayscale'}`}
                >
                  <span className="flex items-center gap-2.5 px-3 py-2.5" style={{ backgroundColor: color, color: textOn(color) }}>
                    <TeamBadge team={{ abbrev: team.abbrev, colors: team.colors, logo: team.imgURL }} size="md" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold leading-tight">{team.name}</span>
                      <span className="block text-xs tabular-nums opacity-80">{recordLabel(team)}</span>
                    </span>
                    {isSelected && (
                      <span className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-blue-700 shadow-sm" aria-hidden="true">✓</span>
                    )}
                  </span>
                  <span className="flex min-h-9 flex-wrap items-center gap-1 bg-white px-3 py-2">
                    {hasPick ? (
                      <>
                        {picks.slice(0, MAX_PICKS_SHOWN).map((p) => (
                          <span key={p} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-bold tabular-nums text-slate-800">#{p}</span>
                        ))}
                        {extra > 0 && <span className="text-xs text-gray-500">+{extra} more</span>}
                      </>
                    ) : (
                      <span className="text-xs text-gray-500">{rounds === 1 ? 'No 1st-round pick' : 'No pick'}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Phones: the draft room sits below 32 teams, so keep Start within reach. */}
          {canStart && (
            <div className="sticky bottom-0 flex items-center gap-3 rounded-b-xl border-t border-gray-200 bg-white/95 py-2.5 pl-3 pr-32 backdrop-blur lg:hidden">
              <button type="button" onClick={start} className="shrink-0 whitespace-nowrap rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-blue-700">
                Start draft
              </button>
              <span className="min-w-0 truncate text-xs text-gray-600">
                {allTeams ? 'All 32' : picked.length === 1 ? picked[0].name : `${picked.length} teams`} · {roundsLabel}
              </span>
            </div>
          )}
        </section>

        {/* Draft room */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
            <DraftRoomHeader data={data} solo={solo} picked={picked} allTeams={allTeams} />

            <div className="space-y-4 px-4 py-4">
              {solo && <SoloBrief data={data} team={solo} picks={picksByTeam.get(solo.tid) ?? []} />}
              {!solo && picked.length > 1 && (
                <ul className="flex flex-wrap gap-1.5">
                  {picked.map((t) => (
                    <li key={t.tid} className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 py-0.5 pl-1 pr-2.5 text-xs font-semibold text-gray-800">
                      <TeamBadge team={{ abbrev: t.abbrev, colors: t.colors, logo: t.imgURL }} />
                      {t.abbrev}
                    </li>
                  ))}
                </ul>
              )}
              {!solo && picked.length <= 1 && <TopOfBoard data={data} />}

              <div className="flex flex-wrap gap-x-6 gap-y-3 border-t border-gray-200 pt-4">
                <Segmented
                  label="Rounds"
                  options={ROUND_OPTIONS.map((r) => ({ id: r, label: String(r) }))}
                  value={rounds}
                  onChange={setRounds}
                />
                <Segmented label="Speed" options={SPEEDS} value={speed} onChange={setSpeed} />
              </div>
            </div>

            <div className="border-t border-gray-200 bg-gray-50 px-4 py-4">
              <button
                type="button"
                disabled={!canStart}
                onClick={start}
                className="w-full rounded-lg bg-blue-600 px-4 py-3 text-base font-bold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-500 disabled:shadow-none"
              >
                Start draft
              </button>
              <p className="mt-2 text-center text-xs text-gray-500">
                {allTeams
                  ? `You make every pick · ${roundsLabel}`
                  : picked.length > 0
                    ? `${picked.length === 1 ? picked[0].name : `${picked.length} teams`} · ${roundsLabel} · the AI drafts for everyone else`
                    : 'Choose a team to start'}
              </p>
              <button
                type="button"
                onClick={() => onStart({ rounds, speed, userTids: [] })}
                className="mt-2 w-full rounded-lg px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              >
                Or watch the AI draft
              </button>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function DraftRoomHeader({ data, solo, picked, allTeams }: { data: MockDraftData; solo: MockTeam | undefined; picked: MockTeam[]; allTeams: boolean }) {
  if (solo) {
    const color = solo.colors[0] ?? '#334155';
    return (
      <div className="flex items-center gap-3 px-4 py-4" style={{ backgroundColor: color, color: textOn(color) }}>
        <TeamBadge team={{ abbrev: solo.abbrev, colors: solo.colors, logo: solo.imgURL }} size="lg" />
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider opacity-80">Your draft room</p>
          <h2 className="truncate text-xl font-bold leading-tight">{solo.region} {solo.name}</h2>
          <p className="text-xs tabular-nums opacity-80">{recordLabel(solo)}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="bg-slate-800 px-4 py-4 text-white">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Your draft room</p>
      <h2 className="text-xl font-bold leading-tight">
        {allTeams ? 'All 32 teams' : picked.length > 1 ? `${picked.length} teams` : `${data.draftYear} NFL Draft`}
      </h2>
      <p className="text-xs text-slate-300">
        {allTeams ? 'Every pick is yours' : picked.length > 1 ? 'You pick for each of them' : 'Pick a team to see its picks and needs'}
      </p>
    </div>
  );
}

/** One team selected: where it picks, what it needs, and who the AI would take. */
function SoloBrief({ data, team, picks }: { data: MockDraftData; team: MockTeam; picks: number[] }) {
  const needs = useMemo(() => teamDraftNeeds(data, team).slice(0, 4), [data, team]);
  // The same all-AI mock the team pages show: what the AI does with this team's first pick.
  const aiPick = useMemo(() => houseMock(data).picks.find((p) => p.slot.tid === team.tid), [data, team]);

  return (
    <>
      <div>
        <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Your picks</h3>
        <ul className="flex flex-wrap gap-1.5">
          {picks.map((p) => {
            const slot = data.order.find((o) => o.pick === p);
            return (
              <li key={p} className="rounded-lg border border-gray-200 px-2 py-1 text-xs tabular-nums text-gray-800">
                <span className="font-bold">Rd {slot?.round ?? '?'}</span> <span className="text-gray-500">#{p}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Biggest needs</h3>
        {needs.length === 0 ? (
          <p className="text-sm text-gray-600">No glaring holes. Take the best player available.</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {needs.map((need) => (
              <li key={need.pos} className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 px-2 py-1 text-xs text-red-900">
                <span className="font-bold">{need.pos}</span>
                {need.rank !== undefined && <span className="tabular-nums text-red-700">#{need.rank} of {data.teams.length}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {aiPick && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">The AI would take, at #{aiPick.slot.pick}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <Tag>{aiPick.prospect.pos}</Tag>
            <span className="font-bold text-gray-900">{aiPick.prospect.firstName} {aiPick.prospect.lastName}</span>
            <span className="text-gray-500">{aiPick.prospect.college}</span>
          </p>
          <p className="mt-1 text-xs text-gray-500">Think you can do better?</p>
        </div>
      )}
    </>
  );
}

/** Nothing chosen yet: the top of the board, so the panel is never empty. */
function TopOfBoard({ data }: { data: MockDraftData }) {
  const top = useMemo(() => [...data.prospects].sort((a, b) => a.rank - b.rank).slice(0, 5), [data]);
  return (
    <div>
      <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Top of the board</h3>
      <ol className="divide-y divide-gray-100">
        {top.map((p) => (
          <li key={p.pid} className="flex items-center gap-2 py-1.5 text-sm">
            <span className="w-4 shrink-0 text-right text-xs font-bold tabular-nums text-gray-400">{p.rank}</span>
            <Tag>{p.pos}</Tag>
            <span className="min-w-0 flex-1 truncate">
              <span className="font-semibold text-gray-900">{p.firstName} {p.lastName}</span>{' '}
              <span className="text-gray-500">{p.college}</span>
            </span>
            <TierPill tier={prospectTier(p.pot)} />
          </li>
        ))}
      </ol>
    </div>
  );
}
