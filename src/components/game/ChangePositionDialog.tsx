'use client';

import { useState } from 'react';
import { useGameStore } from '@/lib/engine/store';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { POSITIONS, type Position } from '@/types';
import { changeToPosition, previewPositionChange } from '@bs/sport-football/players/positionFit';
import { playerTradeValue } from '@/lib/engine/tradeEvaluator';
import { estimateSalary } from '@/lib/engine/salary';
import { getOvrColor } from '@/lib/ovrColor';

/**
 * Permanently change the listed position of a player on the user's team.
 * Shows what he becomes ("S 82 → CB 79") before anything is saved; the store
 * action re-rates him with the same function, so the preview is the result.
 */
export function ChangePositionDialog({ playerId, onClose }: { playerId: string | null; onClose: () => void }) {
  const player = useGameStore(s => (playerId ? s.players.find(p => p.id === playerId) : undefined));
  const changePlayerPosition = useGameStore(s => s.changePlayerPosition);
  const [target, setTarget] = useState<Position | null>(null);

  if (!playerId || !player) return null;
  const close = () => { setTarget(null); onClose(); };

  const options = POSITIONS.filter(pos => pos !== player.position)
    .map(pos => previewPositionChange(player, pos).to)
    .sort((a, b) => b.overall - a.overall);
  const preview = target && target !== player.position ? previewPositionChange(player, target) : null;
  const after = preview ? changeToPosition(player, preview.to.position) : null;
  const valueNow = Math.round(playerTradeValue(player));
  const valueAfter = after ? Math.round(playerTradeValue(after)) : null;
  const market = (p: typeof player) => Math.round(estimateSalary(p.ratings.overall, p.position, p.age, p.potential) * 10) / 10;

  return (
    <Modal isOpen onClose={close} title="Change Position" maxWidth="sm">
      <div className="p-5 space-y-4">
        <p className="text-sm text-[var(--text-sec)]">
          Move <span className="font-semibold text-[var(--text)]">{player.firstName} {player.lastName}</span> to a new
          position for good. His overall and potential are worked out again from his ratings for that position, and
          his trade and market value follow the new numbers. His contract and his past stats and awards stay as they are.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
          {options.map(o => (
            <button
              key={o.position}
              onClick={() => setTarget(o.position)}
              className={`rounded-lg border px-2 py-1.5 text-left transition-colors ${
                target === o.position ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40' : 'border-[var(--border)] hover:border-blue-400'
              }`}
            >
              <div className="text-xs font-bold">{o.position}</div>
              <div className={`text-sm font-black ${getOvrColor(o.overall)}`}>{o.overall}</div>
            </button>
          ))}
        </div>

        {preview ? (
          <div className="rounded-lg bg-[var(--surface-2)] p-3 space-y-1.5">
            <div className="text-lg font-black" data-testid="position-change-preview">
              {preview.from.position} {preview.from.overall} → {preview.to.position} {preview.to.overall}
            </div>
            <div className="text-xs text-[var(--text-sec)]">
              Potential {preview.from.potential} → {preview.to.potential}
            </div>
            {after && valueAfter !== null && (
              <div className="text-xs text-[var(--text-sec)]">
                Trade value {valueNow.toLocaleString('en-US')} → {valueAfter.toLocaleString('en-US')}
                {' · '}Market value ${market(player)}M → ${market(after)}M per year
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-[var(--text-sec)]">Pick a position to see his rating there.</div>
        )}

        <div className="flex justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={close}>Cancel</Button>
          <Button
            size="sm"
            disabled={!preview}
            onClick={() => {
              if (preview) changePlayerPosition(player.id, preview.to.position);
              close();
            }}
          >
            {preview ? `Confirm move to ${preview.to.position}` : 'Confirm'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
