'use client';

import type { BasketballPosition } from '@bs/sport-basketball';
import { ratingChipClass, potentialLabel } from '@/lib/ui/ratingColor';
import { fmtMoney } from '@/lib/dashboard/summary';
import { contractInfo } from './RosterCells';
import { changeClass } from './RosterList';
import { acquiredLabel, fitClass, fitText, fullName, ratingChange, releaseCost, signed, type RosterRow } from './rosterRow';

const btn = 'min-h-11 sm:min-h-9 px-2 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-2)] disabled:opacity-40 disabled:pointer-events-none';

/** Everything you do to one player, next to the list. The full card is one press away. */
export function PlayerPanel({ row: r, season, note, place, onPrev, onNext, onClose, spots, onMore, onFewer, onExtend, onTrade, onRelease, onTarget, onPlayThrough, onProfile }: {
  row: RosterRow;
  season: number;
  note: string | null;
  place: string;
  onPrev?: () => void;
  onNext?: () => void;
  onClose?: () => void;
  /** Empty on another team's roster. */
  spots: { label: BasketballPosition; on: boolean; onClick: () => void }[];
  onMore?: () => void;
  onFewer?: () => void;
  onExtend?: () => void;
  onTrade?: () => void;
  onRelease?: () => void;
  /** Another team's player: start a trade for him. */
  onTarget?: () => void;
  onPlayThrough?: () => void;
  onProfile: () => void;
}) {
  const { p } = r;
  const deal = contractInfo(p, season);
  const change = ratingChange(p);
  const cost = releaseCost(p, season);
  const pot = p.development.potential;
  const where = r.starter ? `starts at ${r.spot}` : r.spot === 'Out' ? 'out of the rotation' : `${r.spot} man`;
  const stats: [string, string][] = r.line
    ? [['Points', r.line.pts.toFixed(1)], ['Rebounds', r.line.reb.toFixed(1)], ['Assists', r.line.ast.toFixed(1)], ['PER', r.line.per.toFixed(1)]]
    : [];
  const facts: { k: string; v: React.ReactNode; cls?: string; sub?: string }[] = [
    { k: 'Contract', v: deal ? `${fmtMoney(deal.aav)}, ${deal.years} ${deal.years === 1 ? 'year' : 'years'} left` : 'None', cls: deal && deal.years <= 1 ? 'text-amber-600' : '' },
    { k: 'Minutes', v: r.min ? `About ${r.min} a game` : 'None' },
    { k: 'Potential', v: `${pot} ${potentialLabel(pot)}` },
    { k: 'Since last season', v: change === 0 ? 'No change' : signed(change), cls: change === 0 ? '' : changeClass(change) },
    ...(r.fit ? [{ k: 'Scheme fit', v: fitText(r.fit), cls: fitClass(r.fit) }] : []),
    { k: 'Acquired', v: acquiredLabel(p) },
    { k: 'If released', v: cost.owed > 0 ? `${fmtMoney(cost.owed)} dead cap` : 'No dead cap', sub: cost.owed > 0 && cost.years > 1 ? `over ${cost.years} seasons` : cost.saves > 0 ? `saves ${fmtMoney(cost.saves)} now` : undefined },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-xs text-[var(--text-sec)]">{place}</span>
        <button className={btn} onClick={onPrev} disabled={!onPrev}>Previous</button>
        <button className={btn} onClick={onNext} disabled={!onNext}>Next</button>
        {onClose && <button className="min-h-11 sm:min-h-9 px-3 rounded-lg bg-[var(--surface-2)] text-sm font-semibold" onClick={onClose}>Done</button>}
      </div>

      <div className="flex items-center gap-3">
        <span className={`w-[52px] h-[52px] shrink-0 rounded-xl flex items-center justify-center text-2xl font-bold tabular-nums ${ratingChipClass(p.ratings.overall)}`}>{p.ratings.overall}</span>
        <div className="min-w-0">
          <h3 className="text-lg font-bold leading-tight">{fullName(p)}</h3>
          <p className="text-xs text-[var(--text-sec)] mt-0.5">{p.sportData.position}, age {p.age}, {where}</p>
        </div>
      </div>

      {note && <p role="status" className="text-xs font-semibold rounded-lg px-3 py-2 bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))]">{note}</p>}

      {r.suspendedGames > 0 && <p className="text-xs rounded-lg px-3 py-2 bg-red-500/10 text-red-600 font-semibold">Suspended for {r.suspendedGames} more {r.suspendedGames === 1 ? 'game' : 'games'}.</p>}
      {r.injury && (
        <div className="rounded-lg px-3 py-2 bg-red-500/10 text-xs space-y-2">
          <p><strong className="text-red-600 capitalize">{r.injury.bodyPart}</strong> ({r.injury.severity.toLowerCase()}), {r.injury.daysLeft == null ? 'out for the season' : `back in ${r.injury.daysLeft} ${r.injury.daysLeft === 1 ? 'day' : 'days'}`}. He sits out until then{r.starter ? ' and the next man on your bench fills in' : ''}.</p>
          {onPlayThrough && (
            <>
              <button onClick={onPlayThrough} className="min-h-11 sm:min-h-8 px-3 rounded-md border border-red-500/40 bg-[var(--surface)] font-semibold">Play through it</button>
              <p>He returns at once, with a higher chance of getting hurt again for 10 days.</p>
            </>
          )}
        </div>
      )}
      {r.tradeRequest && <p className="text-xs rounded-lg px-3 py-2 bg-red-500/10"><strong className="text-red-600">{r.tradeRequest}.</strong> It clears when his mood improves or you trade him.</p>}
      {r.pending && <p className="text-xs rounded-lg px-3 py-2 bg-amber-500/15">His deal is up. Re-sign him before the season starts or he leaves.</p>}

      {stats.length > 0 && (
        <div className="rounded-lg bg-[var(--surface-2)]/60 px-3 py-2">
          <dl className="grid grid-cols-4 gap-2">
            {stats.map(([k, v]) => <div key={k} className="flex flex-col-reverse"><dt className="text-xs text-[var(--text-sec)]">{k}</dt><dd className="text-base font-bold tabular-nums">{v}</dd></div>)}
          </dl>
          {r.line!.from && <p className="text-xs text-[var(--text-sec)] mt-1">From {r.line!.from}. No games yet this season.</p>}
        </div>
      )}

      {spots.length > 0 && (
        <div role="group" aria-label="Start him at">
          <p className="text-xs text-[var(--text-sec)] mb-1.5">Start him at</p>
          <div className="flex gap-1.5">
            {spots.map(s => (
              <button key={s.label} aria-pressed={s.on} onClick={s.onClick} className={`flex-1 min-w-0 min-h-11 sm:min-h-9 rounded-lg border text-xs font-bold ${s.on ? 'bg-[var(--accent-alt)] border-[var(--accent-alt)] text-white' : `hover:bg-[var(--surface-2)] ${s.label === p.sportData.position ? 'border-[var(--text-sec)]' : 'border-[var(--border)]'}`}`}>{s.label}</button>
            ))}
          </div>
          <p className="text-xs text-[var(--text-sec)] mt-1.5">{r.starter ? 'Pick another spot to swap with the man there.' : 'The starter takes his place on the bench.'}</p>
        </div>
      )}
      {(onMore || onFewer) && (
        <div role="group" aria-label="Bench order" className="grid grid-cols-2 gap-1.5">
          <button className={btn} onClick={onMore} disabled={!onMore}>More minutes</button>
          <button className={btn} onClick={onFewer} disabled={!onFewer}>Fewer minutes</button>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
        {facts.map(f => (
          <div key={f.k}>
            <dt className="text-xs text-[var(--text-sec)]">{f.k}</dt>
            <dd className={`font-semibold ${f.cls ?? ''}`}>{f.v}{f.sub && <span className="block text-xs font-normal text-[var(--text-sec)]">{f.sub}</span>}</dd>
          </div>
        ))}
      </dl>

      {onTarget && <button onClick={onTarget} className="w-full min-h-11 sm:min-h-10 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-strong)] text-white text-sm font-semibold">Trade for this player</button>}
      {(onExtend || onTrade || onRelease) && (
        <div className="space-y-2">
          <button onClick={onExtend} className="w-full min-h-11 sm:min-h-10 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-strong)] text-white text-sm font-semibold">Extend Contract</button>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={onTrade} className={btn}>Add to Trade Block</button>
            <button onClick={onRelease} className="min-h-11 sm:min-h-9 px-2 rounded-lg border border-red-500/40 text-red-600 text-xs font-semibold hover:bg-red-500/10">Release Player</button>
          </div>
        </div>
      )}
      <div className="text-sm">
          <p className="text-xs text-[var(--text-sec)]">Mood</p>
          <p className="font-semibold" style={{ color: r.mood.color }}>{r.mood.label} <span className="text-xs font-normal text-[var(--text-sec)]">{r.mood.reason}</span></p>
          {r.factors.length > 0 && (
            <ul className="mt-1 text-xs">
              {r.factors.map(f => <li key={f.label}><span className={`font-bold ${f.positive ? 'text-green-600' : 'text-red-600'}`}>{f.positive ? '+' : '−'}</span> {f.label}</li>)}
            </ul>
          )}
      </div>
      <button onClick={onProfile} className="text-sm font-semibold text-[var(--accent)] hover:underline min-h-11 sm:min-h-0">Full profile, ratings and history</button>
    </div>
  );
}
