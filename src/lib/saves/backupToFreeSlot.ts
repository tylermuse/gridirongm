import { getItem as idbGetItem } from '@bs/core/storage';
import { useGameStore } from '@/lib/engine/store';
import { listSlots, localSlotKey, markSlotSaved } from '@/lib/saves/cloudSlots';

/**
 * Before a new league replaces the current one, copy the current one into the
 * first empty save slot (1 to 5). Signed in, "empty" means empty on the
 * account, so a league kept on another device is never written over. Returns
 * the slot used, or 0 when every slot is full and nothing was saved: the
 * caller decides whether to go on.
 */
export async function backupLeagueToFreeSlot(): Promise<number> {
  const { saveToSlot } = useGameStore.getState();
  const { slots } = await listSlots();
  for (const view of slots) {
    if (view.source !== 'empty') continue;
    try {
      await saveToSlot(view.slot);
      const data = await idbGetItem(localSlotKey(view.slot));
      if (!data) continue;
      await markSlotSaved(view.slot, data);
      return view.slot;
    } catch { /* try the next slot */ }
  }
  return 0;
}
