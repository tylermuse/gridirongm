'use client';

import { useGameStore } from '@/lib/engine/store';

interface Props {
  size?: 'sm' | 'md';
  /** 'winner' is the season-award crown; 'hof' marks a Hall of Famer. */
  variant?: 'winner' | 'hof';
  /** For 'hof': the class he went in with, shown on hover. */
  hofClass?: number;
}

/** Small reusable badge for season-award winners and Hall of Famers. */
export function AwardWinnerBadge({ size = 'sm', variant = 'winner', hofClass }: Props) {
  const cls = size === 'md' ? 'text-base' : 'text-xs';
  if (variant === 'hof') {
    const label = hofClass ? `Hall of Fame, Class of ${hofClass}` : 'Hall of Fame';
    return <span className={cls} title={label} role="img" aria-label={label}>🏛️</span>;
  }
  return <span className={cls} title="Season winner">🏆</span>;
}

/** The Hall of Fame badge for a player, or nothing when he is not in it. */
export function HallOfFameBadge({ playerId, size = 'sm' }: { playerId: string; size?: 'sm' | 'md' }) {
  const inducted = useGameStore(s => s.hallOfFame?.find(e => e.playerId === playerId)?.inductedSeason);
  if (!inducted) return null;
  return <AwardWinnerBadge variant="hof" size={size} hofClass={inducted} />;
}
