'use client';

import { useMemo, useState } from 'react';
import { ProgramLink, border, card } from '@/components/league/parts';
import { FIRE_AFTER, HIRES_PER_WINTER, candidatesFor, hireAssistant, staffView, takeJob } from '@/lib/league/coaches';
import type { CoachMove, LeaguePatch, StaffRole } from '@/lib/league/types';
import { useLeague, useLeagueStore } from '@/lib/store/leagueStore';

const btn = 'rounded-lg border border-transparent bg-[var(--surface-2)] px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--border)] disabled:opacity-40';
const SEAT = ['Safe', 'Warm', 'Hot'];
const SEAT_COLOR = ['var(--positive, #15803d)', 'var(--text)', 'var(--negative, #b91c1c)'];
const WHY: Record<CoachMove['why'], string> = { fired: 'fired', retired: 'retired', left: 'left for another job', you: 'replaced' };
const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`;

/** Your job, your assistants, and the winter's coaching changes. */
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="mb-1 text-2xl font-black font-display tracking-tight leading-tight">Coaching staff</h1>
        <p className="text-sm text-[var(--text-sec)]">
          You are the head coach of {index.user.school}. Your assistants shape how fast your players improve and how many recruiting points you get each week.
        </p>
      </div>
      {message && <p role="alert" className="rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--negative, #b91c1c)', color: 'var(--negative, #b91c1c)' }}>{message}</p>}

      {view.fired && (
        <section className={`${card} p-4`} style={{ borderColor: 'var(--negative, #b91c1c)' }}>
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]" style={{ color: 'var(--negative, #b91c1c)' }}>You have been fired</h2>
          <p className="mt-1 text-sm">
            {index.user.school} finished well under expectations {FIRE_AFTER} seasons running. Take one of the jobs below.
            If you press “Continue” without choosing, you take the first one.
          </p>
        </section>
      )}

      <section className={`${card} grid gap-3 p-4 text-sm sm:grid-cols-4`} style={border}>
        <div><p className="text-xs text-[var(--text-sec)]">Record here</p><p className="text-lg font-extrabold tabular-nums">{view.record[0]}-{view.record[1]}</p><p className="text-xs text-[var(--text-sec)]">{view.seasons} season{view.seasons === 1 ? '' : 's'}</p></div>
        <div><p className="text-xs text-[var(--text-sec)]">The school expects</p><p className="text-lg font-extrabold tabular-nums">{view.expects} wins</p><p className="text-xs text-[var(--text-sec)]">of 12, from its prestige</p></div>
        <div><p className="text-xs text-[var(--text-sec)]">Last season</p><p className="text-lg font-extrabold tabular-nums">{view.last === null ? 'None yet' : signed(view.last)}</p><p className="text-xs text-[var(--text-sec)]">wins against expectations</p></div>
        <div><p className="text-xs text-[var(--text-sec)]">Job security</p><p className="text-lg font-extrabold" style={{ color: SEAT_COLOR[view.seat] }}>{SEAT[view.seat]}</p><p className="text-xs text-[var(--text-sec)]">{view.seat} of {FIRE_AFTER} bad seasons in a row</p></div>
      </section>

      {view.offers.length > 0 && (
        <section>
          <h2 className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Job offers <span className="font-normal text-[var(--text-sec)]">{view.offers.length}</span></h2>
          <p className="mb-2 text-xs text-[var(--text-sec)]">These stand until the portal opens. Taking one is for good: you get that school&apos;s roster, staff, recruiting class and NIL money, and {index.user.school} hires someone else.</p>
          <ul className={`${card} divide-y text-sm`} style={border}>
            {view.offers.map(({ program, expects }) => (
              <li key={program.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2" style={border}>
                <ProgramLink program={program} className="font-semibold" />
                <span className="text-xs text-[var(--text-sec)]">{program.conference} · prestige {Math.round(program.prestige)} · expects {expects} wins</span>
                <span className="ml-auto">
                  {confirming === program.id
                    ? <button className={btn} style={{ borderColor: 'var(--negative, #b91c1c)', color: 'var(--negative, #b91c1c)' }} disabled={busy} onClick={() => void run(takeJob(now(), program.id))}>Confirm: leave for {program.school}</button>
                    : <button className={btn} style={border} disabled={busy} onClick={() => setConfirming(program.id)}>Take the job</button>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Your assistants</h2>
        <p className="mb-2 text-xs text-[var(--text-sec)]">
          Teaching averages {view.teaching} (50 is ordinary). Your coordinators&apos; recruiting gives you {view.points} recruiting points a week.{' '}
          {view.open ? `You can make ${view.hiresLeft} more staff change${view.hiresLeft === 1 ? '' : 's'} this winter (${HIRES_PER_WINTER} a winter).` : 'You can replace assistants in the winter, after departures and before the portal opens.'}
        </p>
        <div className={`${card} overflow-x-auto`} style={border}>
          <table className="w-full text-sm">
            <thead><tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wider text-[var(--text-sec)]">
              <th className="px-3 py-2 font-bold">Job</th><th className="px-3 py-2 font-bold">Coach</th><th className="px-3 py-2 text-right font-bold">Age</th>
              <th className="px-3 py-2 text-right font-bold">Teaching</th><th className="px-3 py-2 text-right font-bold">Recruiting</th><th className="px-3 py-2 text-right font-bold">Since</th><th className="px-3 py-2" />
            </tr></thead>
            <tbody>
              {view.rows.map(({ role, label, coach }) => (
                <tr key={role} className="border-b last:border-0" style={border}>
                  <td className="px-3 py-2 text-[var(--text-sec)]">{label}</td>
                  <td className="px-3 py-2 font-semibold">{coach.name}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{coach.age}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{coach.dev}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{coach.rec}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{coach.since}</td>
                  <td className="px-3 py-2 text-right">{view.open && <button className={btn} style={border} disabled={busy || view.hiresLeft === 0} onClick={() => setReplacing(replacing === role ? null : role)}>{replacing === role ? 'Cancel' : 'Replace'}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {replacing && view.open && (
          <div className={`${card} mt-2 p-3`} style={border}>
            <p className="mb-2 text-sm font-semibold">Candidates</p>
            <ul className="divide-y text-sm">
              {candidates.map((c, i) => (
                <li key={c.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" style={border}>
                  <span className="font-semibold">{c.name}</span>
                  <span className="text-xs text-[var(--text-sec)]">Age {c.age} · teaching {c.dev} · recruiting {c.rec}</span>
                  <button className={`${btn} ml-auto`} style={border} disabled={busy} onClick={() => void run(hireAssistant(now(), replacing, i))}>Hire</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {view.jobs.length > 0 && (
        <section>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Your past jobs</h2>
          <ul className={`${card} divide-y text-sm`} style={border}>
            {view.jobs.map(job => (
              <li key={`${job.programId}-${job.to}`} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2" style={border}>
                <span className="font-semibold">{school(job.programId)}</span>
                <span className="text-xs text-[var(--text-sec)]">{job.from === job.to ? job.to : `${job.from} to ${job.to}`}{job.fired ? ' · fired' : ''}</span>
                <span className="ml-auto tabular-nums">{job.wins}-{job.losses}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Head coaching changes <span className="font-normal text-[var(--text-sec)]">{view.moves.length}</span></h2>
        {view.moves.length ? (
          <ul className={`${card} divide-y text-sm`} style={border}>
            {view.moves.map(move => {
              const program = index.programs.get(move.programId);
              return (
                <li key={move.programId} className="px-3 py-2" style={border}>
                  {program ? <ProgramLink program={program} className="font-semibold" /> : move.programId}
                  <span className="text-[var(--text-sec)]">
                    {move.record ? ` (${move.record[0]}-${move.record[1]})` : ''}: {move.out || 'The head coach'} {WHY[move.why]}. Hired {move.in}
                    {move.from ? `, ${move.fromRole === 'HC' ? 'head coach' : 'a coordinator'} at ${school(move.from)}` : ''}.
                  </span>
                </li>
              );
            })}
          </ul>
        ) : <p className={`${card} p-3 text-sm text-[var(--text-sec)]`} style={border}>None yet. Schools make changes each winter, after the season.</p>}
      </section>
    </div>
  );
}
