'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ProgramLink, border, card } from '@/components/league/parts';
import { PORTAL_DAYS, PORTAL_OFFER_MAX, portalAction, portalView, type PortalAction } from '@/lib/league/portal';
import { classLabel, type PortalMove } from '@/lib/league/types';
import { POSITIONS } from '@bs/sport-football/types';
import { useLeague, useLeagueStore } from '@/lib/store/leagueStore';

const btn = 'rounded-lg border border-transparent bg-[var(--surface-2)] px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--border)] disabled:opacity-40';
const WHY: Record<PortalMove['why'], string> = { 'playing time': 'Wants to play', 'bigger program': 'Wants a bigger program', unhappy: 'Unhappy', 'fresh start': 'Wants a fresh start', money: 'Was not paid', 'coaching change': 'New head coach' };
const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 10 > 3 || (n % 100 > 10 && n % 100 < 14) ? 0 : n % 10]}`;
const PAGE = 50;

/** The transfer portal: ten days after the season when players change schools. */
export default function PortalPage() {
  const index = useLeague();
  const commit = useLeagueStore(s => s.commit);
  const advance = useLeagueStore(s => s.advance);
  const simming = useLeagueStore(s => s.simming);
  const [position, setPosition] = useState('');
  const [only, setOnly] = useState<'all' | 'offered' | 'fits'>('all');
  const [shown, setShown] = useState(PAGE);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const league = index?.league;
  const view = useMemo(() => (league && league.meta.phase === 'portal' ? portalView(league) : null), [league]);
  if (!index || !league) return null;
  const me = index.user.id;
  const school = (id: string) => index.programs.get(id)?.school ?? id;
  const portal = league.meta.portal;
  const mine = league.meta.offseason?.portal;

  const act = async (action: PortalAction) => {
    const result = portalAction(useLeagueStore.getState().league ?? league, action);
    if ('error' in result) { setMessage(result.error); return; }
    setMessage(null); setBusy(true);
    try { await commit(result.patch); } catch { /* the store shows the message */ } finally { setBusy(false); }
  };
  const finish = async () => {
    for (let i = 0; i < PORTAL_DAYS; i++) {
      const now = useLeagueStore.getState().league;
      if (!now?.meta.portal || now.meta.portal.closed || now.meta.phase !== 'portal') break;
      await advance();
    }
  };
  const outcome = (move: PortalMove) => move.to === undefined ? 'Still in the portal' : move.to === null ? 'Left the game' : move.to === move.from ? 'Came back' : `Went to ${school(move.to)}`;

  const rows = (view?.rows ?? []).filter(row => (!position || row.player.position === position) && (only === 'all' || (only === 'offered' ? row.offered : row.depth <= 2 && row.player.portal!.from !== me)));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="mb-1 text-2xl font-black font-display tracking-tight leading-tight">Transfer Portal</h1>
        <p className="text-sm text-[var(--text-sec)]">
          For ten days after the season, players who want out can change schools. Unlike high school prospects, you can see exactly how good they are.
          Offer the ones you want; each picks the offer he likes best on the day he makes up his mind.
        </p>
      </div>

      {!portal && (
        <p className={`${card} p-4 text-sm`} style={border}>
          The portal is closed. It opens in the offseason, right after departures.
          {mine ? ' Last offseason is below.' : ''}
        </p>
      )}

      {portal && (
        <section className={`${card} p-4`} style={border}>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-2">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-extrabold">{portal.closed ? 'The window has closed' : portal.day === 0 ? 'The portal is open' : `Day ${portal.day} of ${PORTAL_DAYS}`}</h2>
              <p className="text-sm">
                {portal.entered.toLocaleString()} players entered. {portal.moved.toLocaleString()} have a new school
                {portal.closed ? `, ${portal.returned} went back to their old one and ${portal.leftSport} left the game.` : '.'}
              </p>
            </div>
            {view?.open && (
              <button className="w-full rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-2)] disabled:opacity-40 sm:w-auto" style={border} disabled={simming || busy} onClick={() => void finish()}>
                {simming ? 'Working…' : 'Sim to the end of the window'}
              </button>
            )}
          </div>
          {view?.open && (
            <p className="mt-2 text-sm text-[var(--text-sec)]">
              You have <b className="text-[var(--text)]">{view.spots}</b> open {view.spots === 1 ? 'spot' : 'spots'}: {view.roster} on the roster and {view.commits} recruits committed, of 85.
              {' '}Portal money left: <b className="text-[var(--text)]">${view.money.toLocaleString()}K</b>. Offers out: {view.offersOut} of {PORTAL_OFFER_MAX}.
              {view.needs.length > 0 && <> Short at {view.needs.map(n => `${n.position} (${n.short})`).join(', ')}.</>}
            </p>
          )}
        </section>
      )}

      {mine && (mine.left.length > 0 || mine.joined.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Left your program <span className="font-normal text-[var(--text-sec)]">{mine.left.length}</span></h2>
            {mine.left.length ? (
              <ul className={`${card} divide-y text-sm`} style={border}>
                {mine.left.map(move => (
                  <li key={move.playerId} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2" style={border}>
                    <span className="font-semibold">{move.name}</span>
                    <span className="text-xs text-[var(--text-sec)]">{move.position} · {move.overall} OVR · {WHY[move.why]}</span>
                    <span className="ml-auto text-xs" style={{ color: move.to === move.from ? 'var(--positive, #15803d)' : 'var(--text-sec)' }}>{outcome(move)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className={`${card} p-3 text-sm text-[var(--text-sec)]`} style={border}>Nobody.</p>}
          </section>
          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Transferred in <span className="font-normal text-[var(--text-sec)]">{mine.joined.length}</span></h2>
            {mine.joined.length ? (
              <ul className={`${card} divide-y text-sm`} style={border}>
                {mine.joined.map(id => index.players.get(id)).filter(p => !!p).map(p => (
                  <li key={p!.id} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2" style={border}>
                    <Link href={`/league/player/${p!.id}`} className="font-semibold hover:underline">{p!.firstName} {p!.lastName}</Link>
                    <span className="text-xs text-[var(--text-sec)]">{p!.subPosition ?? p!.position} · {classLabel(p!.classYear)}{p!.transfer ? ` · from ${school(p!.transfer.from)}` : ''}</span>
                    <span className="ml-auto tabular-nums"><strong>{p!.ratings.overall}</strong> <span className="text-xs text-[var(--text-sec)]">/ {p!.potential}</span></span>
                  </li>
                ))}
              </ul>
            ) : <p className={`${card} p-3 text-sm text-[var(--text-sec)]`} style={border}>Nobody yet.</p>}
          </section>
        </div>
      )}

      {view && view.rows.length > 0 && (
        <section>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">In the portal <span className="font-normal text-[var(--text-sec)]">{rows.length}</span></h2>
            <select aria-label="Position" className="ml-auto rounded-lg border bg-[var(--surface)] px-2 py-1.5 text-sm" style={border} value={position} onChange={e => { setPosition(e.target.value); setShown(PAGE); }}>
              <option value="">All positions</option>
              {POSITIONS.map(pos => <option key={pos} value={pos}>{pos}</option>)}
            </select>
            <select aria-label="Show" className="rounded-lg border bg-[var(--surface)] px-2 py-1.5 text-sm" style={border} value={only} onChange={e => { setOnly(e.target.value as typeof only); setShown(PAGE); }}>
              <option value="all">Everyone</option>
              <option value="fits">Would make your two-deep</option>
              <option value="offered">You have offered</option>
            </select>
          </div>
          {message && <p role="alert" className="mb-2 rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--negative, #b91c1c)', color: 'var(--negative, #b91c1c)' }}>{message}</p>}
          <div className={`${card} overflow-x-auto`} style={border}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wider text-[var(--text-sec)]">
                  <th className="px-3 py-2 font-bold">Player</th>
                  <th className="whitespace-nowrap px-3 py-2 text-right font-bold">OVR / POT</th>
                  <th className="px-3 py-2 font-bold">Leaving</th>
                  <th className="px-3 py-2 text-right font-bold">Cost</th>
                  <th className="px-3 py-2 text-right font-bold">Likes you</th>
                  <th className="px-3 py-2 font-bold">With you</th>
                  <th className="px-3 py-2 font-bold">Offers</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, shown).map(row => {
                  const p = row.player, from = index.programs.get(p.portal!.from);
                  const own = p.portal!.from === me;
                  return (
                    <tr key={p.id} className="border-t align-top" style={{ ...border, background: row.offered ? 'var(--surface-2)' : undefined }}>
                      <td className="px-3 py-2">
                        <Link href={`/league/player/${p.id}`} className="font-semibold hover:underline">{p.firstName} {p.lastName}</Link>
                        <div className="text-xs text-[var(--text-sec)]">{p.subPosition ?? p.position} · {classLabel(p.classYear)} · {p.homeState}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums"><strong>{p.ratings.overall}</strong> <span className="text-xs text-[var(--text-sec)]">/ {p.potential}</span></td>
                      <td className="px-3 py-2">{from ? <ProgramLink program={from} /> : p.portal!.from}<div className="text-xs text-[var(--text-sec)]">{WHY[p.portal!.why]}</div></td>
                      <td className="px-3 py-2 text-right tabular-nums" style={{ color: !own && row.price > view.money ? 'var(--negative, #b91c1c)' : undefined }}>{row.price ? `$${row.price.toLocaleString()}K` : 'Free'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{own ? '' : row.appeal}</td>
                      <td className="px-3 py-2 text-xs">{own ? 'Your player' : row.depth === 1 ? 'Starter' : `${ordinal(row.depth)} at ${p.position}`}</td>
                      <td className="px-3 py-2 text-xs">
                        {row.offers === 0 ? 'None yet' : row.offered
                          ? (row.place === 1 ? `You lead ${row.offers}` : `You are ${ordinal(row.place)} of ${row.offers}, behind ${school(row.leaderId!)}`)
                          : `${row.offers}, led by ${school(row.leaderId!)}`}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {view.open && !own && (row.offered
                          ? <button className={btn} style={border} disabled={busy || simming} onClick={() => void act({ type: 'withdraw', playerId: p.id })}>Withdraw</button>
                          : <button className={btn} style={border} disabled={busy || simming} onClick={() => void act({ type: 'offer', playerId: p.id })}>Offer a spot</button>)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length > shown && <button className={`${btn} mt-3`} style={border} onClick={() => setShown(shown + PAGE)}>Show {PAGE} more</button>}
        </section>
      )}

      {portal && portal.news.length > 0 && (
        <section>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Biggest moves</h2>
          <ul className={`${card} divide-y text-sm`} style={border}>
            {portal.news.slice(0, 25).map(move => (
              <li key={move.playerId} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2" style={border}>
                <span className="font-semibold">{move.name}</span>
                <span className="text-xs text-[var(--text-sec)]">{move.position} · {move.overall} OVR</span>
                <span style={{ color: move.to === me ? 'var(--positive, #15803d)' : move.from === me ? 'var(--negative, #b91c1c)' : undefined }}>{school(move.from)} to <b>{school(move.to!)}</b></span>
                <span className="ml-auto text-xs text-[var(--text-sec)]">Day {move.day}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
