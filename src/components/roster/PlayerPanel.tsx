'use client';

import { useState } from 'react';
import type { Player } from '@/types';
import { potentialLabel } from '@/lib/engine/development';
import { schemeFitColor } from '@/lib/engine/coaching';
import { getSubPosition } from '@/types';
import { ArcPills } from '@/components/game/ArcPills';
import { fitWord, type RosterRow } from './RosterList';
import { acquiredText, contractSalaryLabel, cutCost, fullName, getGenericStat, money, moodWord, playHurt, ratingBg, ratingChange, ratingColor, signed } from './format';

export interface PanelAction { label: string; hint?: string; onClick: () => void }

const btn = 'min-h-11 sm:min-h-9 px-2 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-2)] disabled:opacity-40 disabled:pointer-events-none';

/** Everything you do to one player, next to the list. The full card is one press away. */
export function PlayerPanel({ row, where, moodReason, spots, backup, actions, primary, cut, mates, message, onPrev, onNext, place, onProfile, onToggleHurt, onClose, onPracticeSquad }: {
  row: RosterRow;
  /** "Starts at WR1", "Backup", "Practice squad". */
  where: string;
  moodReason: string;
  /** Spots he can take right now. */
  spots: { label: string; on: boolean; onClick: () => void }[];
  backup: { up?: () => void; down?: () => void } | null;
  actions: PanelAction[];
  primary?: PanelAction;
  cut?: { label: string; confirm: string; detail: string; onConfirm: () => void };
  mates: { title: string; list: { p: Player; spot: string; onClick: () => void }[] } | null;
  message: { text: string; bad: boolean; n: number } | null;
  onPrev?: () => void;
  onNext?: () => void;
  place: string;
  onProfile: () => void;
  onToggleHurt?: () => void;
  onClose?: () => void;
  onPracticeSquad: boolean;
}) {
  const { p } = row;
  // Keyed by player in the page, so moving to another player always disarms the cut.
  const [cutArmed, setCutArmed] = useState(false);
  const mood = moodWord(p);
  const hurt = playHurt(p);
  const change = ratingChange(p);
  const books = cutCost(p);
  const facts: { k: string; v: React.ReactNode; sub?: string }[] = [
    { k: 'Contract', v: <span className={p.contract.yearsLeft <= 1 ? 'text-amber-600' : ''}>{contractSalaryLabel(p.contract)}, {p.contract.yearsLeft} {p.contract.yearsLeft === 1 ? 'year' : 'years'} left</span> },
    { k: 'Potential', v: potentialLabel(p.potential, p.experience) },
    { k: 'Scheme fit', v: <span className={schemeFitColor(row.fit)}>{fitWord(row.fit)}{row.fit === 'great' ? ', +2 in games' : row.fit === 'poor' ? ', −1 in games' : ''}</span> },
    { k: 'Since last season', v: <span className={change > 0 ? 'text-green-600' : change < 0 ? 'text-red-600' : ''}>{change === 0 ? 'No change' : signed(change)}</span> },
    { k: 'Acquired', v: acquiredText(p) },
    onPracticeSquad
      ? { k: 'If cut', v: 'No cap change', sub: 'Off your cap already' }
      : { k: 'If cut', v: `Save ${money(books.save)}`, sub: books.dead > 0 ? `${money(books.dead)} dead cap` : 'No dead cap' },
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
        <span className={`w-[52px] h-[52px] shrink-0 rounded-xl flex items-center justify-center text-2xl font-bold tabular-nums ${ratingBg(p.ratings.overall)} ${ratingColor(p.ratings.overall)}`}>{p.ratings.overall}</span>
        <div className="min-w-0">
          <h3 className="text-lg font-bold leading-tight">{fullName(p)}</h3>
          <p className="text-xs text-[var(--text-sec)] mt-0.5">{getSubPosition(p)}, age {p.age}. {where}</p>
        </div>
      </div>

      {message && <p key={message.n} role={message.bad ? 'alert' : 'status'} className={`text-xs font-semibold rounded-lg px-3 py-2 ${message.bad ? 'animate-nudge bg-red-50 text-red-700' : 'bg-blue-50 text-blue-900 dark:bg-blue-950/40 dark:text-blue-100'}`}>{message.text}</p>}

      {p.injury && p.injury.weeksLeft > 0 && (
        <div className="rounded-lg bg-red-50 text-red-800 px-3 py-2 text-xs space-y-2">
          <p><strong>{p.injury.type}</strong>, {p.injury.weeksLeft} {p.injury.weeksLeft === 1 ? 'week' : 'weeks'} left.{p.playingThroughInjury ? ' Playing through it.' : row.starter ? ' The next healthy player starts in his place.' : ''}</p>
          {hurt && onToggleHurt && (
            <>
              <button onClick={onToggleHurt} className="min-h-11 sm:min-h-8 px-3 rounded-md border border-red-300 bg-white text-red-800 font-semibold">{p.playingThroughInjury ? 'Rest him' : 'Play through'}</button>
              <p>Plays at about {hurt.plays} OVR (−{hurt.penalty}), with a {hurt.reinjury}% chance per game of a worse injury.</p>
            </>
          )}
        </div>
      )}
      {row.tags.map(t => <p key={t.label} className="text-xs font-semibold rounded-lg px-3 py-2 bg-red-50 text-red-800">{t.label}. <span className="font-normal">{t.title}</span></p>)}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
        {facts.map(f => (
          <div key={f.k}>
            <dt className="text-xs text-[var(--text-sec)]">{f.k}</dt>
            <dd className="font-semibold">{f.v}{f.sub && <span className="block text-xs font-normal text-[var(--text-sec)]">{f.sub}</span>}</dd>
          </div>
        ))}
        <div className="col-span-2">
          <dt className="text-xs text-[var(--text-sec)]">Mood</dt>
          <dd className={`font-semibold ${mood.color}`}>{mood.label} <span className="text-xs font-normal text-[var(--text-sec)]">{moodReason}</span></dd>
        </div>
        {p.stats.gamesPlayed > 0 && (
          <div className="col-span-2">
            <dt className="text-xs text-[var(--text-sec)]">This season, {p.stats.gamesPlayed} {p.stats.gamesPlayed === 1 ? 'game' : 'games'}</dt>
            <dd className="font-semibold tabular-nums">{getGenericStat(p)}</dd>
          </div>
        )}
      </dl>
      {row.arcs.length > 0 && <ArcPills arcs={row.arcs} />}

      {spots.length > 0 && (
        <div role="group" aria-label="Start him at">
          <p className="text-xs text-[var(--text-sec)] mb-1.5">Start him at</p>
          <div className="flex gap-1.5">
            {spots.map(s => (
              <button key={s.label} aria-pressed={s.on} onClick={s.onClick} className={`flex-1 min-w-0 min-h-11 sm:min-h-9 rounded-lg border text-xs font-bold ${s.on ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900' : 'border-[var(--border)] hover:bg-[var(--surface-2)]'}`}>{s.label}</button>
            ))}
          </div>
        </div>
      )}
      {backup && (
        <div role="group" aria-label="Backup order">
          <p className="text-xs text-[var(--text-sec)] mb-1.5">Backup order</p>
          <div className="grid grid-cols-2 gap-1.5">
            <button className={btn} onClick={backup.up} disabled={!backup.up}>Move up</button>
            <button className={btn} onClick={backup.down} disabled={!backup.down}>Move down</button>
          </div>
        </div>
      )}

      {(primary || actions.length > 0 || cut) && (
        <div className="space-y-2">
          {primary && <button onClick={primary.onClick} title={primary.hint} className="w-full min-h-11 sm:min-h-10 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold">{primary.label}</button>}
          {actions.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              {actions.map(a => <button key={a.label} className={btn} onClick={a.onClick} title={a.hint}>{a.label}</button>)}
            </div>
          )}
          {cut && (cutArmed ? (
            <div className="rounded-lg border border-red-300 p-2.5 space-y-2">
              <p className="text-xs">{cut.detail}</p>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={cut.onConfirm} className="min-h-11 sm:min-h-9 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold">{cut.confirm}</button>
                <button onClick={() => setCutArmed(false)} className={btn}>Keep him</button>
              </div>
            </div>
          ) : (
            <button onClick={() => setCutArmed(true)} className="w-full min-h-11 sm:min-h-9 rounded-lg border border-red-300 text-red-600 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/40">{cut.label}</button>
          ))}
        </div>
      )}

      {mates && mates.list.length > 1 && (
        <div>
          <h4 className="text-xs font-bold mb-1">{mates.title}</h4>
          <ul>
            {mates.list.map(m => (
              <li key={m.p.id} className="border-t border-[var(--border)]">
                <button onClick={m.onClick} aria-current={m.p.id === p.id || undefined} className={`w-full min-h-11 sm:min-h-8 flex items-center gap-2 px-1.5 text-left text-xs ${m.p.id === p.id ? 'bg-blue-50 dark:bg-blue-950/40' : 'hover:bg-[var(--surface-2)]'}`}>
                  <span className="w-11 shrink-0 font-bold text-[var(--text-sec)]">{m.spot}</span>
                  <span className="flex-1 min-w-0 truncate">{fullName(m.p)}</span>
                  <span className="text-[var(--text-sec)]">{money(m.p.contract.salary)}, {m.p.contract.yearsLeft} yr</span>
                  <strong className="w-6 text-right tabular-nums">{m.p.ratings.overall}</strong>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <button onClick={onProfile} className="text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline min-h-11 sm:min-h-0">Full profile, ratings and history</button>
    </div>
  );
}
