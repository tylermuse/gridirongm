/** Shared by the draft-class import tests: a file in the format the importer has always taken, and a stable description of what it made. */
import type { ImportedProspect, Player, Position } from '@/types';

const POS: Position[] = ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P'];
/** A bare array, as exported by "Export Current Class" and written by hand: some with ratings, some with only an overall, some with neither, two invalid. */
export const OLD_FILE: ImportedProspect[] = [
  ...Array.from({ length: 40 }, (_, i): ImportedProspect => {
    const base: ImportedProspect = { firstName: `Old${i}`, lastName: `Format${i}`, position: POS[i % POS.length] };
    if (i % 4 !== 3) base.overall = 52 + ((i * 7) % 36);
    if (i % 3 === 0) base.potential = 60 + ((i * 5) % 35);
    if (i % 5 === 0) base.college = `College ${i}`;
    if (i % 6 === 0) base.age = 20 + (i % 4);
    if (i % 7 === 0) base.ratings = { speed: 60 + (i % 30), strength: 55 + (i % 25), awareness: 50 + (i % 40), throwing: 45 + i, catching: 40 + i, tackling: 50 + (i % 20) };
    return base;
  }),
  { firstName: '', lastName: 'Nameless', position: 'QB' },
  { firstName: 'Bad', lastName: 'Position', position: 'ZZ' as Position },
];

/** Everything the import decides about a player, in the order they were added. Ids are random uuids and left out. */
export function describeImported(players: Player[]): string {
  return JSON.stringify(players.map(p => [
    p.firstName, p.lastName, p.position, p.subPosition, p.age, p.college, p.ratings, p.potential, p.projectedRank, p.draftYear,
    p.scoutingLabel, p.scoutingSeed, p.draftProfile, p.combineStats, p.height, p.weight, p.personality, p.discipline, p.teamId, p.experience, p.contract,
  ]));
}
