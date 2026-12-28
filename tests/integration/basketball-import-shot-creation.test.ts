/**
 * Roster import: a player's shot creation is held near his overall.
 *
 * The sim shares a lineup's shots by each player's shot-creation weight
 * (shotCreationWeight: three-point shooting, mid-range, finishing, post play,
 * handles and IQ). The import used to move every skill of a player by one
 * amount until his overall matched the file's. That amount is large, and it
 * pins the best players' scoring skills at 100, so the stars ended up bunched
 * a few points above their overall while a mid-80s shooter or ball-handler
 * could sit 10 or 11 above his: one of the highest weights in the league, and
 * a top-five scoring season to go with it.
 *
 * Now no imported player's weight leads his overall by more than 5. A player
 * over that line gets a smaller shift on his six shot-creation skills and a
 * larger one on the rest of his game, so his overall stays where the file puts
 * it. His free-throw rating takes neither: it stays where the single shift put
 * it, so trimming a scorer does not turn him into a better free-throw shooter.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  computeOverall,
  shotCreationWeight,
  SHOT_CREATION_SKILLS,
  type BasketballPlayer,
  type BasketballRatings,
} from '@bs/sport-basketball';
import {
  convertBbgmLeague,
  bbgmOverall,
  type BbgmLeagueFile,
  type BbgmRatingSeason,
} from '@/../apps/bs-basketball/src/lib/data/leagueImport';
import fixtureJson from '../../apps/bs-basketball/tests/fixtures/bbgm-nba-trimmed.json';

const fixture = fixtureJson as unknown as BbgmLeagueFile;
const BUNDLED_FILE = resolve(__dirname, '../../apps/bs-basketball/public/rosters/BBGM_NBA_Roster_2026_Updated.json');

/** The import's limit (MAX_SHOT_CREATION_LEAD in leagueImport.ts). */
const MAX_LEAD = 5;

type Imported = ReturnType<typeof convertBbgmLeague>;
/** A league file whose players can be edited freely. */
type LooseFile = { players: Array<Record<string, unknown> & { tid: number }> };

const lead = (p: BasketballPlayer): number => shotCreationWeight(p.ratings) - p.ratings.overall;
const nameOf = (p: BasketballPlayer): string => `${p.firstName} ${p.lastName}`.trim();
const playersOf = (imported: Imported): BasketballPlayer[] =>
  Object.values(imported.players as Record<string, BasketballPlayer>);
const copyOfFixture = (): LooseFile => JSON.parse(JSON.stringify(fixture)) as LooseFile;
const importLoose = (file: LooseFile): Imported => convertBbgmLeague(file as unknown as BbgmLeagueFile);

/** A guard whose file ratings are nearly all scoring. With one shift for every
 *  skill he would import about 12 above his overall. */
const SPECIALIST: BbgmRatingSeason = {
  season: 2026, hgt: 40, stre: 40, spd: 62, jmp: 55, endu: 60,
  ins: 78, dnk: 85, ft: 85, fg: 92, tp: 88, diq: 35, oiq: 80, drb: 86, pss: 52, reb: 38,
};
/** An all-round guard the file rates the same overall. */
const BALANCED: BbgmRatingSeason = {
  season: 2026, hgt: 60, stre: 55, spd: 60, jmp: 55, endu: 60,
  ins: 55, dnk: 60, ft: 60, fg: 60, tp: 50, diq: 62, oiq: 60, drb: 55, pss: 60, reb: 60,
};

/** Import the fixture with three of its free agents swapped for made-up players:
 *  the specialist and the all-round guard as free agents (so nothing re-slots
 *  them to cover a team's missing position), and the specialist again as a
 *  prospect in this season's draft class, which the import rates on its own path. */
function importMadeUp(): { specialist: BasketballPlayer; balanced: BasketballPlayer; prospect: BasketballPlayer } {
  const season = convertBbgmLeague(fixture).season;
  const file = copyOfFixture();
  const slots = file.players.filter(p => p.tid === -1);
  const put = (slot: Record<string, unknown>, name: string, ratings: BbgmRatingSeason, extra: object = {}): void => {
    delete slot.firstName;
    delete slot.lastName;
    Object.assign(slot, { name, pos: 'SG', ratings: [ratings] }, extra);
  };
  put(slots[0], 'Shot Specialist', SPECIALIST);
  put(slots[1], 'Balanced Twin', BALANCED);
  put(slots[2], 'Prospect Specialist', SPECIALIST, {
    tid: -2,
    born: { year: season - 19, loc: '' },
    draft: { year: season },
  });
  const imported = importLoose(file);
  const find = (name: string): BasketballPlayer => {
    const p = playersOf(imported).find(x => nameOf(x) === name);
    if (!p) throw new Error(`${name} was not imported`);
    return p;
  };
  const prospect = find('Prospect Specialist');
  if (!imported.draftProspectIds.includes(prospect.id)) throw new Error('the prospect was not imported as a prospect');
  return { specialist: find('Shot Specialist'), balanced: find('Balanced Twin'), prospect };
}

/** The fixture plus a ladder of made-up free agents at every position: the
 *  all-round guard's ratings with his six scoring ratings raised a point at a
 *  time, so the ladder climbs from well under the line to far over it. */
function fixtureWithLadder(): LooseFile {
  const file = copyOfFixture();
  const template = file.players.find(p => p.tid === -1)!;
  const scoring = ['ins', 'dnk', 'fg', 'tp', 'oiq', 'drb'] as const;
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C']) {
    for (let step = 0; step <= 45; step++) {
      const ratings = { ...BALANCED };
      for (const k of scoring) ratings[k] = Math.min(100, BALANCED[k] + step);
      const rung: Record<string, unknown> & { tid: number } = {
        ...template, tid: -1, name: `Ladder ${pos} ${step}`, pos, ratings: [ratings],
      };
      delete rung.firstName;
      delete rung.lastName;
      file.players.push(rung);
    }
  }
  return file;
}

/** Skills the import copies straight from one file rating before shifting them. */
const SHOT_FROM_FILE = {
  threePoint: 'tp', midRange: 'fg', postScoring: 'ins', handles: 'drb', basketballIQ: 'oiq',
} as const;
const REST_FROM_FILE = {
  passing: 'pss', rebounding: 'reb', speed: 'spd', strength: 'stre', vertical: 'jmp',
} as const;
const FREE_THROW_FROM_FILE = { freeThrow: 'ft' } as const;

/** The shift each of those skills got, leaving out any that hit 0 or 100. */
function shiftsOf(
  p: BasketballPlayer,
  file: BbgmRatingSeason,
  map: Record<string, keyof BbgmRatingSeason>,
): number[] {
  return Object.entries(map)
    .map(([skill, key]) => [p.ratings[skill as keyof BasketballRatings] as number, file[key] as number])
    .filter(([imported]) => imported > 0 && imported < 100)
    .map(([imported, source]) => imported - source);
}

/** The file's own ratings for an imported player (ids are `player-<index in the file>`). */
function fileRatingsOf(file: LooseFile, p: BasketballPlayer): BbgmRatingSeason {
  const raw = file.players[Number(p.id.replace('player-', ''))].ratings as BbgmRatingSeason[] | BbgmRatingSeason;
  return Array.isArray(raw) ? raw[raw.length - 1] : raw;
}

/**
 * Every free agent of a file (free agents are rated once; a rostered player can
 * be rated again when he is moved to cover a position): checks that a held
 * player gave up no more shot creation than the line asked for, that his other
 * skills rose no further than his overall needed, and that his free-throw
 * rating is where a single shift would have left it. Returns how many players
 * it found held, how many of those had their other skills raised, and how many
 * had a free-throw rating it could check.
 */
function checkHeldFreeAgents(file: LooseFile): { held: number; raised: number; notRaised: number; freeThrows: number } {
  const imported = importLoose(file);
  const count = { held: 0, raised: 0, notRaised: 0, freeThrows: 0 };
  const shotSkills = new Set<string>(SHOT_CREATION_SKILLS);
  for (const id of imported.freeAgentIds) {
    const p = (imported.players as Record<string, BasketballPlayer>)[id];
    const label = `${nameOf(p)} (${p.sportData.position} ${p.ratings.overall})`;
    const position = p.sportData.position;
    const source = fileRatingsOf(file, p);
    const shot = shiftsOf(p, source, SHOT_FROM_FILE);
    const rest = shiftsOf(p, source, REST_FROM_FILE);
    // A skill sitting at 0 or 100 hides how far it was moved: skip what cannot be read.
    if (!shot.length || !rest.length || SHOT_CREATION_SKILLS.some(k => p.ratings[k] <= 0)) continue;
    expect(new Set(shot).size, label).toBe(1);
    expect(new Set(rest).size, label).toBe(1);
    const gap = rest[0] - shot[0];
    expect(gap, label).toBeGreaterThanOrEqual(0);
    expect(lead(p), label).toBeLessThanOrEqual(MAX_LEAD);
    if (gap === 0) continue; // one shift for everything: he was never over the line
    count.held++;

    // One more point on his shot-creation skills adds at most one point of
    // weight, so a player trimmed no more than necessary is within a point of the line.
    expect(lead(p), label).toBeGreaterThan(MAX_LEAD - 1);

    // The skills that were raised to keep his overall: all but the six and free throws.
    const others = (Object.keys(p.ratings) as (keyof BasketballRatings)[]).filter(k =>
      typeof p.ratings[k] === 'number' && !shotSkills.has(k) &&
      k !== 'overall' && k !== 'height' && k !== 'wingspan' && k !== 'freeThrow');

    // Free throws: undo both shifts back to the one his free-throw rating took
    // (shot creation up, the others down) and the single shift that is left
    // must rate him exactly his overall. A point more or less on every skill
    // moves an overall by a point, so this pins the rating to the point.
    const [freeThrowShift] = shiftsOf(p, source, FREE_THROW_FROM_FILE);
    const othersDown = rest[0] - freeThrowShift;
    if (freeThrowShift !== undefined && others.every(k => (p.ratings[k] as number) < 100 && (p.ratings[k] as number) - othersDown > 0)) {
      expect(freeThrowShift, label).toBeGreaterThan(shot[0]);
      expect(freeThrowShift, label).toBeLessThanOrEqual(rest[0]);
      const single: BasketballRatings = { ...p.ratings };
      for (const k of SHOT_CREATION_SKILLS) single[k] = Math.min(100, p.ratings[k] + (freeThrowShift - shot[0]));
      for (const k of others) (single[k] as number) = (p.ratings[k] as number) - othersDown;
      expect(computeOverall(single, position), label).toBe(p.ratings.overall);
      count.freeThrows++;
    }

    // The others: bring his shot-creation skills and his free throws up to the
    // shift his other skills ended on. If that single shift rates higher than
    // he does, the others were raised to make up the difference, and one point
    // less on each of them must leave him short of his overall.
    const oneShift: BasketballRatings = { ...p.ratings };
    for (const k of SHOT_CREATION_SKILLS) oneShift[k] = Math.min(100, p.ratings[k] + gap);
    if (freeThrowShift !== undefined) oneShift.freeThrow = Math.min(100, p.ratings.freeThrow + othersDown);
    if (computeOverall(oneShift, position) <= p.ratings.overall) {
      count.notRaised++;
      continue;
    }
    count.raised++;
    const lowered: BasketballRatings = { ...p.ratings };
    for (const k of others) (lowered[k] as number) = Math.max(0, (lowered[k] as number) - 1);
    expect(computeOverall(lowered, position), label).toBeLessThan(p.ratings.overall);
  }
  return count;
}

describe('shotCreationWeight (what the sim shares shots by)', () => {
  const sample: BasketballRatings = { ...playersOf(convertBbgmLeague(fixture))[0].ratings };

  it('is a weighted mix of six skills, on the ratings own 0-100 scale', () => {
    const r: BasketballRatings = {
      ...sample, threePoint: 90, midRange: 80, finishing: 70, postScoring: 60, handles: 50, basketballIQ: 40,
    };
    // 90 x .25 + 80 x .15 + 70 x .20 + 60 x .10 + 50 x .15 + 40 x .15
    expect(shotCreationWeight(r)).toBeCloseTo(68, 9);
    const level: BasketballRatings = {
      ...sample, threePoint: 70, midRange: 70, finishing: 70, postScoring: 70, handles: 70, basketballIQ: 70,
    };
    expect(shotCreationWeight(level)).toBeCloseTo(70, 9);
  });

  it('reads SHOT_CREATION_SKILLS and nothing else', () => {
    const keys = (Object.keys(sample) as (keyof BasketballRatings)[]).filter(k => typeof sample[k] === 'number');
    expect(keys.length).toBeGreaterThanOrEqual(20);
    const moved = keys.filter(k => {
      const bumped: BasketballRatings = { ...sample, [k]: (sample[k] as number) + 10 };
      return shotCreationWeight(bumped) !== shotCreationWeight(sample);
    });
    expect([...moved].sort()).toEqual([...SHOT_CREATION_SKILLS].sort());
  });
});

describe('roster import holds shot creation near overall', () => {
  it('lets no imported player lead his overall by more than 5', () => {
    const players = playersOf(convertBbgmLeague(fixture));
    expect(players.length).toBeGreaterThan(400);
    for (const p of players) {
      expect(lead(p), `${nameOf(p)} (${p.ratings.overall})`).toBeLessThanOrEqual(MAX_LEAD);
    }
    // The fixture does exercise the limit: plenty of its players sit on the line.
    expect(players.filter(p => lead(p) > MAX_LEAD - 1).length).toBeGreaterThanOrEqual(20);
  });

  it('holds every player of the bundled 2026 file as well', () => {
    const players = playersOf(convertBbgmLeague(JSON.parse(readFileSync(BUNDLED_FILE, 'utf8')) as BbgmLeagueFile));
    expect(players.length).toBeGreaterThan(400);
    for (const p of players) {
      expect(lead(p), `${nameOf(p)} (${p.ratings.overall})`).toBeLessThanOrEqual(MAX_LEAD);
    }
  });

  it('puts a scoring specialist on the line and leaves his overall where the file has it', () => {
    const { specialist, balanced } = importMadeUp();
    // Same overall in the file, so the same overall in the game.
    expect(Math.abs(bbgmOverall(SPECIALIST) - bbgmOverall(BALANCED))).toBeLessThan(0.1);
    expect(specialist.ratings.overall).toBe(balanced.ratings.overall);
    expect(specialist.ratings.overall).toBeGreaterThanOrEqual(83); // a mid-80s scorer

    expect(lead(specialist)).toBeLessThanOrEqual(MAX_LEAD);
    // On the line, not somewhere under it: he is still the better scorer.
    expect(lead(specialist)).toBeGreaterThan(MAX_LEAD - 1);
    expect(lead(balanced)).toBeLessThan(0);
    expect(shotCreationWeight(specialist.ratings)).toBeGreaterThan(shotCreationWeight(balanced.ratings));
  });

  it('holds a draft prospect the same way, at his lower current overall', () => {
    const { specialist, prospect } = importMadeUp();
    // A prospect comes in raw: well under what the same ratings make a veteran.
    expect(prospect.ratings.overall).toBeLessThan(specialist.ratings.overall - 4);
    expect(lead(prospect)).toBeLessThanOrEqual(MAX_LEAD);
    expect(lead(prospect)).toBeGreaterThan(MAX_LEAD - 1);
  });

  it('gives a held player one smaller shift on shot creation and one larger shift on his other skills', () => {
    const { specialist, balanced } = importMadeUp();
    const shot = shiftsOf(specialist, SPECIALIST, SHOT_FROM_FILE);
    const rest = shiftsOf(specialist, SPECIALIST, REST_FROM_FILE);
    expect(shot.length).toBeGreaterThanOrEqual(4);
    expect(rest.length).toBeGreaterThanOrEqual(4);
    expect(new Set(shot).size).toBe(1);
    expect(new Set(rest).size).toBe(1);
    expect(rest[0]).toBeGreaterThan(shot[0]);

    // A player under the line still gets the single shift he always did, on
    // everything: shot creation, free throws and the rest.
    const all = [
      ...shiftsOf(balanced, BALANCED, SHOT_FROM_FILE),
      ...shiftsOf(balanced, BALANCED, REST_FROM_FILE),
      ...shiftsOf(balanced, BALANCED, FREE_THROW_FROM_FILE),
    ];
    expect(all.length).toBeGreaterThanOrEqual(10);
    expect(new Set(all).size).toBe(1);
  });

  it('trims no more shot creation than the line asks, raises the others no more than the overall asks, and leaves free throws alone', () => {
    // A ladder of made-up players that crosses the line at every position:
    // some need their other skills raised to keep their overall, and some
    // (just over the line) keep it without.
    const ladder = checkHeldFreeAgents(fixtureWithLadder());
    expect(ladder.held).toBeGreaterThanOrEqual(15);
    expect(ladder.raised).toBeGreaterThanOrEqual(5);
    expect(ladder.notRaised).toBeGreaterThanOrEqual(5);
    expect(ladder.freeThrows).toBeGreaterThanOrEqual(10);

    // The same checks on the real free agents of the bundled file.
    checkHeldFreeAgents(JSON.parse(readFileSync(BUNDLED_FILE, 'utf8')) as LooseFile);
  });
});
