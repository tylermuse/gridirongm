/** A team's trade posture from its record, payroll and roster age. Shown as a
 *  badge on the trades page and used to pick a GM's style on a GM call. */
export type TeamStrategy = 'Rebuilding' | 'Win Now' | 'Developing' | 'Contending';

export function getTeamStrategy(
  team: { record: { wins: number; losses: number }; totalPayroll: number; salaryCap: number },
  roster: { age: number }[],
): TeamStrategy {
  const total = team.record.wins + team.record.losses;
  const winPct = total > 0 ? team.record.wins / total : 0.5;
  const avgAge = roster.length > 0 ? roster.reduce((s, p) => s + p.age, 0) / roster.length : 26;
  const capPct = team.totalPayroll / team.salaryCap;

  if (winPct < 0.35) return 'Rebuilding';
  if (winPct >= 0.6 && capPct > 0.9) return 'Win Now';
  if (winPct >= 0.5 && avgAge < 26) return 'Developing';
  if (winPct >= 0.5) return 'Contending';
  if (avgAge < 26) return 'Developing';
  return 'Rebuilding';
}
