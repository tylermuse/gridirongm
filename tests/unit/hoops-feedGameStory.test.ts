/**
 * News feed game stories (Hoops parity PR 4).
 *
 * Seen live: "blew past" on 135-129, 151-145, 132-129 and 159-152, because any
 * 130-point night counted as a big game; and one game listed twice, once as a
 * Statement and once as an Upset.
 */
import { describe, it, expect } from 'vitest';
import {
  buildFeed, gameStoryHeadline, pickGameStory, BLOWOUT_MARGIN, type FeedItem,
} from '../../apps/bs-basketball/src/lib/feed/buildFeed';
import { createNewBasketballLeague } from '../../apps/bs-basketball/src/lib/league/createLeague';
import { simThroughDay } from '../../apps/bs-basketball/src/lib/sim/simRange';
import type { BasketballTeam } from '@bs/sport-basketball';

type League = ReturnType<typeof createNewBasketballLeague>;

const GAME_STORY_KINDS = new Set(['upset', 'big_game', 'rivalry', 'shootout']);
const conference = (t: BasketballTeam) => t.sportData.conference;
const division = (t: BasketballTeam) => t.sportData.division;

/**
 * A fresh league where every team has a distinct record, so conference rank is
 * known: teams earlier in `league.teams` are better.
 */
function rankedLeague(seed: string): League {
  const league = createNewBasketballLeague({ rngSeed: seed });
  const n = league.teams.length;
  return {
    ...league,
    teams: league.teams.map((t, i) => ({ ...t, record: { ...t.record, wins: n - i, losses: i } })),
  } as League;
}

/** Mark the first unplayed game between two teams as final, with no box score. */
function finish(league: League, winnerId: string, loserId: string, winnerScore: number, loserScore: number): { league: League; gameId: string } {
  const game = league.games.find(g =>
    g.status === 'scheduled' &&
    ((g.homeTeamId === winnerId && g.awayTeamId === loserId) || (g.homeTeamId === loserId && g.awayTeamId === winnerId)));
  if (!game) throw new Error('no game between those teams');
  const homeWon = game.homeTeamId === winnerId;
  const finalScore = { home: homeWon ? winnerScore : loserScore, away: homeWon ? loserScore : winnerScore };
  return {
    league: { ...league, games: league.games.map(g => (g.id === game.id ? { ...g, status: 'played' as const, finalScore } : g)) } as League,
    gameId: game.id,
  };
}

const storiesFor = (feed: FeedItem[], gameId: string) =>
  feed.filter(i => i.gameId === gameId && GAME_STORY_KINDS.has(i.kind));

/** Two teams from different conferences: no upset, no division beat. */
function crossConferencePair(league: League): [BasketballTeam, BasketballTeam] {
  const teams = league.teams as BasketballTeam[];
  const a = teams[0];
  return [a, teams.find(t => conference(t) !== conference(a))!];
}

describe('pickGameStory', () => {
  it('does not call a close, high-scoring game a blowout', () => {
    for (const [w, l] of [[135, 129], [151, 145], [132, 129], [159, 152]]) {
      expect(pickGameStory({ winnerScore: w, loserScore: l })).not.toBe('big_game');
    }
    // Both teams past 130 and a single-digit margin is a shootout.
    expect(pickGameStory({ winnerScore: 151, loserScore: 145 })).toBe('shootout');
    expect(pickGameStory({ winnerScore: 159, loserScore: 152 })).toBe('shootout');
    // 130 for the winner alone is an ordinary night.
    expect(pickGameStory({ winnerScore: 135, loserScore: 129 })).toBeNull();
    expect(pickGameStory({ winnerScore: 132, loserScore: 129 })).toBeNull();
  });

  it('calls a blowout only from a 20-point margin up', () => {
    expect(BLOWOUT_MARGIN).toBe(20);
    expect(pickGameStory({ winnerScore: 140, loserScore: 110 })).toBe('big_game');
    expect(pickGameStory({ winnerScore: 120, loserScore: 100 })).toBe('big_game');
    expect(pickGameStory({ winnerScore: 119, loserScore: 100 })).toBeNull();
    // A low-scoring rout still counts; a 130-point win by 19 does not.
    expect(pickGameStory({ winnerScore: 98, loserScore: 70 })).toBe('big_game');
    expect(pickGameStory({ winnerScore: 131, loserScore: 112 })).toBeNull();
  });

  it('picks the strongest kind: upset, then blowout, then division beat, then shootout', () => {
    expect(pickGameStory({ winnerScore: 140, loserScore: 110, upset: true, rivalryBeat: true })).toBe('upset');
    expect(pickGameStory({ winnerScore: 140, loserScore: 110, rivalryBeat: true })).toBe('big_game');
    expect(pickGameStory({ winnerScore: 141, loserScore: 139, rivalryBeat: true })).toBe('rivalry');
    expect(pickGameStory({ winnerScore: 141, loserScore: 139 })).toBe('shootout');
  });
});

describe('gameStoryHeadline', () => {
  it('keeps "blew past" for blowouts and words shootouts by the margin', () => {
    expect(gameStoryHeadline('big_game', 'Denver Nuggets', 'Utah Jazz', 140, 110)).toBe('Denver Nuggets blew past Utah Jazz, 140–110');
    expect(gameStoryHeadline('shootout', 'Denver Nuggets', 'Utah Jazz', 151, 145)).toBe('Denver Nuggets outlasted Utah Jazz in a shootout, 151–145');
    expect(gameStoryHeadline('shootout', 'Denver Nuggets', 'Utah Jazz', 133, 131)).toBe('Denver Nuggets edged Utah Jazz in a shootout, 133–131');
  });
});

describe('buildFeed game stories', () => {
  it('135-129 is not "blew past"; 140-110 is', () => {
    const base = rankedLeague('feed-story-verbs');
    const [a, b] = crossConferencePair(base);
    const close = finish(base, a.id, b.id, 135, 129);
    const rout = finish(close.league, a.id, b.id, 140, 110);
    const feed = buildFeed(rout.league);

    expect(storiesFor(feed, close.gameId)).toHaveLength(0);
    expect(feed.some(i => i.gameId === close.gameId && /blew past/.test(i.headline))).toBe(false);

    const routStories = storiesFor(feed, rout.gameId);
    expect(routStories).toHaveLength(1);
    expect(routStories[0].kind).toBe('big_game');
    expect(routStories[0].id).toBe(`big-${rout.gameId}`);
    expect(routStories[0].headline).toBe(`${a.city} ${a.name} blew past ${b.city} ${b.name}, 140–110`);
  });

  it('a shootout gets its own wording and keeps the id the game always had', () => {
    const base = rankedLeague('feed-story-shootout');
    const [a, b] = crossConferencePair(base);
    const { league, gameId } = finish(base, a.id, b.id, 151, 145);
    const stories = storiesFor(buildFeed(league), gameId);
    expect(stories).toHaveLength(1);
    expect(stories[0].kind).toBe('shootout');
    expect(stories[0].id).toBe(`big-${gameId}`);
    expect(stories[0].headline).toMatch(/outlasted .* in a shootout, 151–145$/);
    expect(stories[0].headline).not.toMatch(/blew past/);
  });

  it('an upset that is also a blowout is listed once, as the upset', () => {
    const base = rankedLeague('feed-story-upset');
    const teams = base.teams as BasketballTeam[];
    const favourite = teams[0]; // best record in its conference
    const underdog = [...teams].reverse().find(t => conference(t) === conference(favourite))!;
    const { league, gameId } = finish(base, underdog.id, favourite.id, 140, 110);
    const stories = storiesFor(buildFeed(league), gameId);
    expect(stories).toHaveLength(1);
    expect(stories[0].kind).toBe('upset');
    expect(stories[0].id).toBe(`upset-${gameId}`);
    expect(stories[0].headline).toMatch(/stunned #1 /);
  });

  it('a division nailbiter between 130-point teams is one Rivalry item, not also a shootout', () => {
    const base = rankedLeague('feed-story-rivalry');
    const teams = base.teams as BasketballTeam[];
    // The better-ranked team wins, so this is not an upset.
    const winner = teams[0];
    const loser = teams.find(t => t.id !== winner.id && division(t) === division(winner))!;
    const { league, gameId } = finish(base, winner.id, loser.id, 136, 134);
    const stories = storiesFor(buildFeed(league), gameId);
    expect(stories).toHaveLength(1);
    expect(stories[0].kind).toBe('rivalry');
    expect(stories[0].id).toBe(`rivalry-${gameId}`);
  });

  it('after a month of games: one story per game, and no "blew past" under 20', () => {
    const league = simThroughDay(createNewBasketballLeague({ rngSeed: 'feed-story-month' }), 30).league as League;
    const feed = buildFeed(league);
    const stories = feed.filter(i => i.gameId && GAME_STORY_KINDS.has(i.kind));
    expect(stories.length).toBeGreaterThan(0);

    const perGame = new Map<string, number>();
    for (const s of stories) perGame.set(s.gameId!, (perGame.get(s.gameId!) ?? 0) + 1);
    expect(Math.max(...perGame.values())).toBe(1);

    const gameById = new Map(league.games.map(g => [g.id as string, g]));
    const blowouts = feed.filter(i => /blew past/.test(i.headline));
    expect(blowouts.length).toBeGreaterThan(0);
    for (const b of blowouts) {
      const s = gameById.get(b.gameId!)!.finalScore!;
      expect(Math.abs(s.home - s.away)).toBeGreaterThanOrEqual(BLOWOUT_MARGIN);
    }
  });
});
