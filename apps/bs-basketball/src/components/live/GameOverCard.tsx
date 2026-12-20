'use client';

/**
 * Game-over card for the live viewer (football parity: its live game ends on a
 * "Game Over … Victory! Continue →" card). Shown when playback reaches the
 * final or the user skips there: the result from the user's side ("Victory" /
 * "Defeat", overtime noted; a plain "Final" when the user's team didn't play),
 * the final score, the game's top performer and one telling stat, then
 * "Continue" and "Box Score".
 *
 * What it says is decided by the pure lib/live/gameOver.ts; this file only
 * draws it. Light surfaces: a white card over a light veil, the team colour
 * only in the header strip. A sheet at the bottom on phones, centred above.
 */
import type { ReactNode } from 'react';
import type { BasketballTeam } from '@bs/sport-basketball';
import { Button } from '@/components/ui/Button';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { textOn } from '@/lib/tradeMachine/types';
import type { GameOverSide, GameOverSummary } from '@/lib/live/gameOver';

export function GameOverCard({ summary, home, away, onContinue, onBoxScore, onDismiss, footer }: {
  summary: GameOverSummary;
  home: BasketballTeam;
  away: BasketballTeam;
  /** Leave the viewer (the same as its Exit button). */
  onContinue: () => void;
  /** Stay in the viewer on the Box Score tab. */
  onBoxScore: () => void;
  /** Put the card away and stay in the viewer where it is. */
  onDismiss: () => void;
  /** Rendered under the card (the Court Cam Premium strip, when it applies). */
  footer?: ReactNode;
}) {
  const teams: Record<GameOverSide, BasketballTeam> = { home, away };
  // The strip wears the user's colours in their own game, the winner's otherwise.
  const stripTeam = teams[summary.userSide ?? summary.winner ?? 'home'];
  const stripText = textOn(stripTeam.primaryColor);
  const performer = summary.topPerformer;

  return (
    <div
      className="absolute inset-0 z-30 flex items-end justify-center sm:items-center sm:p-4"
      style={{ background: 'color-mix(in srgb, var(--bg) 78%, transparent)' }}
    >
      <div className="flex max-h-full w-full flex-col gap-2 overflow-y-auto p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:max-w-md sm:p-0">
        <div
          role="dialog" aria-label={`Game over: ${summary.headline}`}
          className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xl"
        >
          {/* Team-colour header strip */}
          <div className="flex items-center gap-3 px-4 py-3" style={{ backgroundColor: stripTeam.primaryColor, color: stripText }}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white shadow-sm">
              <TeamLogo abbreviation={stripTeam.abbreviation} primaryColor={stripTeam.primaryColor} secondaryColor={stripTeam.secondaryColor} size="sm" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-black uppercase tracking-widest opacity-80">Game over</div>
              <div className="text-2xl font-black leading-tight">{summary.headline}</div>
            </div>
            <button
              type="button" onClick={onDismiss} aria-label="Close the game-over card"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg leading-none opacity-80 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
            >
              ✕
            </button>
          </div>

          <div className="space-y-3 px-4 py-4">
            {/* Final score, away on the left like the viewer header */}
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <ScoreSide team={away} pts={summary.score.away} won={summary.winner === 'away'} lost={summary.winner === 'home'} />
              <div className="text-xl font-bold text-[var(--text-sec)]" aria-hidden>–</div>
              <ScoreSide team={home} pts={summary.score.home} won={summary.winner === 'home'} lost={summary.winner === 'away'} right />
            </div>

            {(performer || summary.stat) && (
              <dl className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] text-sm">
                {performer && (
                  <div className="px-3 py-2">
                    <dt className="text-[10px] font-black uppercase tracking-wider text-[var(--text-sec)]">Top performer</dt>
                    <dd className="mt-0.5 font-semibold">
                      {performer.name}{' '}
                      <span className="text-xs font-bold" style={{ color: teams[performer.side].primaryColor }}>{performer.teamAbbr}</span>
                      <span className="text-[var(--text-sec)]"> · </span>
                      <span className="tabular-nums">{performer.line}</span>
                    </dd>
                  </div>
                )}
                {summary.stat && (
                  <div className="px-3 py-2">
                    <dt className="text-[10px] font-black uppercase tracking-wider text-[var(--text-sec)]">{summary.stat.label}</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums">{summary.stat.value}</dd>
                  </div>
                )}
              </dl>
            )}

            <div className="flex gap-2">
              <Button variant="primary" onClick={onContinue} className="min-h-11 flex-1">Continue</Button>
              <Button variant="secondary" onClick={onBoxScore} className="min-h-11 flex-1">Box Score</Button>
            </div>
          </div>
        </div>
        {footer}
      </div>
    </div>
  );
}

function ScoreSide({ team, pts, won, lost, right = false }: { team: BasketballTeam; pts: number; won: boolean; lost: boolean; right?: boolean }) {
  return (
    <div className={`flex min-w-0 items-center gap-2.5 ${right ? 'flex-row-reverse text-right' : ''}`}>
      <TeamLogo abbreviation={team.abbreviation} primaryColor={team.primaryColor} secondaryColor={team.secondaryColor} size="lg" />
      <div className="min-w-0">
        <div className={`text-4xl leading-none tabular-nums ${won ? 'font-black' : 'font-bold'}`} style={{ opacity: lost ? 0.55 : 1 }}>{pts}</div>
        <div className="mt-0.5 truncate text-xs font-bold" style={{ color: team.primaryColor }}>{team.abbreviation}</div>
      </div>
    </div>
  );
}
