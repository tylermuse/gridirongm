/**
 * This game's weekly 3D allowance for free players: BS Football's rules
 * (@bs/core/sim3d/quota) under this game's own storage keys, so the two games
 * count separately even if they are ever served from one origin.
 */
import { createSim3DQuota } from '@bs/core/sim3d/quota';

export { SIM3D_WEEKLY_FREE_GAMES } from '@bs/core/sim3d/quota';
export type { Sim3DQuotaState } from '@bs/core/sim3d/quota';

export const { sim3dCapArm, countGame, readSim3DQuota } = createSim3DQuota('bscfb.sim3dCap');

const GAMES_KEY = 'bscfb.sim3d.games';
/** Count one more game this browser has opened in 3D, and return the total. The first one never uses the allowance. */
export function countSim3DVisit(): number {
  try {
    const n = (parseInt(window.localStorage.getItem(GAMES_KEY) || '0', 10) || 0) + 1;
    window.localStorage.setItem(GAMES_KEY, String(n));
    return n;
  } catch { return 0; }
}
