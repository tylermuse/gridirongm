'use client';

import { useMemo, useState } from 'react';
import { Panel, ProgramLink, QuickNav, border } from '@/components/league/parts';
import { FIRE_AFTER, HIRES_PER_WINTER, candidatesFor, hireAssistant, staffView, takeJob } from '@/lib/league/coaches';
import type { CoachMove, LeaguePatch, StaffRole } from '@/lib/league/types';
import { useLeague, useLeagueStore } from '@/lib/store/leagueStore';

const btn = 'rounded-lg border border-transparent bg-[var(--surface-2)] px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--border)] disabled:opacity-40';
const SEAT = ['Safe', 'Warm', 'Hot'];
const SEAT_COLOR = ['text-green-600', 'text-amber-600', 'text-red-600'];
/** A role's coloured tag, as on BS Football's coach cards. */
const ROLE_TONE: Record<string, string> = {
  HC: 'bg-blue-600', OC: 'bg-green-600', DC: 'bg-red-600', QB: 'bg-purple-600', RB: 'bg-orange-500', WR: 'bg-sky-600', OL: 'bg-slate-600', DL: 'bg-rose-600', LB: 'bg-amber-600', DB: 'bg-teal-600',
};
/** A rating's colour: 50 is an ordinary coach. */
const tone = (rating: number) => (rating >= 75 ? 'text-green-600' : rating >= 60 ? 'text-blue-600' : rating >= 45 ? 'text-amber-600' : 'text-red-600');
const RoleTag = ({ role }: { role: string }) => <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold text-white ${ROLE_TONE[role] ?? 'bg-slate-600'}`}>{role}</span>;
const WHY: Record<CoachMove['why'], string> = { fired: 'fired', retired: 'retired', left: 'left for another job', you: '' };
const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`;

/** Your job as general manager, your coaches, and the winter's coaching changes. */
export default function StaffPage() {
  const index = useLeague();
  const commit = useLeagueStore(s => s.commit);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState<StaffRole | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const league = index?.league;
  const view = useMemo(() => (league ? staffView(league) : null), [league]);
  const candidates = useMemo(() => (league && replacing ? candidatesFor(league, replacing) : []), [league, replacing]);
  if (!index || !league || !view) return null;
  const school = (id: string) => index.programs.get(id)?.school ?? id;

  const run = async (result: { patch: LeaguePatch } | { error: string }) => {
    if ('error' in result) { setMessage(result.error); return; }
    setMessage(null); setBusy(true);
    try { await commit(result.patch); setReplacing(null); setConfirming(null); } catch { /* the store shows the message */ } finally { setBusy(false); }
  };
  const now = () => useLeagueStore.getState().league ?? league;

  const replaceBtn = (role: StaffRole) => view.open && (
    <button className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-600 transition-colors hover:bg-red-100 disabled:opacity-40"
      disabled={busy || view.hiresLeft === 0} onClick={() => setReplacing(replacing === role ? null : role)}>
      {replacing === role ? 'Cancel' : 'Replace'}
    </button>
  );
  const fact = (label: string, value: React.ReactNode) => <div><span className="mr-2 text-[var(--text-sec)]">{label}</span><span className="font-medium">{value}</span></div>;
  const top = view.rows.filter(r => r.role === 'HC' || r.role === 'OC' || r.role === 'DC');
  const isTop = (role: StaffRole | null) => role === 'HC' || role === 'OC' || role === 'DC';
  const assistants = view.rows.filter(r => !isTop(r.role));
  const candidateList = replacing && view.open && (
    <Panel title={`Candidates: ${view.rows.find(r => r.role === replacing)?.label ?? replacing}`}>
      <ul className="text-sm">
        {candidates.map((c, i) => (
          <li key={c.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--border)] py-2 first:border-t-0">
            <span className="font-semibold">{c.name}</span>
            <span className="text-xs text-[var(--text-sec)]">Age {c.age} · teaching {c.dev} · recruiting {c.rec}</span>
            <button className={`${btn} ml-auto`} style={border} disabled={busy} onClick={() => void run(hireAssistant(now(), replacing, i))}>Hire</button>
          </li>
        ))}
      </ul>
    </Panel>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <QuickNav current="/league/staff" />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-2xl font-black">Coaching Staff</h1>
          <div className="max-w-sm rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs">
            <div className="text-[9px] font-bold uppercase tracking-widest text-[var(--text-sec)]">The school expects</div>
            <div className="font-bold">{view.expects} wins</div>
            <div className="text-[var(--text-sec)]">of 12, from its prestige. Finish well under it {FIRE_AFTER} seasons running and you are fired.</div>
          </div>
        </div>
      </div>
      {message && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>}

      {view.fired && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-4">
          <h2 className="text-lg font-bold text-red-700">You have been fired</h2>
          <p className="mt-1 text-sm">
            {index.user.school} finished well under expectations {FIRE_AFTER} seasons running. Take one of the jobs below.
            If you press “Continue” without choosing, you take the first one.
          </p>
        </div>
      )}

      {/* Your own job: you are the general manager, not the head coach. */}
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <div className="text-xs text-[var(--text-sec)]">General Manager</div>
            <div className="mt-1 text-lg font-bold leading-tight">You</div>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {fact('Record here', `${view.record[0]}-${view.record[1]}`)}
            {fact('Tenure', `${view.seasons} season${view.seasons === 1 ? '' : 's'}`)}
            {fact('Last season', view.last === null ? 'None yet' : signed(view.last))}
            {fact('Bad seasons', `${view.seat} of ${FIRE_AFTER}`)}
          </div>
          <div className="text-right">
            <div className={`text-2xl font-black leading-none ${SEAT_COLOR[view.seat]}`}>{SEAT[view.seat]}</div>
            <div className="mt-0.5 text-[10px] uppercase text-[var(--text-sec)]">Job security</div>
          </div>
        </div>
        <p className="mt-3 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-sec)]">“Last season” is wins against what the school expected. It is your job on the line, not the head coach&apos;s: he stays until you replace him.</p>
      </Panel>

      {/* The head coach and the two coordinators: BS Football's three coach cards. */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {top.map(({ role, label, coach }) => (
          <Panel key={role}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-[var(--text-sec)]"><RoleTag role={role} /> {label}</div>
                <div className="mt-1 text-lg font-bold leading-tight">{coach.name}</div>
              </div>
              <div className="flex flex-col items-end gap-1">
                <div className={`text-2xl font-black leading-none tabular-nums ${tone(coach.dev)}`}>{coach.dev}</div>
                <div className="text-[10px] uppercase text-[var(--text-sec)]">Teaching</div>
                {replaceBtn(role)}
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {fact('Age', coach.age)}
              {fact('Since', coach.since)}
              {fact('Recruiting', <span className={tone(coach.rec)}>{coach.rec}</span>)}
              {role === 'HC' && fact('Record here', `${coach.wins ?? 0}-${coach.losses ?? 0}`)}
            </div>
          </Panel>
        ))}
      </div>
      {replacing && isTop(replacing) && candidateList}

      <Panel title="Position Coaches" action={<span className="text-xs text-[var(--text-sec)]">Teaching averages {view.teaching} (50 is ordinary)</span>}>
        <p className="mb-4 text-sm text-[var(--text-sec)]">
          Your coaches shape how fast your players improve. Your head coach and coordinators&apos; recruiting gives you {view.points} recruiting points a week.{' '}
          {view.open ? `You can make ${view.hiresLeft} more staff change${view.hiresLeft === 1 ? '' : 's'} this winter (${HIRES_PER_WINTER} a winter).` : 'You can replace coaches in the winter, after departures and before the portal opens.'}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {assistants.map(({ role, label, coach }) => (
            <div key={role} className="rounded-lg border border-[var(--border)] p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-[var(--text-sec)]"><RoleTag role={role} /> {label}</div>
                <div className={`text-xl font-black leading-none tabular-nums ${tone(coach.dev)}`}>{coach.dev}</div>
              </div>
              <div className="mt-1 font-bold">{coach.name}</div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-sec)]">
                <span>Age {coach.age} · Recruiting <span className={tone(coach.rec)}>{coach.rec}</span> · Since {coach.since}</span>
                {replaceBtn(role)}
              </div>
            </div>
          ))}
        </div>
      </Panel>
      {replacing && !isTop(replacing) && candidateList}

      {view.offers.length > 0 && (
        <Panel title={`Job offers (${view.offers.length})`}>
          <p className="mb-2 text-xs text-[var(--text-sec)]">These stand until the portal opens. Taking one is for good: you become that school&apos;s GM and get its roster, head coach and staff, recruiting class and NIL money.</p>
          <ul className="text-sm">
            {view.offers.map(({ program, expects }) => (
              <li key={program.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--border)] py-2 first:border-t-0">
                <ProgramLink program={program} className="font-semibold" />
                <span className="text-xs text-[var(--text-sec)]">{program.conference} · prestige {Math.round(program.prestige)} · expects {expects} wins</span>
                <span className="ml-auto">
                  {confirming === program.id
                    ? <button className={`${btn} !border-red-300 text-red-700`} disabled={busy} onClick={() => void run(takeJob(now(), program.id))}>Confirm: leave for {program.school}</button>
                    : <button className={btn} style={border} disabled={busy} onClick={() => setConfirming(program.id)}>Take the job</button>}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {view.jobs.length > 0 && (
        <Panel title="Your past jobs">
          <ul className="text-sm">
            {view.jobs.map(job => (
              <li key={`${job.programId}-${job.to}`} className="flex flex-wrap items-baseline gap-x-2 border-t border-[var(--border)] py-2 first:border-t-0">
                <span className="font-semibold">{school(job.programId)}</span>
                <span className="text-xs text-[var(--text-sec)]">{job.from === job.to ? job.to : `${job.from} to ${job.to}`}{job.fired ? ' · fired' : ''}</span>
                <span className="ml-auto tabular-nums">{job.wins}-{job.losses}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title={`Head coaching changes (${view.moves.length})`}>
        {view.moves.length ? (
          <ul className="text-sm">
            {view.moves.map(move => {
              const program = index.programs.get(move.programId);
              return (
                <li key={move.programId} className="border-t border-[var(--border)] py-2 first:border-t-0">
                  {program ? <ProgramLink program={program} className="font-semibold" /> : move.programId}
                  <span className="text-[var(--text-sec)]">
                    {move.record ? ` (${move.record[0]}-${move.record[1]})` : ''}: {move.out || 'The head coach'} {WHY[move.why]}. Hired {move.in}
                    {move.from ? `, ${move.fromRole === 'HC' ? 'head coach' : 'a coordinator'} at ${school(move.from)}` : ''}.
                  </span>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-[var(--text-sec)]">None yet. Schools make changes each winter, after the season.</p>}
      </Panel>
    </div>
  );
}
