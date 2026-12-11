'use client';

import { useState } from 'react';
import { simQuarterLabel } from './simQuarterLabel';
import { LOOK_INFO, type DefensiveLook } from '@/lib/engine/defensiveLooks';
import { AskTheBooth, type BoothProps } from './AskTheBooth';
import { boothAdvice, type BoothMode, type BoothSituation } from '@/lib/engine/boothAdvice';

interface PlayCallMenuProps {
  state: {
    quarter: number;
    timeStr: string;
    homeScore: number;
    awayScore: number;
    homeAbbr: string;
    awayAbbr: string;
    down: number;
    yardsToGo: number;
    fieldPos: number;
    fieldDescription: string;
  };
  isFourthDown: boolean;
  /** True when the engine is waiting for XP/2PT choice after a user TD */
  awaitingXpChoice?: boolean;
  /** True when the user chose to go for two and the engine wants the play call (ball at the 3) */
  awaitingTwoPointCall?: boolean;
  /** True when the engine is waiting for kickoff choice (regular vs onside) */
  awaitingKickoffChoice?: boolean;
  /** Timeouts remaining for the user's team */
  timeoutsRemaining?: number;
  /** Seconds of runoff the previous play staged — the amount a timeout would
   *  preserve. 0 means the previous play stopped the clock on its own (e.g.
   *  incomplete pass) so a timeout wouldn't save anything. */
  pendingRunoff?: number;
  /** What the defense is showing for this snap (Live Coach defensive looks); null/undefined hides the strip */
  defLook?: DefensiveLook | null;
  /** How the user's previous call fared against the look it ran into (shown under the current look) */
  lastRead?: { look: DefensiveLook; edge: -1 | 0 | 1 } | null;
  onPlayCall: (type: PlayCallType) => void;
  onAutoSimRest: () => void;
  /** Sim the rest of this quarter (the user's way past play-calling every snap); hidden when not provided */
  onSimQuarter?: () => void;
  /** Phones, under the field: drop the title/score row and the down-and-distance
   *  row, which the score bug on the field already shows, so the calls get the
   *  height. */
  compact?: boolean;
  onToggleOff: () => void;
  /** Ask the Booth (Marcus & Tony advise this call); hidden when not provided */
  booth?: Omit<BoothProps, 'getAdvice'> & { situation: BoothSituation; seed: number };
}

export type { PlayCallType } from '@bs/sport-football/sim/playCall';
import type { PlayCallType } from '@bs/sport-football/sim/playCall';

const PLAY_BUTTONS: { type: PlayCallType; label: string; icon: string; color: string }[] = [
  { type: 'run', label: 'Run', icon: '🏃', color: 'bg-orange-600 hover:bg-orange-700' },
  { type: 'pass_short', label: 'Short Pass', icon: '🎯', color: 'bg-blue-600 hover:bg-blue-700' },
  { type: 'pass_deep', label: 'Deep Shot', icon: '🚀', color: 'bg-purple-600 hover:bg-purple-700' },
  { type: 'qb_run', label: 'QB Scramble', icon: '⚡', color: 'bg-yellow-600 hover:bg-yellow-700' },
  { type: 'screen', label: 'Screen', icon: '🛡️', color: 'bg-teal-600 hover:bg-teal-700' },
  { type: 'play_action', label: 'Play Action', icon: '🎭', color: 'bg-pink-600 hover:bg-pink-700' },
];

/** Longest field goal the menu offers (LOS + 17). Past ~62 the make rate is a few percent at best. */
const MAX_FG_YARDS = 62;
/** In the last two minutes of a half (or OT) the desperation kick is a real call,
 *  so allow it out to the NFL record. The sim's make curve keeps it a long shot (~8% at 66). */
const MAX_FG_YARDS_LATE = 66;

export function PlayCallMenu({ state, isFourthDown, awaitingXpChoice, awaitingTwoPointCall, awaitingKickoffChoice, timeoutsRemaining, pendingRunoff, defLook, lastRead, onPlayCall, onAutoSimRest, onSimQuarter, onToggleOff, compact = false, booth }: PlayCallMenuProps) {
  const [goingForIt, setGoingForIt] = useState(false);
  const fgYards = 100 - state.fieldPos + 17;
  const [clockMin] = state.timeStr.split(':').map(Number);
  const isLate = (state.quarter === 2 || state.quarter === 4 || state.quarter >= 5) && clockMin < 2;
  const fgInRange = fgYards <= (isLate ? MAX_FG_YARDS_LATE : MAX_FG_YARDS);

  function downLabel(down: number, yardsToGo: number): string {
    const ordinals = ['1st', '2nd', '3rd', '4th'];
    if (down < 1 || down > 4) return '';
    return `${ordinals[down - 1]} & ${yardsToGo <= 0 ? 'Goal' : yardsToGo}`;
  }

  return (
    <div className="w-full min-w-0">
      <div className="w-full max-w-full bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-lg overflow-hidden">
        {/* Header — situational data. Tyler 5/19: on 375px iPhone viewport
            the right-side score text was clipping ("DAL 6 — 0 PH..." with PHI
            cut off). Switched to flex-wrap + gap-y-1 so the score wraps to a
            second line when there's no horizontal room, instead of pushing
            the card beyond its container. */}
        {!compact && (<>
        <div className="px-3 py-2 border-b border-[var(--border)] bg-purple-600 text-white">
          <div className="flex items-center justify-between flex-wrap gap-x-3 gap-y-1">
            <div className="text-sm font-black">Call the Play</div>
            <div className="text-right text-[10px] opacity-90 min-w-0">
              <span>{state.quarter >= 5 ? 'OT' : `Q${state.quarter}`} · {state.timeStr}</span>
              <span className="ml-2 font-bold">{state.awayAbbr} {state.awayScore} – {state.homeScore} {state.homeAbbr}</span>
            </div>
          </div>
        </div>

        {/* Down/distance + field */}
        <div className="px-3 py-2 bg-[var(--surface-2)] border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <div className="text-lg font-black tabular-nums leading-tight">{downLabel(state.down, state.yardsToGo)}</div>
            <div className="text-[10px] text-[var(--text-sec)]">at the {state.fieldDescription}</div>
          </div>
          {state.fieldPos >= 80 && (
            <span className="px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[9px] font-bold uppercase">
              🔥 Red Zone
            </span>
          )}
        </div>
        </>)}

        {/* What the defense is showing — every call is better or worse against it (defensiveLooks.ts) */}
        {defLook && !awaitingKickoffChoice && !awaitingXpChoice && !awaitingTwoPointCall && (
          <div className="px-3 py-2 border-b border-[var(--border)]" data-track-area="defensive-look">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[9px] font-bold uppercase tracking-wider text-[var(--text-sec)]">Defense shows</span>
              <span className="text-sm font-black leading-tight">{LOOK_INFO[defLook].icon} {LOOK_INFO[defLook].label}</span>
            </div>
            <div className="text-[11px] leading-snug text-[var(--text-sec)]">{LOOK_INFO[defLook].read}</div>
            {lastRead && lastRead.edge !== 0 && (
              <div className={`mt-1 text-[10px] font-bold ${lastRead.edge > 0 ? 'text-green-600' : 'text-red-600'}`}>
                {lastRead.edge > 0
                  ? `✓ Good read: your last call beat the ${LOOK_INFO[lastRead.look].label}.`
                  : `✗ The ${LOOK_INFO[lastRead.look].label} had your last call covered.`}
              </div>
            )}
          </div>
        )}

        {booth && (() => {
          const mode: BoothMode = awaitingKickoffChoice ? { kind: 'kickoff' }
            : awaitingXpChoice ? { kind: 'xp' }
            : awaitingTwoPointCall ? { kind: 'two_point', look: defLook }
            : { kind: 'offense', look: defLook, isFourthDown, fgInRange, fgYards, canKneel: isLate && !isFourthDown };
          return (
            <AskTheBooth
              key={booth.seed}   /* a new snap starts closed: ask again for a take */
              getAdvice={() => boothAdvice(booth.situation, mode, booth.seed)}
              record={booth.record}
              lastVerdict={booth.lastVerdict}
              onAsk={booth.onAsk}
              onFollow={(take, agreed) => { booth.onFollow(take, agreed); setGoingForIt(false); onPlayCall(take.call as PlayCallType); }}
            />
          );
        })()}

        {/* Play buttons */}
        <div className="px-3 py-3">
          {awaitingKickoffChoice ? (
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-blue-600 uppercase tracking-wider mb-2">🏈 Kickoff — Choose:</div>
              <button
                onClick={() => onPlayCall('regular_kick')}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg text-white font-bold text-xs bg-blue-600 hover:bg-blue-700 transition-colors"
              >
                🏈 Regular Kickoff
              </button>
              <button
                onClick={() => onPlayCall('onside_kick')}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg text-white font-bold text-xs bg-red-600 hover:bg-red-700 transition-colors"
              >
                🎲 Onside Kick (15% recovery)
              </button>
            </div>
          ) : awaitingXpChoice ? (
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-amber-600 uppercase tracking-wider mb-2">🏆 Touchdown! Choose:</div>
              <button
                onClick={() => onPlayCall('extra_point')}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg text-white font-bold text-xs bg-blue-600 hover:bg-blue-700 transition-colors"
              >
                🏈 Extra Point (94% success)
              </button>
              <button
                onClick={() => onPlayCall('two_point')}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg text-white font-bold text-xs bg-red-600 hover:bg-red-700 transition-colors"
              >
                💪 Go for 2 (you call the play)
              </button>
            </div>
          ) : awaitingTwoPointCall ? (
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-amber-600 uppercase tracking-wider mb-2">💪 Two-point try from the 3 — call it:</div>
              <div className="grid grid-cols-2 gap-1.5">
                {PLAY_BUTTONS.map(btn => (
                  <button
                    key={btn.type}
                    onClick={() => onPlayCall(btn.type)}
                    className={`flex items-center gap-1.5 px-2.5 py-2.5 rounded-lg text-white font-bold text-xs transition-colors ${btn.color}`}
                  >
                    <span>{btn.icon}</span>
                    <span>{btn.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : isFourthDown && !goingForIt ? (
            <div className="space-y-1.5">
              <div className={`grid gap-1.5 ${fgInRange ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {/* out of range (e.g. 4th down at your own 38 = a 79-yarder): no FG button, just Punt / Go For It */}
                {fgInRange && (
                  <button
                    onClick={() => onPlayCall('field_goal')}
                    className="flex items-center gap-1.5 px-2.5 py-2.5 rounded-lg text-white font-bold text-xs bg-green-600 hover:bg-green-700 transition-colors"
                  >
                    <span>🥅</span> <span>Field Goal ({fgYards} yds)</span>
                  </button>
                )}
                <button
                  onClick={() => onPlayCall('punt')}
                  className="flex items-center gap-1.5 px-2.5 py-2.5 rounded-lg text-white font-bold text-xs bg-gray-600 hover:bg-gray-700 transition-colors"
                >
                  <span>🦶</span> <span>Punt</span>
                </button>
              </div>
              <button
                onClick={() => setGoingForIt(true)}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-lg text-white font-bold text-xs bg-red-600 hover:bg-red-700 transition-colors"
              >
                <span>💪</span> <span>Go For It →</span>
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                {PLAY_BUTTONS.map(btn => (
                  <button
                    key={btn.type}
                    onClick={() => { onPlayCall(btn.type); setGoingForIt(false); }}
                    className={`flex items-center gap-1.5 px-2.5 py-2.5 rounded-lg text-white font-bold text-xs transition-colors ${btn.color}`}
                  >
                    <span>{btn.icon}</span>
                  <span>{btn.label}</span>
                </button>
              ))}
              </div>
              {isFourthDown && (
                <button
                  onClick={() => setGoingForIt(false)}
                  className="w-full flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium text-[var(--text-sec)] hover:bg-[var(--surface-2)] transition-colors"
                >
                  ← Back to {fgInRange ? 'Punt / FG' : 'Punt'}
                </button>
              )}
              {/* FG option on any down when in range */}
              {!isFourthDown && fgInRange && (
                <button
                  onClick={() => onPlayCall('field_goal')}
                  className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-white font-bold text-xs bg-green-600 hover:bg-green-700 transition-colors"
                >
                  <span>🥅</span> <span>Kick Field Goal ({fgYards} yds)</span>
                </button>
              )}
              {isLate && (
                <button
                  onClick={() => onPlayCall('kneel')}
                  className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-white font-bold text-xs bg-gray-700 hover:bg-gray-800 transition-colors"
                >
                  <span>🧎</span> <span>Kneel (run clock)</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer — timeout + escape hatches. Same wrapping treatment as the
            header so "Auto-sim to End" doesn't clip on 375px iPhone. */}
        <div className="px-3 py-2 border-t border-[var(--border)] bg-[var(--surface-2)]/30 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <button
              onClick={onToggleOff}
              className="text-[10px] text-[var(--text-sec)] hover:text-[var(--text)] transition-colors"
            >
              Turn off
            </button>
            {!awaitingXpChoice && timeoutsRemaining !== undefined && timeoutsRemaining > 0 && (() => {
              // Surface the runoff a timeout would preserve. Helps the user
              // understand the mechanic: a timeout only saves time if the
              // previous play was in-bounds with the clock running. After an
              // incomplete pass / turnover / FG, there's nothing to save.
              const runoff = pendingRunoff ?? 0;
              const canSaveTime = runoff > 0;
              return (
                <button
                  onClick={() => onPlayCall('timeout')}
                  disabled={!canSaveTime}
                  className={`text-[10px] font-bold transition-colors ${
                    canSaveTime
                      ? 'text-amber-600 hover:text-amber-800'
                      : 'text-[var(--text-sec)]/50 cursor-not-allowed'
                  }`}
                  title={canSaveTime
                    ? `Stops the clock and saves ~${runoff}s that would otherwise tick off before the next snap.`
                    : 'Clock already stopped — timeout would have no effect.'}
                >
                  ⏱️ Timeout ({timeoutsRemaining})
                  {canSaveTime ? (
                    <span className="ml-1 text-green-600">· saves ~{runoff}s</span>
                  ) : (
                    <span className="ml-1 text-[var(--text-sec)]/70">· clock stopped</span>
                  )}
                </button>
              );
            })()}
          </div>
          <div className="flex items-center gap-1.5">
            {onSimQuarter && (
              <button
                onClick={onSimQuarter}
                title="Let the coaches call the rest of this quarter, then pick it back up"
                className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors"
              >
                ⏩ {simQuarterLabel(state.quarter)}
              </button>
            )}
            <button
              onClick={onAutoSimRest}
              className="px-2 py-1 text-[10px] font-bold rounded-lg bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--border)] transition-colors"
            >
              Auto-sim to End ⏭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
