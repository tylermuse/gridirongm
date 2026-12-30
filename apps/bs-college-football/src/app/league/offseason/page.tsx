'use client';

import Link from 'next/link';
import { InjuryTag, border, card } from '@/components/league/parts';
import { coachOf } from '@/lib/league/coaches';
import { nextOffseasonLabel } from '@/lib/league/offseason';
import { classLabel, type CollegePlayer } from '@/lib/league/types';
import { useLeague } from '@/lib/store/leagueStore';

const REASON = { draft: 'Left for the pro draft', graduated: 'Out of eligibility or moved on', left: 'Left the sport' } as const;

/** What the offseason has done to your program so far: who left, who improved, who arrived. */
export default function OffseasonPage() {
  const index = useLeague();
  if (!index) return null;
  const { league, user } = index;
  const summary = league.meta.offseason;
  const job = coachOf(league);
  const moves = league.meta.carousel?.moves.filter(m => m.why !== 'you').length ?? 0;
  const next = nextOffseasonLabel(league.meta);
  const steps = ['Departures', 'Transfer portal', 'Player development', 'Signing day', 'New season'];
  const done = { offseason: 0, departures: 1, portal: league.meta.portal?.closed ? 2 : 1, development: 3, incoming: 4 }[league.meta.phase as string] ?? (summary ? 5 : 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black font-display tracking-tight leading-tight">Offseason</h1>
        <p className="mt-1 text-sm text-[var(--text-sec)]">
          After the national championship the offseason runs in five steps. The transfer portal is ten presses, one for each day. Press “Continue” at the top of the page to run the next one.
        </p>
        <ol className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
          {steps.map((step, i) => (
            <li key={step} className="rounded-full px-3 py-1.5" style={{ background: next && i === done ? 'var(--accent)' : 'var(--surface-2)', color: next && i === done ? '#fff' : i < done ? 'var(--text)' : 'var(--text-sec)' }}>
              {i < done ? '✓ ' : ''}{step}
            </li>
          ))}
        </ol>
      </div>

      {!summary && (
        <p className={`${card} px-4 py-4 text-sm text-[var(--text-sec)]`} style={border}>
          Nothing here yet. The offseason starts once this season has a national champion.
        </p>
      )}

      {summary && (
        <>
          {summary.prestige && (
            <p className={`${card} px-4 py-3 text-sm`} style={border}>
              {user.school}&rsquo;s prestige after the {summary.season} season: <strong>{summary.prestige.from}</strong> to <strong>{summary.prestige.to}</strong>. It follows results, by at most 3 a year.
            </p>
          )}
          {league.meta.phase === 'departures' && (
            <p className={`${card} px-4 py-3 text-sm`} style={job.fired ? { borderColor: 'var(--negative, #b91c1c)' } : border}>
              {job.fired ? 'You have been fired. ' : job.offers.length ? `${job.offers.length} school${job.offers.length === 1 ? ' has' : 's have'} offered you a job. ` : ''}
              {moves} head coaching job{moves === 1 ? '' : 's'} changed hands this winter, and you can replace coaches now.{' '}
              <Link href="/league/staff" className="font-semibold underline">Open your coaching staff</Link>
            </p>
          )}
          {league.meta.phase === 'departures' && (
            <p className={`${card} px-4 py-3 text-sm`} style={border}>
              Before the portal opens, your better players ask for NIL money. Your staff has paid the best first.{' '}
              <Link href="/league/nil" className="font-semibold underline">Decide who gets paid</Link>
            </p>
          )}
          {summary.portal && (
            <p className={`${card} px-4 py-3 text-sm`} style={border}>
              Transfer portal: <strong>{summary.portal.left.filter(m => m.to !== m.from).length}</strong> of your players went in and <strong>{summary.portal.joined.length}</strong> transferred in.{' '}
              <Link href="/league/portal" className="font-semibold underline">Open the portal</Link>
            </p>
          )}
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Left after {summary.season} <span className="font-normal text-[var(--text-sec)]">{summary.left.length}</span></h2>
            {summary.left.length ? (
              <ul className={`${card} divide-y text-sm`} style={border}>
                {summary.left.map((p, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2" style={border}>
                    <span className="font-semibold">{p.name}</span>
                    <span className="text-xs text-[var(--text-sec)]">{p.position} · {classLabel(p.classYear)} · {p.overall} OVR</span>
                    <span className="ml-auto text-xs text-[var(--text-sec)]">{REASON[p.reason]}{p.draftGrade !== undefined ? ` · draft grade ${p.draftGrade}` : ''}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-[var(--text-sec)]">Nobody.</p>}
          </section>

          {summary.developed.length > 0 && (
            <section>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Development <span className="font-normal text-[var(--text-sec)]">biggest changes first</span></h2>
              <ul className={`${card} divide-y text-sm`} style={border}>
                {summary.developed.map(d => {
                  const p = index.players.get(d.playerId);
                  if (!p) return null;
                  const change = d.to - d.from;
                  return (
                    <li key={d.playerId} className="flex items-baseline gap-2 px-3 py-2" style={border}>
                      <Link href={`/league/player/${p.id}`} className="min-w-0 truncate font-semibold hover:underline">{p.firstName} {p.lastName}</Link>
                      <span className="shrink-0 text-xs text-[var(--text-sec)]">{p.subPosition ?? p.position} · {classLabel(p.classYear)}</span>
                      <span className="ml-auto shrink-0 tabular-nums">{d.from} → <strong>{d.to}</strong></span>
                      <span className="w-8 shrink-0 text-right text-xs font-bold tabular-nums" style={{ color: change > 0 ? 'var(--green)' : change < 0 ? 'var(--red)' : 'var(--text-sec)' }}>
                        {change > 0 ? `+${change}` : change}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {summary.arrived.length > 0 && (
            <section>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Incoming freshmen <span className="font-normal text-[var(--text-sec)]">{summary.arrived.length}</span></h2>
              {summary.signing && (
                <p className="mb-2 text-sm">
                  Your class ranks <b>{summary.signing.classes.find(c => c.programId === index.user.id)?.rank}</b> of {summary.signing.classes.length}.{' '}
                  <Link href="/league/signing-day" className="font-semibold underline">Watch signing day</Link>
                </p>
              )}
              <ul className={`${card} divide-y text-sm`} style={border}>
                {summary.arrived.map(id => index.players.get(id)).filter((p): p is CollegePlayer => !!p).map(p => (
                  <li key={p.id} className="flex items-baseline gap-2 px-3 py-2" style={border}>
                    <Link href={`/league/player/${p.id}`} className="min-w-0 truncate font-semibold hover:underline">{p.firstName} {p.lastName}</Link>
                    <InjuryTag player={p} />
                    <span className="shrink-0 text-xs text-[var(--text-sec)]">{p.subPosition ?? p.position} · {p.stars}-star · from {p.homeState}</span>
                    <span className="ml-auto shrink-0 tabular-nums"><strong>{p.ratings.overall}</strong> <span className="text-xs text-[var(--text-sec)]">/ {p.potential}</span></span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-[var(--text-sec)]">Recruiting is not built yet, so each program is given freshmen to fill its open spots. OVR / potential.</p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
