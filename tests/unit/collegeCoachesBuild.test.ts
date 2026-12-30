import { describe, expect, it } from 'vitest';
import { assistantsFromPage, birthDate, headCoachOf, personName, rolesOfTitle, staffRows } from '../../scripts/college/build-college-coaches.mjs';

// Fixtures follow CFBD's Coach schema and the wikitext of a Wikipedia season page. The names are invented.
const season = (school: string, year: number, games: number, wins: number) => ({ school, year, games, wins, losses: games - wins, ties: 0 });
const coaches = [
  { firstName: 'Pat', lastName: 'Longtime', hireDate: '2019-12-01T00:00:00.000Z', seasons: [season('Elsewhere', 2018, 12, 9), season('Fixture State', 2020, 10, 4), season('Fixture State', 2021, 12, 6), season('Fixture State', 2022, 13, 9), season('Fixture State', 2023, 12, 7), season('Fixture State', 2024, 12, 3), season('Fixture State', 2025, 12, 2), season('Fixture State', 2026, 8, 2)] },
  { firstName: 'Sam', lastName: 'Interim', hireDate: '2026-10-25T00:00:00.000Z', seasons: [season('Fixture State', 2026, 4, 1)] },
  { firstName: 'Robin', lastName: 'Returns', hireDate: '2025-12-05T00:00:00.000Z', seasons: [season('Sample Tech', 2015, 12, 8), season('Sample Tech', 2016, 12, 9), season('Sample Tech', 2026, 12, 6)] },
];

const page = `{{Infobox college sports team season
| year = 2026
| head_coach = [[Pat Longtime]]
| off_coach = [[Lee Caller (coach)|Lee Caller]] (2nd season; regular season)<br>Drew Standin (bowl game)
| def_coach = Morgan Stopper<ref name="x">{{cite web|title=Hire}}</ref>
}}
==Offseason==
===Coaching staff departures===
{| class="wikitable"
! Name !! Position !! New Team !! New Position
|-
| [[Gone Already]] || [[Offensive line]] coach || Elsewhere || Head coach
|}
==Coaching staff==
{| class="wikitable"
{{CollegePrimaryHeader|team=Fixture State Owls|Name|Position|Consecutive season}}
|-
| [[Pat Longtime]] || [[Head coach]] ||align=center|7th
|-
| [[Lee Caller (coach)|Lee Caller]] || [[Offensive coordinator]]/[[Quarterback]]s coach ||align=center|2nd
|-
| Jo Passer || Passing game coordinator/Quarterbacks coach ||align=center|1st
|-
| Kit Runner || Assistant head coach/[[Running back]]s coach ||align=center|3rd
|-
| Val Catcher || [[Wide receiver]]s coach ||align=center|1st
|-
| Max Blocker || [[Offensive line]] coach ||align=center|1st
|-
| Ty Helper || Assistant offensive line coach ||align=center|1st
|-
| Ash Rusher || Defensive line coach ||align=center|4th
|-
| Rey Backer || Inside linebackers coach ||align=center|2nd
|-
| Cam Corner || Co-defensive coordinator/Safeties coach ||align=center|2nd
|-
| Sky Watcher || Defensive analyst ||align=center|2nd
|}
`;

describe('college coaches build', () => {
  it('picks the man who coached most of the season, with his unbroken run at the school before it', () => {
    expect(headCoachOf('Fixture State', 2026, coaches)).toEqual({ name: 'Pat Longtime', since: 2020, wins: 31, losses: 40, recent: [[7, 5], [3, 9], [2, 10]] });
    // An earlier spell at the same school does not count toward this one.
    expect(headCoachOf('Sample Tech', 2026, coaches)).toEqual({ name: 'Robin Returns', since: 2026, wins: 0, losses: 0 });
    expect(headCoachOf('Nowhere', 2026, coaches)).toBeNull();
  });

  it('reads a name out of a cell, and refuses a cell that is not one', () => {
    expect(personName('[[Lee Caller (coach)|Lee Caller]] (2nd season)<br>Drew Standin')).toBe('Lee Caller');
    expect(personName('[[Lee Caller]] (1st season; games 1–9) <br> [[Drew Standin]] (interim)')).toBe('Lee Caller');
    expect(personName("D. J. O'Neal-Smith")).toBe("D. J. O'Neal-Smith");
    expect(personName('TBA')).toBe('');
    expect(personName('[[Head coach]]')).toBe('');
    expect(personName('')).toBe('');
  });

  it('maps titles to roles; coordinators are not position coaches, and analysts and assistants to a position coach are nobody', () => {
    const roles = (t: string) => rolesOfTitle(t).map(r => r.role);
    expect(roles('[[Offensive coordinator]]/[[Quarterback]]s coach')).toEqual(['OC', 'QB']);
    expect(roles('Offensive coordinator')).toEqual(['OC']);
    expect(roles('Defensive coordinator / Linebackers')).toEqual(['DC', 'LB']);
    expect(roles('Assistant head coach/Running backs coach')).toEqual(['RB']);
    expect(roles('Wide receivers coach')).toEqual(['WR']);
    expect(roles('Tight ends coach')).toEqual(['WR']);
    expect(roles('Co-defensive coordinator/Safeties coach')).toEqual(['DC', 'DB']);
    expect(roles('Defensive analyst')).toEqual([]);
    expect(roles('Assistant offensive line coach')).toEqual([]);
    expect(roles('Special teams coordinator')).toEqual([]);
    expect(roles('Director of player personnel')).toEqual([]);
  });

  it('reads the staff table and skips the table of coaches who left', () => {
    const names = staffRows(page).map(r => r[0]);
    expect(names).toContain('Max Blocker');
    expect(names).not.toContain('Gone Already');
    expect(names).not.toContain('Sky Watcher');
  });

  it('fills each role once: coordinators from the infobox, position coaches from the table', () => {
    expect(assistantsFromPage(page, 'Pat Longtime')).toEqual({
      OC: 'Lee Caller', DC: 'Morgan Stopper', QB: 'Jo Passer', RB: 'Kit Runner', WR: 'Val Catcher',
      OL: 'Max Blocker', DL: 'Ash Rusher', LB: 'Rey Backer', DB: 'Cam Corner',
    });
    expect(assistantsFromPage('no infobox, no tables', 'Pat Longtime')).toEqual({});
  });

  it('reads a birth date', () => {
    expect(birthDate('| birth_date = {{birth date and age|1974|10|24}}')).toEqual([1974, 10, 24]);
    expect(birthDate('| birth_date = {{Birth date and age|mf=yes|1980|3|2}}')).toEqual([1980, 3, 2]);
    expect(birthDate('| birth_date = c. 1970')).toBeNull();
  });
});
