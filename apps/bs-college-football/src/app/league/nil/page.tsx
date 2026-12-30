'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { QuickNav, border, card } from '@/components/league/parts';
import { SPLIT_STEP, nilAction, nilView, type NilAction } from '@/lib/league/nil';
import { classLabel, type NilSplit } from '@/lib/league/types';
import { useLeague, useLeagueStore } from '@/lib/store/leagueStore';

const btn = 'rounded-lg border border-transparent bg-[var(--surface-2)] px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--border)] disabled:opacity-40';
const money = (k: number) => (k >= 1000 ? `$${(k / 1000).toFixed(k % 1000 ? 1 : 0)}M` : `$${k.toLocaleString()}K`);
const POTS: { key: keyof NilSplit; label: string; what: string }[] = [
  { key: 'retain', label: 'Keeping players', what: 'Pays your better players when they ask each winter.' },
  { key: 'portal', label: 'Transfer portal', what: 'Pays for the transfers you bring in.' },
  { key: 'recruits', label: 'Recruits', what: 'Backs the NIL offers on your recruiting board.' },
];

/** One NIL budget a year, split three ways: keeping players, the portal, recruits. */
export default function NilPage() {
  const index = useLeague();
  const commit = useLeagueStore(s => s.commit);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const league = index?.league;
  const view = useMemo(() => (league ? nilView(league) : null), [league]);
  if (!index || !league || !view) return null;

  const act = async (action: NilAction) => {
    const result = nilAction(useLeagueStore.getState().league ?? league, action);
    if ('error' in result) { setMessage(result.error); return; }
    setMessage(null); setBusy(true);
    try { await commit(result.patch); } catch { /* the store shows the message */ } finally { setBusy(false); }
  };
  /** Move one step from one pot to another. */
  const shift = (from: keyof NilSplit, to: keyof NilSplit) => act({ type: 'split', split: { ...view.split, [from]: view.split[from] - SPLIT_STEP, [to]: view.split[to] + SPLIT_STEP } });
  const left = view.pots.retain - view.retainSpent;
  const unpaid = view.asks.filter(row => !row.paid);

  return (
    <div className="space-y-6">
      <div>
        <QuickNav current="/league/nil" />
        <h1 className="mb-1 text-2xl font-black font-display tracking-tight leading-tight">NIL Money</h1>
        <p className="text-sm text-[var(--text-sec)]">
          {index.user.school} has <b className="text-[var(--text)]">{money(view.total)}</b> a year, set by the program&apos;s prestige. You split it three ways.
          Nothing carries over to next year, and no deal lasts longer than a season.
        </p>
      </div>
      {message && <p role="alert" className="rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--negative, #b91c1c)', color: 'var(--negative, #b91c1c)' }}>{message}</p>}

      <section>
        <h2 className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">This year&apos;s split</h2>
        <p className="mb-2 text-xs text-[var(--text-sec)]">
          {view.splitOpen ? 'You can change the split until week 1. Each press moves 5% from the next pot down the list (the last takes from the first).' : 'The split is set for the year. You can change it before week 1 of next season.'}
        </p>
        <ul className={`${card} divide-y`} style={border}>
          {POTS.map((pot, i) => {
            const other = POTS[(i + 1) % POTS.length].key;
            return (
              <li key={pot.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-3" style={border}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{pot.label} <span className="font-normal text-[var(--text-sec)]">{view.split[pot.key]}%</span></p>
                  <p className="text-xs text-[var(--text-sec)]">{pot.what}</p>
                </div>
                <span className="text-lg font-extrabold tabular-nums">{money(view.pots[pot.key])}</span>
                {view.splitOpen && (
                  <span className="flex gap-1">
                    <button aria-label={`Less for ${pot.label}`} className={btn} style={border} disabled={busy || view.split[pot.key] < SPLIT_STEP} onClick={() => void shift(pot.key, other)}>−5%</button>
                    <button aria-label={`More for ${pot.label}`} className={btn} style={border} disabled={busy || view.split[other] < SPLIT_STEP} onClick={() => void shift(other, pot.key)}>+5%</button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {view.retentionOpen ? (
        <section>
          <h2 className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Players asking for money <span className="font-normal text-[var(--text-sec)]">{view.asks.length}</span></h2>
          <p className="mb-2 text-sm">
            <b>{money(Math.max(0, left))}</b> left of {money(view.pots.retain)}.{' '}
            {unpaid.length ? `${unpaid.length} not paid. A player you turn down is more likely to enter the portal when it opens.` : 'Everyone who asked is paid.'}
          </p>
          {view.asks.length ? (
            <ul className={`${card} divide-y text-sm`} style={border}>
              {view.asks.map(({ player: p, ask, paid }) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2" style={border}>
                  <Link href={`/league/player/${p.id}`} className="font-semibold hover:underline">{p.firstName} {p.lastName}</Link>
                  <span className="text-xs text-[var(--text-sec)]">{p.subPosition ?? p.position} · {classLabel(p.classYear)} · {p.ratings.overall} OVR</span>
                  <span className="ml-auto tabular-nums">{money(ask)}</span>
                  <span className="w-16 text-xs font-semibold" style={{ color: paid ? 'var(--positive, #15803d)' : 'var(--negative, #b91c1c)' }}>{paid ? 'Paid' : 'Not paid'}</span>
                  {paid
                    ? <button className={btn} style={border} disabled={busy} onClick={() => void act({ type: 'drop', playerId: p.id })}>Stop paying</button>
                    : <button className={btn} style={border} disabled={busy || ask > left} onClick={() => void act({ type: 'pay', playerId: p.id })}>Pay him</button>}
                </li>
              ))}
            </ul>
          ) : <p className={`${card} p-3 text-sm text-[var(--text-sec)]`} style={border}>Nobody on your roster is good enough to ask yet. Players rated 66 or better do.</p>}
        </section>
      ) : (
        <section>
          <h2 className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Being paid this season <span className="font-normal text-[var(--text-sec)]">{view.paid.length}</span></h2>
          <p className="mb-2 text-xs text-[var(--text-sec)]">Players ask again each winter, after departures and before the portal opens. That is when you decide who to pay.</p>
          {view.paid.length ? (
            <ul className={`${card} divide-y text-sm`} style={border}>
              {view.paid.map(p => (
                <li key={p.id} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2" style={border}>
                  <Link href={`/league/player/${p.id}`} className="font-semibold hover:underline">{p.firstName} {p.lastName}</Link>
                  <span className="text-xs text-[var(--text-sec)]">{p.subPosition ?? p.position} · {classLabel(p.classYear)} · {p.ratings.overall} OVR{p.transfer ? ' · transfer' : ''}</span>
                  <span className="ml-auto tabular-nums">{money(p.nil ?? 0)}</span>
                </li>
              ))}
            </ul>
          ) : <p className={`${card} p-3 text-sm text-[var(--text-sec)]`} style={border}>Nobody yet. The first asks come after this season.</p>}
        </section>
      )}
    </div>
  );
}
