'use client';

import { useState } from 'react';
import { BOOTH_HOSTS, type BoothAdvice, type BoothHost, type BoothRecord, type BoothTake } from '@/lib/engine/boothAdvice';

/** What the play-call menus need to show the booth. Built by the game page. */
export interface BoothProps {
  /** Computed only when the panel is open */
  getAdvice: () => BoothAdvice;
  record: BoothRecord;
  /** The verdict on the last advice the user took, shown until the next one */
  lastVerdict?: { host: BoothHost; right: boolean; side: 'offense' | 'defense' | 'special'; agreed?: boolean } | null;
  /** The user took this host's call (the menu makes the call right after) */
  onFollow: (take: BoothTake, agreed: boolean) => void;
  /** The panel was opened (telemetry) */
  onAsk?: () => void;
}

const OPEN_KEY = 'bs-ask-the-booth-open';
function readOpen(): boolean {
  try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; }
}
function writeOpen(v: boolean) {
  try { localStorage.setItem(OPEN_KEY, v ? '1' : '0'); } catch { /* private mode */ }
}

const HOST_STYLE: Record<BoothHost, { ring: string; button: string; name: string }> = {
  marcus: { ring: 'border-blue-500/40 bg-blue-500/5', button: 'bg-blue-600 hover:bg-blue-700', name: 'text-blue-600' },
  tony: { ring: 'border-red-500/40 bg-red-500/5', button: 'bg-red-600 hover:bg-red-700', name: 'text-red-600' },
};

/** The result of the advice the user took, in words about the play (the menus' own chips judge the matchup). */
function verdictText(v: NonNullable<BoothProps['lastVerdict']>): string {
  const who = v.agreed ? 'The booth\'s call' : `${BOOTH_HOSTS[v.host].name}'s call`;
  const what = v.side === 'defense' ? (v.right ? 'got the stop' : 'gave it up')
    : v.side === 'special' ? (v.right ? 'paid off' : "didn't pay off")
    : (v.right ? 'worked' : 'came up short');
  return `${v.right ? '✓' : '✗'} ${who} ${what}`;
}

function recordText(r: BoothRecord): string | null {
  const total = r.marcus.right + r.marcus.wrong + r.tony.right + r.tony.wrong;
  if (total === 0) return null;
  return `Marcus ${r.marcus.right}–${r.marcus.wrong} · Tony ${r.tony.right}–${r.tony.wrong}`;
}

/**
 * Ask the Booth: Marcus and Tony each recommend a call for this snap (boothAdvice.ts), and either take is one tap.
 * Once opened it stays open on later snaps until the user hides it.
 */
export function AskTheBooth({ getAdvice, record, lastVerdict, onFollow, onAsk }: BoothProps) {
  const [open, setOpen] = useState(readOpen);
  const rec = recordText(record);
  const verdict = lastVerdict ? verdictText(lastVerdict) : null;

  if (!open) {
    return (
      <div className="px-3 pt-2.5" data-track-area="ask-the-booth">
        <button
          onClick={() => { setOpen(true); writeOpen(true); onAsk?.(); }}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] hover:bg-[var(--border)] transition-colors text-left"
        >
          <span className="text-xs font-bold">🎙️ Ask the Booth</span>
          <span className="text-[10px] text-[var(--text-sec)] truncate">{verdict ?? rec ?? 'Marcus & Tony weigh in'}</span>
        </button>
      </div>
    );
  }

  const advice = getAdvice();
  const takes = [advice.marcus, advice.tony];
  return (
    <div className="px-3 pt-2.5 space-y-1.5" data-track-area="ask-the-booth">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[9px] font-bold uppercase tracking-wider text-[var(--text-sec)]">🎙️ The Booth says</span>
        <div className="flex items-center gap-2 min-w-0">
          {rec && <span className="text-[10px] truncate text-[var(--text-sec)]">{rec}</span>}
          <button
            onClick={() => { setOpen(false); writeOpen(false); }}
            className="text-[10px] text-[var(--text-sec)] hover:text-[var(--text)] shrink-0"
          >
            Hide
          </button>
        </div>
      </div>
      {verdict && (
        <div className={`text-[10px] font-bold ${lastVerdict!.right ? 'text-green-600' : 'text-red-600'}`}>{verdict}</div>
      )}
      {takes.map(take => {
        const host = BOOTH_HOSTS[take.host];
        const style = HOST_STYLE[take.host];
        return (
          <div key={take.host} className={`rounded-lg border px-2.5 py-2 ${style.ring}`}>
            <div className="flex items-start gap-2">
              <span className="text-base leading-none mt-0.5">{host.avatar}</span>
              <div className="min-w-0 flex-1">
                <div className={`text-[10px] font-black uppercase tracking-wide ${style.name}`}>{host.name}</div>
                <div className="text-[11px] leading-snug">{take.line}</div>
              </div>
            </div>
            <button
              onClick={() => onFollow(take, advice.agree)}
              className={`mt-1.5 w-full px-2 py-1.5 rounded-md text-white font-bold text-[11px] transition-colors ${style.button}`}
            >
              Call it: {take.label}
            </button>
          </div>
        );
      })}
    </div>
  );
}
