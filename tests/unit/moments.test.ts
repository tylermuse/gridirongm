import { describe, it, expect } from 'vitest';
import type { GameResult, PlayoffMatchup, ScoringPlay, Team } from '@/types';
import {
  capMoments, clinchLevel, detectMoments, momentHasConfetti,
  type Moment, type MomentState,
} from '@/lib/engine/moments';

/* ─── A hand-built league: 2 conferences x 4 divisions x 4 teams ─── */

const DIVS = ['North', 'South', 'East', 'West'] as const;
const USER = 'AC-North-0';
const RIVAL = 'AC-North-1';
const OTHER = 'AC-South-0';
const NC_TEAM = 'NC-East-0';

function makeTeams(wins: Record<string, number> = {}): Team[] {
  const teams: Team[] = [];
  for (const conference of ['AC', 'NC'] as const) {
    for (const division of DIVS) {
      for (let i = 0; i < 4; i++) {
        const id = `${conference}-${division}-${i}`;
        const w = wins[id] ?? 5;
        teams.push({
          id, city: `City ${id}`, name: `Team ${id}`, abbreviation: id, conference, division,
          record: { wins: w, losses: 10 - w, ties: 0, pointsFor: 0, pointsAgainst: 0, streak: 0, divisionWins: 0, divisionLosses: 0, homeWins: 0, homeLosses: 0 },
        } as unknown as Team);
      }
    }
  }
  return teams;
}

/** One player per team carries the team's overall. */
function makePlayers(teams: Team[], ovr: Record<string, number> = {}) {
  return teams.map(t => ({ id: `p-${t.id}`, teamId: t.id, ratings: { overall: ovr[t.id] ?? 75 } })) as unknown as MomentState['players'];
}

/** Scoring plays from [quarter, time, 'u' | 'o', points]; the user is the home team unless told otherwise. */
type PlaySpec = [number, string, 'u' | 'o', number, string?];

function game(id: string, week: number, opp: string, plays: PlaySpec[], opts: { userHome?: boolean; played?: boolean } = {}): GameResult {
  const userHome = opts.userHome ?? true;
  let home = 0, away = 0;
  const scoringPlays: ScoringPlay[] = plays.map(([quarter, timeLeft, who, points, description]) => {
    const forHome = (who === 'u') === userHome;
    if (forHome) home += points; else away += points;
    return { quarter, timeLeft, teamId: who === 'u' ? USER : opp, points, description: description ?? 'score', score: [away, home] };
  });
  return {
    id, week, season: 2026,
    homeTeamId: userHome ? USER : opp, awayTeamId: userHome ? opp : USER,
    homeScore: home, awayScore: away, played: opts.played ?? true, playerStats: {}, scoringPlays,
  };
}

function state(over: Partial<MomentState> = {}): MomentState {
  const teams = over.teams ?? makeTeams();
  return {
    season: 2026, userTeamId: USER, teams, players: makePlayers(teams),
    schedule: [], playoffBracket: null, playoffSeeds: null, champions: [],
    ...over,
  };
}

/** prev has the game unplayed, next has it played. */
function simmed(g: GameResult, over: Partial<MomentState> = {}, prevOver: Partial<MomentState> = {}): Moment[] {
  const unplayed = { ...g, played: false, homeScore: 0, awayScore: 0, scoringPlays: undefined };
  const prior = over.schedule ?? [];
  return detectMoments(
    state({ ...over, ...prevOver, schedule: [...prior, unplayed] }),
    state({ ...over, schedule: [...prior, g] }),
  );
}

const kinds = (ms: Moment[]) => ms.map(m => m.kind);

/* A plain 10-point win: no moment. */
const PLAIN_WIN: PlaySpec[] = [[1, '9:00', 'u', 7], [2, '4:00', 'o', 7], [3, '8:00', 'u', 7], [4, '6:00', 'u', 3]];

describe('detectMoments: ordinary results', () => {
  it('says nothing about a normal win', () => {
    expect(simmed(game('g1', 6, OTHER, PLAIN_WIN))).toEqual([]);
  });
  it('says nothing about a normal loss', () => {
    expect(simmed(game('g1', 6, OTHER, [[1, '9:00', 'o', 7], [3, '8:00', 'o', 7], [4, '6:00', 'u', 3]]))).toEqual([]);
  });
  it('ignores games that were already played before the sim', () => {
    const g = game('g1', 6, OTHER, [[4, '0:02', 'u', 3]]);
    expect(detectMoments(state({ schedule: [g] }), state({ schedule: [g] }))).toEqual([]);
  });
  it('ignores games the user was not in', () => {
    const g = { ...game('g1', 6, OTHER, [[4, '0:02', 'u', 3]]), homeTeamId: NC_TEAM };
    g.scoringPlays = g.scoringPlays!.map(p => ({ ...p, teamId: NC_TEAM }));
    expect(simmed(g)).toEqual([]);
  });
  it('returns nothing for a spectator league or across a season change', () => {
    const g = game('g1', 6, OTHER, [[4, '0:02', 'u', 3]]);
    expect(detectMoments(state({ schedule: [] }), { ...state({ schedule: [g] }), isSpectator: true })).toEqual([]);
    expect(detectMoments(state({ season: 2025 }), state({ schedule: [g] }))).toEqual([]);
  });
});

describe('walk-off', () => {
  it('fires on a go-ahead score in the last 30 seconds', () => {
    const ms = simmed(game('g1', 6, OTHER, [[1, '9:00', 'u', 7], [3, '5:00', 'o', 7], [4, '0:02', 'u', 3, 'J. Carter 41-yard field goal']]));
    expect(kinds(ms)).toEqual(['walkoff']);
    expect(ms[0]).toMatchObject({ size: 'big', tone: 'win', userScore: 10, oppScore: 7, opponentId: OTHER, gameId: 'g1' });
    expect(ms[0].headline).toBe('WALK-OFF! J. Carter 41-yard field goal at 0:02');
  });
  it('fires when the last score flips a deficit, as the away team', () => {
    const ms = simmed(game('g1', 6, OTHER, [[2, '9:00', 'o', 10], [3, '5:00', 'u', 7], [4, '0:30', 'u', 7]], { userHome: false }));
    expect(kinds(ms)).toEqual(['walkoff']);
    expect(ms[0]).toMatchObject({ userScore: 14, oppScore: 10 });
  });
  it('fires on an overtime winner at any time on the clock', () => {
    const ms = simmed(game('g1', 6, OTHER, [[1, '9:00', 'u', 7], [3, '5:00', 'o', 7], [5, '6:41', 'u', 3, 'J. Carter 33-yard field goal']]));
    expect(kinds(ms)).toEqual(['walkoff']);
    expect(ms[0].headline).toContain('in overtime');
  });
  it('does not fire at 0:31', () => {
    expect(simmed(game('g1', 6, OTHER, [[1, '9:00', 'u', 7], [3, '5:00', 'o', 7], [4, '0:31', 'u', 3]]))).toEqual([]);
  });
  it('does not fire when the late score only padded a lead', () => {
    expect(simmed(game('g1', 6, OTHER, [[1, '9:00', 'u', 7], [4, '0:05', 'u', 3]]))).toEqual([]);
  });
  it('does not fire when the opponent scored after it', () => {
    const ms = simmed(game('g1', 6, OTHER, [[4, '0:20', 'u', 3], [4, '0:01', 'o', 7]]));
    expect(kinds(ms)).toEqual(['heartbreak']);
  });
  it('does not fire on a late score in the 3rd quarter', () => {
    expect(simmed(game('g1', 6, OTHER, [[1, '9:00', 'o', 3], [3, '0:02', 'u', 7]]))).toEqual([]);
  });
});

describe('comeback', () => {
  it('fires after trailing by 14', () => {
    const ms = simmed(game('g1', 6, OTHER, [[1, '9:00', 'o', 7], [2, '9:00', 'o', 7], [3, '9:00', 'u', 7], [3, '2:00', 'u', 7], [4, '8:00', 'u', 3]]));
    expect(kinds(ms)).toEqual(['comeback']);
    expect(ms[0]).toMatchObject({ size: 'big', deficit: 14 });
  });
  it('does not fire after trailing by 13', () => {
    expect(simmed(game('g1', 6, OTHER, [[1, '9:00', 'o', 7], [2, '9:00', 'o', 6], [3, '9:00', 'u', 7], [4, '8:00', 'u', 7]]))).toEqual([]);
  });
  it('does not fire when the user trailed by 14 and lost', () => {
    expect(simmed(game('g1', 6, OTHER, [[1, '9:00', 'o', 14], [3, '9:00', 'u', 7]]))).toEqual([]);
  });
});

describe('upset', () => {
  const upsetState = (gap: number) => {
    const teams = makeTeams();
    return { teams, players: makePlayers(teams, { [OTHER]: 75 + gap }) };
  };
  it('fires when the user beats a team 4 OVR better', () => {
    const ms = simmed(game('g1', 6, OTHER, PLAIN_WIN), upsetState(4));
    expect(kinds(ms)).toEqual(['upset']);
    expect(ms[0].size).toBe('medium');
  });
  it('does not fire at 3 OVR', () => {
    expect(simmed(game('g1', 6, OTHER, PLAIN_WIN), upsetState(3))).toEqual([]);
  });
  it('does not fire when the better team beats the user', () => {
    expect(simmed(game('g1', 6, OTHER, [[1, '9:00', 'o', 14], [3, '9:00', 'u', 7]]), upsetState(6))).toEqual([]);
  });
});

describe('rivalry win', () => {
  it('fires on a win over a division rival', () => {
    const ms = simmed(game('g1', 6, RIVAL, PLAIN_WIN));
    expect(kinds(ms)).toEqual(['rivalry']);
    expect(ms[0].size).toBe('small');
  });
  it('does not fire on a loss to a division rival', () => {
    expect(simmed(game('g1', 6, RIVAL, [[1, '9:00', 'o', 14], [3, '9:00', 'u', 7]]))).toEqual([]);
  });
  it('does not fire against the same division name in the other conference', () => {
    expect(simmed(game('g1', 6, 'NC-North-1', PLAIN_WIN))).toEqual([]);
  });
});

describe('win streak', () => {
  const priorWins = (n: number) => Array.from({ length: n }, (_, i) => game(`w${i}`, i + 1, OTHER, PLAIN_WIN));
  it.each([5, 8, 10])('fires on straight win number %i', (n) => {
    const ms = simmed(game('g', n, NC_TEAM, PLAIN_WIN), { schedule: priorWins(n - 1) });
    expect(kinds(ms)).toEqual(['streak']);
    expect(ms[0]).toMatchObject({ size: 'medium', streak: n });
  });
  it.each([4, 6, 9, 11])('does not fire on straight win number %i', (n) => {
    expect(simmed(game('g', n, NC_TEAM, PLAIN_WIN), { schedule: priorWins(n - 1) })).toEqual([]);
  });
  it('restarts the count after a loss', () => {
    const schedule = [...priorWins(3), game('loss', 4, OTHER, [[1, '9:00', 'o', 14]]), game('w5', 5, OTHER, PLAIN_WIN)];
    expect(simmed(game('g', 6, NC_TEAM, PLAIN_WIN), { schedule })).toEqual([]);
  });
  it('catches a milestone passed in the middle of a multi-week sim', () => {
    const before = priorWins(4);
    const fifth = game('g5', 5, NC_TEAM, PLAIN_WIN);
    const sixth = game('g6', 6, NC_TEAM, PLAIN_WIN);
    const ms = detectMoments(state({ schedule: before }), state({ schedule: [...before, fifth, sixth] }));
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ kind: 'streak', gameId: 'g5', streak: 5 });
  });
});

describe('clinch', () => {
  /** One unplayed game left for every team, so a win total can still be caught. */
  const oneLeft = (teams: Team[]): GameResult[] =>
    teams.filter((_, i) => i % 2 === 0).map((t, i) => ({
      id: `left-${i}`, week: 18, season: 2026, homeTeamId: t.id, awayTeamId: teams[teams.indexOf(t) + 1].id,
      homeScore: 0, awayScore: 0, played: false, playerStats: {},
    }));

  it('reads playoff, division and top seed from the standings rule', () => {
    const none = makeTeams();
    expect(clinchLevel(state({ teams: none, schedule: oneLeft(none) }))).toBeNull();

    // 9 wins: only the 6 division winners-in-waiting at 9+ could pass, so a spot is safe, the division is not.
    const wins: Record<string, number> = { [USER]: 9, [RIVAL]: 9 };
    for (const id of ['AC-South-0', 'AC-South-1', 'AC-East-0', 'AC-East-1', 'AC-West-0']) wins[id] = 9;
    const playoff = makeTeams(wins);
    expect(clinchLevel(state({ teams: playoff, schedule: oneLeft(playoff) }))).toBe('playoff');

    const division = makeTeams({ [USER]: 9, [OTHER]: 10 });
    expect(clinchLevel(state({ teams: division, schedule: oneLeft(division) }))).toBe('division');

    const top = makeTeams({ [USER]: 10 });
    expect(clinchLevel(state({ teams: top, schedule: oneLeft(top) }))).toBe('topSeed');
  });

  it('does not clinch on a one-game lead with a game left', () => {
    const teams = makeTeams({ [USER]: 6 });
    expect(clinchLevel(state({ teams, schedule: oneLeft(teams) }))).toBeNull();
  });

  it('fires once, for the level reached in this sim', () => {
    // Division rivals sit at 7 with a game left: 8 wins can still be tied, 9 cannot.
    const rivals = { 'AC-North-1': 7, 'AC-North-2': 7, 'AC-North-3': 7 };
    const before = makeTeams({ ...rivals, [USER]: 8, [OTHER]: 10 });
    const after = makeTeams({ ...rivals, [USER]: 9, [OTHER]: 10 });
    const g = game('g1', 17, NC_TEAM, PLAIN_WIN);
    const rest = oneLeft(after).filter(x => x.homeTeamId !== USER && x.awayTeamId !== USER);
    const ms = detectMoments(
      state({ teams: before, schedule: [...rest, { ...g, played: false }] }),
      state({ teams: after, schedule: [...rest, g] }),
    );
    expect(kinds(ms)).toEqual(['clinch']);
    expect(ms[0]).toMatchObject({ size: 'big', clinchLevel: 'division', headline: 'DIVISION CHAMPS' });
  });

  it('does not fire again for a level already held', () => {
    const teams = makeTeams({ [USER]: 9, [OTHER]: 10 });
    const g = game('g1', 17, NC_TEAM, PLAIN_WIN);
    const rest = oneLeft(teams).filter(x => x.homeTeamId !== USER && x.awayTeamId !== USER);
    expect(detectMoments(
      state({ teams, schedule: [...rest, { ...g, played: false }] }),
      state({ teams, schedule: [...rest, g] }),
    )).toEqual([]);
  });

  it('takes the level from the seeds once the bracket is set', () => {
    const teams = makeTeams();
    const seeds = (order: string[]) => ({ AC: order, NC: [] });
    expect(clinchLevel(state({ teams, playoffSeeds: seeds([USER]) }))).toBe('topSeed');
    expect(clinchLevel(state({ teams, playoffSeeds: seeds(['a', 'b', 'c', USER]) }))).toBe('division');
    expect(clinchLevel(state({ teams, playoffSeeds: seeds(['a', 'b', 'c', 'd', 'e', USER]) }))).toBe('playoff');
    expect(clinchLevel(state({ teams, playoffSeeds: seeds(['a', 'b', 'c', 'd', 'e', 'f', 'g']) }))).toBeNull();
  });

  it('fires when a sim to the playoffs seeds the user in on a tiebreak', () => {
    const teams = makeTeams();
    const ms = detectMoments(state({ teams }), state({ teams, playoffSeeds: { AC: ['a', 'b', 'c', 'd', 'e', 'f', USER], NC: [] } }));
    expect(kinds(ms)).toEqual(['clinch']);
    expect(ms[0].clinchLevel).toBe('playoff');
  });
});

/* ─── Playoffs ─── */

function matchup(id: string, round: number, opp: string): PlayoffMatchup {
  return {
    id, round, conference: round === 4 ? 'Championship' : 'AC', homeTeamId: USER, awayTeamId: opp,
    homeSeed: 1, awaySeed: 2, homeScore: null, awayScore: null, winnerId: null,
  };
}
const SEEDED = { playoffSeeds: { AC: ['x', USER], NC: [] as string[] } };

describe('playoff win, champion, heartbreak', () => {
  it('fires a big playoff win for any playoff win', () => {
    const g = { ...game('ac-wc-1', 99, OTHER, PLAIN_WIN) };
    const ms = simmed(g, { ...SEEDED, playoffBracket: [matchup('ac-wc-1', 1, OTHER)] });
    expect(kinds(ms)).toEqual(['playoffWin']);
    expect(ms[0]).toMatchObject({ size: 'big', isPlayoff: true, playoffRound: 1, week: 101, headline: 'WILD CARD WIN' });
  });

  it('does not call a division-rival playoff win a rivalry win or count it toward a streak', () => {
    const prior = Array.from({ length: 4 }, (_, i) => game(`w${i}`, i + 1, OTHER, PLAIN_WIN));
    const ms = simmed(game('ac-wc-1', 99, RIVAL, PLAIN_WIN), { ...SEEDED, schedule: prior, playoffBracket: [matchup('ac-wc-1', 1, RIVAL)] });
    expect(ms).toHaveLength(1);
    expect(ms[0].kind).toBe('playoffWin');
    expect(ms[0].also).toEqual([]);
  });

  it('fires a huge champion moment, not a playoff win, on the title', () => {
    const g = game('championship', 99, NC_TEAM, PLAIN_WIN);
    const ms = simmed(
      g,
      { ...SEEDED, playoffBracket: [matchup('championship', 4, NC_TEAM)], champions: [{ season: 2026, teamId: USER }] },
      { champions: [] },
    );
    expect(kinds(ms)).toEqual(['champion']);
    expect(ms[0]).toMatchObject({ size: 'huge', tone: 'win', headline: '2026 CHAMPIONS' });
    expect(ms[0].also).not.toContain('playoffWin');
  });

  it('does not fire champion when someone else won the title', () => {
    const g = game('championship', 99, NC_TEAM, [[1, '9:00', 'o', 14], [3, '9:00', 'u', 7]]);
    const ms = simmed(
      g,
      { ...SEEDED, playoffBracket: [matchup('championship', 4, NC_TEAM)], champions: [{ season: 2026, teamId: NC_TEAM }] },
      { champions: [] },
    );
    expect(kinds(ms)).toEqual(['heartbreak']);
  });

  it('does not replay champion for a title already on the books', () => {
    const g = game('championship', 99, NC_TEAM, PLAIN_WIN);
    const s = state({ ...SEEDED, schedule: [g], playoffBracket: [matchup('championship', 4, NC_TEAM)], champions: [{ season: 2026, teamId: USER }] });
    expect(detectMoments(s, s)).toEqual([]);
  });

  it('fires heartbreak on any playoff loss', () => {
    const g = game('ac-div-1', 99, OTHER, [[1, '9:00', 'o', 14], [3, '9:00', 'u', 7]]);
    const ms = simmed(g, { ...SEEDED, playoffBracket: [matchup('ac-div-1', 2, OTHER)] });
    expect(kinds(ms)).toEqual(['heartbreak']);
    expect(ms[0]).toMatchObject({ size: 'medium', tone: 'sombre', headline: 'Season over in the Divisional Round' });
  });

  it('fires heartbreak on a regular-season loss to a last-second score, and not on a normal loss', () => {
    const ms = simmed(game('g1', 6, OTHER, [[1, '9:00', 'u', 7], [4, '0:03', 'o', 8, 'T. Reed 12-yard touchdown pass']]));
    expect(kinds(ms)).toEqual(['heartbreak']);
    expect(ms[0].tone).toBe('sombre');
    expect(simmed(game('g1', 6, OTHER, [[1, '9:00', 'u', 7], [4, '0:45', 'o', 8]]))).toEqual([]);
  });
});

describe('confetti', () => {
  it('never plays for heartbreak, whatever its size', () => {
    const g = game('ac-div-1', 99, OTHER, [[1, '9:00', 'u', 7], [3, '9:00', 'o', 7], [5, '3:00', 'o', 3]]);
    const [m] = simmed(g, { ...SEEDED, playoffBracket: [matchup('ac-div-1', 2, OTHER)] });
    expect(m.kind).toBe('heartbreak');
    expect(momentHasConfetti(m)).toBe(false);
    expect(momentHasConfetti({ ...m, size: 'big' })).toBe(false);
    expect(momentHasConfetti({ ...m, size: 'huge' })).toBe(false);
  });
  it('plays for big and huge wins only', () => {
    expect(momentHasConfetti({ tone: 'win', size: 'huge' })).toBe(true);
    expect(momentHasConfetti({ tone: 'win', size: 'big' })).toBe(true);
    expect(momentHasConfetti({ tone: 'win', size: 'medium' })).toBe(false);
    expect(momentHasConfetti({ tone: 'win', size: 'small' })).toBe(false);
  });
});

describe('one moment per game, ordering and the cap', () => {
  it('folds every other kind a game qualifies for into `also`', () => {
    const teams = makeTeams();
    const ms = simmed(
      game('g1', 6, RIVAL, [[1, '9:00', 'o', 14], [3, '9:00', 'u', 7], [4, '9:00', 'u', 6], [4, '0:01', 'u', 3]]),
      { teams, players: makePlayers(teams, { [RIVAL]: 82 }) },
    );
    expect(ms).toHaveLength(1);
    expect(ms[0].kind).toBe('walkoff');
    expect(ms[0].also).toEqual(['comeback', 'upset', 'rivalry']);
    expect(ms[0].deficit).toBe(14);
  });

  it('orders by size, then by when it happened', () => {
    const rivalry = game('g1', 5, RIVAL, PLAIN_WIN);
    const walkoff = game('g2', 6, OTHER, [[4, '0:02', 'u', 3]]);
    const comeback = game('g3', 7, OTHER, [[1, '9:00', 'o', 14], [3, '9:00', 'u', 7], [4, '9:00', 'u', 8]]);
    const ms = detectMoments(state(), state({ schedule: [comeback, rivalry, walkoff] }));
    expect(ms.map(m => m.gameId)).toEqual(['g2', 'g3', 'g1']);
  });

  it('caps a sim at 3 cards, folding the extras into one "also" card', () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}` })) as Moment[];
    expect(capMoments(mk(0))).toEqual({ cards: [], also: [] });
    expect(capMoments(mk(3)).cards).toHaveLength(3);
    expect(capMoments(mk(3)).also).toHaveLength(0);
    const five = capMoments(mk(5));
    expect(five.cards.map(m => m.id)).toEqual(['m0', 'm1']);
    expect(five.also.map(m => m.id)).toEqual(['m2', 'm3', 'm4']);
    expect(five.cards.length + (five.also.length ? 1 : 0)).toBe(3);
  });
});
