import { getItem as idbGetItem } from '@bs/core/storage';
import { useGameStore } from '@/lib/engine/store';

/**
 * Before a new league replaces the current one, copy the current one into the
 * first empty save slot (1 to 5). Returns the slot used, or 0 when every slot
 * is full and nothing was saved: the caller decides whether to go on.
 */
export async function backupLeagueToFreeSlot(): Promise<number> {
  const { saveToSlot } = useGameStore.getState();
  for (let slot = 1; slot <= 5; slot++) {
    try {
      const existing = await idbGetItem(`gridiron-gm-save-${slot}`);
      if (!existing) {
        await saveToSlot(slot);
        return slot;
      }
    } catch { /* try the next slot */ }
  }
  return 0;
}
