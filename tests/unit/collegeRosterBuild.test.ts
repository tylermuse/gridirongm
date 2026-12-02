import { describe, expect, it } from 'vitest';
import { buildRosterFile, classYearFromYears, estimateYearsInCollege, mapHomeState, mapPosition, mapProgram } from '../../scripts/college/build-college-roster.mjs';

// Fixtures follow CFBD's published schema (RosterPlayer, Team, Recruit).
// Names here are invented; no real player appears in the repo.
const teams = [
  {
    id: 10, school: 'Fixture State', mascot: 'Owls', abbreviation: 'FXST', conference: 'Test Conference',
    color: '#112233', alternateColor: 'aabbcc', logos: ['http://example.test/logo.png'],
    location: { state: 'OH' },
  },
  { id: 20, school: 'Sample Tech', mascot: 'Engineers', abbreviation: 'SMPL', conference: null, color: null, alternateColor: null, logos: [], location: null },
];

const player = (over: Record<string, unknown>) => ({
  id: '1', firstName: 'Alex', lastName: 'Example', team: 'Fixture State', height: 74, weight: 210, jersey: 12,
  year: 3, position: 'QB', homeCity: 'Dayton', homeState: 'OH', homeCountry: 'USA', recruitIds: [], ...over,
});

describe('college roster build', () => {
  it('maps CFBD position labels onto the 11 positions', () => {
    expect(mapPosition('OT')).toEqual({ position: 'OL', subPosition: 'OT' });
    expect(mapPosition('de')).toEqual({ position: 'DL', subPosition: 'EDGE' });
    expect(mapPosition('PK')).toEqual({ position: 'K', subPosition: 'K' });
    expect(mapPosition('DB')).toEqual({ position: 'CB' });
    expect(mapPosition('LS')).toBeNull();
    expect(mapPosition(null)).toBeNull();
  });

  it('estimates class year from roster history and recruiting class', () => {
    expect(classYearFromYears(0)).toBe('FR');
    expect(classYearFromYears(3)).toBe('SR');
    expect(classYearFromYears(5)).toBe('SR');
    // New to FBS rosters this season, no recruit record: a freshman.
    expect(estimateYearsInCollege({ season: 2026, firstRosterSeason: undefined, recruit: null })).toBe(0);
    // On a roster since 2024.
    expect(estimateYearsInCollege({ season: 2026, firstRosterSeason: 2024, recruit: null })).toBe(2);
    // New to FBS but signed out of high school in 2023 (an FCS transfer): the recruiting class wins.
    expect(estimateYearsInCollege({ season: 2026, firstRosterSeason: 2026, recruit: { year: 2023, recruitType: 'HighSchool' } })).toBe(3);
    // A junior-college signee has two years in already.
    expect(estimateYearsInCollege({ season: 2026, firstRosterSeason: 2026, recruit: { year: 2026, recruitType: 'JUCO' } })).toBe(2);
  });

  it('keeps only US state codes for recruiting geography', () => {
    expect(mapHomeState('tx')).toBe('TX');
    expect(mapHomeState('NSW')).toBe('');
    expect(mapHomeState(null)).toBe('');
  });

  it('drops logos and normalizes colors on programs', () => {
    const p = mapProgram(teams[0]);
    expect(p).toEqual({
      sourceId: 10, school: 'Fixture State', nickname: 'Owls', abbreviation: 'FXST', conference: 'Test Conference',
      state: 'OH', primaryColor: '#112233', secondaryColor: '#aabbcc',
    });
    expect(JSON.stringify(p)).not.toContain('logo');
    expect(mapProgram(teams[1]).conference).toBe('Independent');
  });

  it('builds the file and reports what it dropped or could not fill', () => {
    const roster = [
      player({ id: '1', recruitIds: ['r1', 'r2'] }),
      player({ id: '2', firstName: 'Sam', lastName: 'Sample', position: 'G', year: 1, height: null, homeState: null }),
      player({ id: '3', position: 'LS' }),
      player({ id: '4', team: 'Not In FBS' }),
      player({ id: '5', firstName: '' }),
      player({ id: '1' }), // duplicate row
    ];
    const recruits = [
      { id: 'r1', stars: 3, rating: 0.87, year: 2025, recruitType: 'HighSchool' },
      { id: 'r2', stars: 4, rating: 0.91, year: 2024, recruitType: 'HighSchool' },
      { id: 'r3', stars: 5, rating: 0.99 },
    ];
    const { file, report } = buildRosterFile({
      season: 2026, teams, roster, recruits, generatedAt: 'fixed',
      priorRosters: { 2022: [{ id: '2' }], 2023: [{ id: '2' }], 2025: [{ id: '1' }] },
    });

    expect(file.version).toBe(1);
    expect(file.programs.map((p: { school: string }) => p.school)).toEqual(['Fixture State', 'Sample Tech']);
    expect(file.players).toEqual([
      {
        sourceId: '1', programId: 10, firstName: 'Alex', lastName: 'Example', position: 'QB', subPosition: 'QB',
        classYear: 'JR', yearsInCollege: 2, heightIn: 74, weight: 210, homeState: 'OH', stars: 4, jerseyNumber: 12, recruitRating: 0.91,
      },
      {
        sourceId: '2', programId: 10, firstName: 'Sam', lastName: 'Sample', position: 'OL', subPosition: 'OG',
        classYear: 'SR', yearsInCollege: 4, heightIn: null, weight: 210, homeState: '', stars: 2, jerseyNumber: 12,
      },
    ]);
    expect(report).toMatchObject({
      programs: 2, playersIn: 6, playersOut: 2, droppedUnknownTeam: 1, droppedNoName: 1,
      droppedUnmappedPosition: { LS: 1 }, classYears: { FR: 0, SO: 0, JR: 1, SR: 1 }, fifthYearOrLater: 1, missingHeightOrWeight: 1, missingHomeState: 1,
      withRecruitRecord: 1, playersPerProgram: { min: 0, max: 2 }, programsWithNoPlayers: ['Sample Tech'],
    });
  });
});
