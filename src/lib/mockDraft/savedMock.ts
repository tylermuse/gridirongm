import { classGrade, type DraftSettings, type MockDraftData, type ReplayResult } from './engine';
import type { SavedMockInput } from '@/lib/savedMocks';

/** The user's class for one team in a finished mock, as it is saved. */
export function savedMockFor(
  data: MockDraftData,
  settings: DraftSettings,
  replay: Pick<ReplayResult, 'picks'>,
  tid: number,
  shareParams: string,
): SavedMockInput | null {
  const team = data.teams.find((t) => t.tid === tid);
  if (!team || !settings.userTids.includes(tid)) return null;
  const mine = replay.picks.filter((p) => p.slot.tid === tid);
  if (mine.length === 0) return null;
  return {
    team: team.abbrev,
    picks: mine.map((p) => ({
      pick: p.slot.pick,
      round: p.slot.round,
      pid: p.prospect.pid,
      name: `${p.prospect.firstName} ${p.prospect.lastName}`,
      pos: p.prospect.pos,
      college: p.prospect.college,
      grade: p.grade,
    })),
    grade: classGrade(mine),
    shareParams,
  };
}
