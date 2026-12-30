/**
 * BS Football's weekly 3D allowance. The logic lives in @bs/core/sim3d/quota (shared with BS College Football);
 * this file binds it to the storage keys BS Football has always used ('bsgm.sim3dCap.arm', 'bsgm.sim3dCap.week').
 */
import { createSim3DQuota } from '@bs/core/sim3d/quota';

export { SIM3D_CAP_TEST, SIM3D_CAP_ENFORCE, SIM3D_WEEKLY_FREE_GAMES, currentWeekKey } from '@bs/core/sim3d/quota';
export type { Sim3DCapArm, Sim3DQuotaState } from '@bs/core/sim3d/quota';

export const { sim3dCapArm, countedGamesThisWeek, countGame, readSim3DQuota } = createSim3DQuota('bsgm.sim3dCap');
