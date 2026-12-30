'use client';

import type { ReactNode } from 'react';
import type { Speed } from '@bs/sport-football/components/GameDayParts';
import { simQuarterLabel } from '@bs/sport-football/sim/simQuarterLabel';

const SPEEDS: Speed[] = ['0.5x', '1x', '2x', '5x', 'max'];
const toggle = 'flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold transition-all';
const toggleOff = 'bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)]';

/** One switch of the second row: coloured while it is on, grey while it is off. */
export function GameToggle({ on, onColor, title, disabled, onClick, children }: {
  on: boolean;
  /** The background while on, e.g. "bg-green-600 text-white hover:bg-green-700" */
  onColor: string;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button onClick={onClick} disabled={disabled} title={title} aria-pressed={on} className={`${toggle} disabled:opacity-40 ${on ? onColor : toggleOff}`}>
      {children}
    </button>
  );
}

/**
 * The controls under the field, laid out as BS Football's live game: play, sim
 * to the end of the quarter, sim to the end and the speed on the first row; the
 * game's switches (passed in as children) on the second.
 */
export function GameControls({ finished, running, quarter, speed, onPlayPause, onSimQuarter, onSimToEnd, onSpeed, children }: {
  finished: boolean;
  /** Plays are coming on their own (not paused, and not waiting for a call) */
  running: boolean;
  quarter: number;
  speed: Speed;
  onPlayPause: () => void;
  onSimQuarter: () => void;
  onSimToEnd: () => void;
  onSpeed: (speed: Speed) => void;
  children?: ReactNode;
}) {
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-2 sm:px-4 py-2 sm:py-2.5 space-y-2">
      {/* Row 1: transport (play / sim the quarter / sim to the end) on the left, speed on the right. */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <button
          onClick={onPlayPause}
          disabled={finished}
          aria-label={finished ? 'Game complete' : running ? 'Pause' : 'Play'}
          className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-0 sm:h-8 sm:min-w-[5.5rem] px-2 sm:px-4 rounded-md text-xs font-bold bg-[var(--text)] text-[var(--surface)] hover:opacity-90 disabled:opacity-40 transition-all"
        >
          {finished ? '● Complete' : running ? '⏸' : '▶'}
          <span className="hidden sm:inline ml-1">{finished ? '' : running ? 'Pause' : 'Play'}</span>
        </button>
        <button
          onClick={onSimQuarter}
          disabled={finished}
          title="Sim the rest of this quarter and pick it up at the start of the next one"
          className="inline-flex items-center min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-md text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 transition-all"
        >
          ⏩<span className="ml-1 sm:hidden">{simQuarterLabel(quarter, true)}</span><span className="hidden sm:inline ml-1">{simQuarterLabel(quarter)}</span>
        </button>
        <button
          onClick={onSimToEnd}
          disabled={finished}
          title="Sim the rest of the game and go straight to the final score"
          className="inline-flex items-center min-h-[44px] sm:min-h-0 sm:h-8 px-2 sm:px-3 rounded-md text-xs font-semibold bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--border)] disabled:opacity-40 transition-all"
        >
          ⏭<span className="ml-1">Sim to End</span>
        </button>

        <div className="flex items-center gap-1.5 ml-auto">
          <span className="hidden sm:inline text-[10px] font-semibold text-[var(--text-sec)] uppercase">Speed</span>
          <div className="inline-flex items-center rounded-lg bg-[var(--surface-2)] p-0.5" role="group" aria-label="Speed">
            {SPEEDS.map(s => (
              <button
                key={s}
                onClick={() => onSpeed(s)}
                aria-pressed={speed === s}
                className={`h-7 px-2 sm:px-2.5 rounded-md text-xs font-semibold transition-all ${
                  speed === s ? 'bg-blue-600 text-white shadow-sm' : 'text-[var(--text-sec)] hover:text-[var(--text)]'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Row 2: the game's switches, under a divider. On phones the row wraps and the buttons stretch to fill each line. */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)] empty:hidden">
        {children}
      </div>
    </div>
  );
}
