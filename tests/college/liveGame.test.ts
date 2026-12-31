/**
 * A game played live (docs/college/NEXT-BUILD.md step 20b): the headless
 * session behind the live game page, and the week sim recording its result.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { createLiveSession, liveGameSetup, type LiveSession, type LiveSetup } from '@/../apps/bs-college-football/src/lib/league/liveGame';
import { collegePregameFacts, matchupRanks, weekScores } from '@/../apps/bs-college-football/src/lib/league/liveWeek';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { rngFor } from '@/../apps/bs-college-football/src/lib/league/random';
import { dressedRoster, simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import type { LeagueState } from '@/../apps/bs-college-football/src/lib/league/types';
import type { PlayEvent } from '@bs/sport-football/sim/playByPlay';
import type { PlayCallType } from '@bs/sport-football/sim/playCall';
import { DEFENSIVE_LOOKS } from '@bs/sport-football/sim/defensiveLooks';
import { generateTemplatedPregame } from '@bs/sport-football/sim/pregameShow';

const roster = rosterJson as unknown as RosterFile;
let league: LeagueState;
let setup: LiveSetup;
beforeAll(() => {
  league = createLeague({ seed: 2026, userProgramId: 'bois', roster, now: 1_000 });
  // Boise State may open on a bye: play on until its next game is the next week.
  for (let i = 0; i < 3 && !liveGameSetup(league); i++) league = applyPatch(league, simWeek(league)!.patch);
  setup = liveGameSetup(league)!;
});
const dice = (tag = 'live') => rngFor(league.meta.seed, setup.season, setup.week, tag);

/** A coach who calls something sensible on every snap that is theirs. */
function coachOut(session: LiveSession, seed: number): PlayEvent[] {
  const r = rngFor(seed, 1, 1, 'coach');
  const out: PlayEvent[] = [];
  for (let guard = 0; guard < 4000 && !session.finished(); guard++) {
    let call: PlayCallType | undefined;
    if (session.needsCall()) {
      const s = session.coachState()!;
      if (s.awaitingKickoffChoice) call = 'regular_kick';
      else if (s.awaitingXpChoice) call = r() < 0.2 ? 'two_point' : 'extra_point';
      else if (s.awaitingTwoPointCall) call = r() < 0.5 ? 'run' : 'pass_short';
      else if (s.down === 4) call = s.fieldPos >= 63 ? 'field_goal' : s.overtime ? 'pass_short' : 'punt';
      else call = (['run', 'pass_short', 'pass_deep', 'play_action'] as const)[Math.floor(r() * 4)];
    }
    const ev = session.next(call);
    if (ev) out.push(ev);
  }
  return out;
}
const total = (stats: Record<string, Record<string, number | undefined>>, ids: Set<string>, key: string) =>
  Object.entries(stats).filter(([id]) => ids.has(id)).reduce((s, [, line]) => s + (line[key] ?? 0), 0);

describe('live game setup', () => {
  it('is the user\'s next game, with both teams dressed as the week sim dresses them', () => {
    expect(setup.week).toBe(league.meta.week + 1);
    expect([setup.game.homeId, setup.game.awayId]).toContain('bois');
    expect(setup.userSide).toBe(setup.game.homeId === 'bois' ? 'home' : 'away');
    const byId = new Map(league.players.map(p => [p.id, p]));
    if (setup.week === 1) expect(setup.home.depthChart).toEqual(dressedRoster(setup.homeProgram, byId).depthChart);
    expect(setup.home.players).toHaveLength(49);
    expect(setup.away.players).toHaveLength(49);
    expect(setup.rules.live.overtime).toBe('college');
  });

  it('is null once the regular season is over', () => {
    expect(liveGameSetup({ ...league, meta: { ...league.meta, phase: 'postseason' } })).toBeNull();
  });
});

describe('a watched game', () => {
  it('plays the same game every time, to a winner', () => {
    const a = createLiveSession(setup, dice()), b = createLiveSession(setup, dice());
    const ea: PlayEvent[] = [];
    for (let ev = a.next(); ev; ev = a.next()) ea.push(ev);
    expect(a.finished()).toBe(true);
    expect(b.drain().map(e => e.description)).toEqual(ea.map(e => e.description));
    const out = a.outcome();
    expect(out).toEqual(b.outcome());
    expect(out.homeScore).not.toBe(out.awayScore);
    expect(ea[ea.length - 1].homeScore).toBe(out.homeScore);
    expect(ea[ea.length - 1].awayScore).toBe(out.awayScore);
    expect(out.scoringPlays.reduce((s, p) => s + p.points, 0)).toBe(out.homeScore + out.awayScore);
  });
});

describe('Live Coach', () => {
  it('takes the game over from the play shown, and waits for the player\'s calls', () => {
    const session = createLiveSession(setup, dice());
    const shown: PlayEvent[] = [];
    for (let i = 0; i < 40; i++) shown.push(session.next()!);
    expect(session.coaching()).toBe(false);
    session.setCalling(true);
    // The engine takes over at the next snap from scrimmage; anything before that is still the watched sim's.
    for (let i = 0; i < 6 && !session.coaching(); i++) shown.push(session.next()!);
    expect(session.coaching()).toBe(true);
    const at = shown[shown.length - 1];
    expect(session.coachState()).toMatchObject({ homeScore: at.homeScore, awayScore: at.awayScore, quarter: at.quarter });
    // With no call, nothing happens on the player's snaps.
    let waited = 0;
    for (let i = 0; i < 300 && !waited; i++) { if (session.needsCall()) { expect(session.next()).toBeNull(); waited++; } else session.next(); }
    expect(waited).toBe(1);
    const rest = coachOut(session, 7);
    expect(session.finished()).toBe(true);
    const out = session.outcome();
    expect(out.homeScore).not.toBe(out.awayScore);
    const lastEv = rest[rest.length - 1];
    expect([lastEv.homeScore, lastEv.awayScore]).toEqual([out.homeScore, out.awayScore]);
    expect(out.scoringPlays.reduce((s, p) => s + p.points, 0)).toBe(out.homeScore + out.awayScore);
    // Everyone who dressed has a line, and nobody else does.
    const dressed = new Set([...setup.home.players, ...setup.away.players].map(p => p.id));
    expect(new Set(Object.keys(out.playerStats))).toEqual(dressed);
    // Touchdowns in the box score account for the touchdowns on the board.
    const tds = out.scoringPlays.filter(p => p.points >= 6).length;
    const credited = total(out.playerStats as never, dressed, 'passTDs') + total(out.playerStats as never, dressed, 'rushTDs');
    // The Live Coach engine credits a made two-point pass or run as a touchdown in the player's line (it does in BS Football too).
    const twos = out.scoringPlays.filter(p => p.points === 2 && /two-point/i.test(p.description)).length;
    expect(credited).toBeLessThanOrEqual(tds + twos);
    expect(credited).toBeGreaterThanOrEqual(tds - 4);   // returns and defensive scores have no passer or rusher
  });

  it('after a kickoff, the receiving team has the ball', () => {
    // Switched on before the opening kickoff, and again right after a later one: the engine starts at the first snap
    // after it, with the ball where the watched sim put it and in the right hands.
    const watched = createLiveSession(setup, dice());
    const all = watched.drain();
    for (const at of [0, all.findIndex((e, i) => i > 20 && e.type === 'kickoff' && !e.isScoring && all[i + 1]?.type !== 'penalty')]) {
      const session = createLiveSession(setup, dice());
      for (let i = 0; i < at; i++) session.next();
      session.setCalling(true);
      expect(session.coaching()).toBe(false);
      expect(session.next()).toMatchObject({ type: 'kickoff', id: all[at].id });
      const snap = all.slice(at + 1).find(e => e.type !== 'kickoff')!;
      expect(session.coaching()).toBe(true);
      expect(session.coachState()).toMatchObject({ possession: snap.possession, fieldPos: snap.fieldPos, down: 1 });
      expect(session.coachState()!.possession).not.toBe(all[at].possession);   // not the team that kicked
    }
  });

  it('can be on from the first play, handed back to the engine, and finished at once', () => {
    const session = createLiveSession(setup, dice());
    session.setCalling(true);
    const first = session.next();
    expect(first?.type).toBe('kickoff');
    for (let i = 0; i < 30; i++) session.next(session.needsCall() ? 'run' : undefined);
    session.setCalling(false);
    expect(session.needsCall()).toBe(false);
    for (let i = 0; i < 20; i++) expect(session.next()).not.toBeNull();
    session.drain();
    expect(session.finished()).toBe(true);
    expect(session.outcome().homeScore).not.toBe(session.outcome().awayScore);
  });

  it('cannot be switched on once a watched game is over', () => {
    const session = createLiveSession(setup, dice());
    session.drain();
    expect(session.canCoach()).toBe(false);
    session.setCalling(true);
    expect(session.coaching()).toBe(false);
  });

  it('plays college overtime: across many coached games every one has a winner', () => {
    let overtime = 0;
    for (let i = 0; i < 40; i++) {
      const session = createLiveSession(setup, rngFor(league.meta.seed, setup.season, setup.week, `ot-${i}`));
      for (let k = 0; k < 10; k++) session.next();
      session.setCalling(true);
      const events = coachOut(session, i);
      const out = session.outcome();
      expect(session.finished()).toBe(true);
      expect(out.homeScore).not.toBe(out.awayScore);
      if (events.some(e => e.type === 'overtime')) {
        overtime++;
        const ot = events.slice(events.findIndex(e => e.type === 'overtime'));
        expect(ot.some(e => e.type === 'kickoff')).toBe(false);
      }
    }
    if (process.env.COLLEGE_LIVE_REPORT) console.info(`coached games reaching overtime: ${overtime} of 40`);
  }, 120_000);
});

describe('the week sim recording a live game', () => {
  it('records the score, box score and season stats the player watched, and plays every other game', () => {
    const session = createLiveSession(setup, dice());
    for (let k = 0; k < 60; k++) session.next();
    session.setCalling(true);
    coachOut(session, 3);
    const outcome = session.outcome();

    const result = simWeek(league, undefined, outcome)!;
    const after = applyPatch(league, result.patch);
    const saved = after.games.find(g => g.id === setup.game.id)!;
    expect(saved.played).toBe(true);
    expect([saved.homeScore, saved.awayScore]).toEqual([outcome.homeScore, outcome.awayScore]);
    const box = after.boxScores.find(b => b.id === setup.game.id)!;
    expect(box.playerStats).toEqual(outcome.playerStats);
    expect(box.scoringPlays).toEqual(outcome.scoringPlays);

    // Season totals moved by exactly this game's lines.
    const beforeRows = new Map(league.playerSeasonStats.filter(r => r.season === setup.season).map(r => [r.playerId, r as unknown as Record<string, number>]));
    const afterRows = new Map(after.playerSeasonStats.filter(r => r.season === setup.season).map(r => [r.playerId, r as unknown as Record<string, number>]));
    let checked = 0;
    for (const [id, line] of Object.entries(outcome.playerStats)) {
      for (const [stat, value] of Object.entries(line as Record<string, number>)) {
        if (!value) continue;
        expect((afterRows.get(id)?.[stat] ?? 0) - (beforeRows.get(id)?.[stat] ?? 0), `${id} ${stat}`).toBe(value);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);

    // Team lines come from the same stats.
    const homeIds = new Set(setup.home.players.map(p => p.id));
    expect(saved.home!.passYards).toBe(total(outcome.playerStats as never, homeIds, 'passYards'));
    expect(saved.home!.rushYards).toBe(total(outcome.playerStats as never, homeIds, 'rushYards'));

    // The rest of the week was played, and the standings moved for the user's program.
    const week = after.games.filter(g => g.season === setup.season && g.week === setup.week);
    expect(week.every(g => g.played)).toBe(true);
    expect(week.length).toBeGreaterThan(50);
    expect(after.meta.week).toBe(setup.week);
    const mine = (s: LeagueState) => s.standings.find(r => r.programId === 'bois' && r.season === setup.season);
    const won = (setup.userSide === 'home') === (outcome.homeScore > outcome.awayScore);
    expect((mine(after)?.wins ?? 0) - (mine(league)?.wins ?? 0)).toBe(won ? 1 : 0);
    expect((mine(after)?.losses ?? 0) - (mine(league)?.losses ?? 0)).toBe(won ? 0 : 1);
    expect(liveGameSetup(after)?.game.id).not.toBe(setup.game.id);
  });
});

describe('calling the defense, timeouts and simming ahead', () => {
  it('stops before every opponent snap for a look, and plays it once one is given', () => {
    const session = createLiveSession(setup, dice());
    session.setCalling(true);
    session.setCallingDefense(true);
    const r = rngFor(11, 1, 1, 'defense');
    let looks = 0, calls = 0;
    const events: PlayEvent[] = [];
    for (let guard = 0; guard < 4000 && !session.finished(); guard++) {
      if (session.needsDefenseCall()) {
        const s = session.coachState()!;
        expect(s.possession).not.toBe(setup.userSide);
        expect(s.offSet).toBeTruthy();
        expect(session.next()).toBeNull();   // nothing happens without a look
        const look = DEFENSIVE_LOOKS[Math.floor(r() * DEFENSIVE_LOOKS.length)];
        const ev = session.next(undefined, look)!;
        expect(ev.userDefCall).toBe(look);
        events.push(ev);
        looks++;
      } else if (session.needsCall()) {
        const s = session.coachState()!;
        const call: PlayCallType = s.awaitingKickoffChoice ? 'regular_kick' : s.awaitingXpChoice ? 'extra_point'
          : s.awaitingTwoPointCall ? 'run' : s.down === 4 ? (s.fieldPos >= 63 ? 'field_goal' : s.overtime ? 'pass_short' : 'punt') : 'run';
        const ev = session.next(call);
        if (ev) events.push(ev);
        calls++;
      } else {
        const ev = session.next();
        if (ev) events.push(ev);
      }
    }
    expect(session.finished()).toBe(true);
    expect(looks).toBeGreaterThan(30);
    expect(calls).toBeGreaterThan(30);
    expect(session.length()).toBe(events.length);
    const out = session.outcome();
    expect(out.homeScore).not.toBe(out.awayScore);
    // Switched off, the engine calls the defense itself again.
    const other = createLiveSession(setup, dice());
    other.setCalling(true); other.setCallingDefense(true);
    for (let i = 0; i < 400 && !other.needsDefenseCall(); i++) other.next(other.needsCall() ? (other.coachState()!.awaitingKickoffChoice ? 'regular_kick' : other.coachState()!.awaitingXpChoice ? 'extra_point' : 'punt') : undefined);
    expect(other.needsDefenseCall()).toBe(true);
    other.setCallingDefense(false);
    expect(other.needsDefenseCall()).toBe(false);
    expect(other.next()).not.toBeNull();
  });

  it('charges a timeout to the player\'s team between plays, and only then', () => {
    const watched = createLiveSession(setup, dice());
    for (let i = 0; i < 10; i++) watched.next();
    expect(watched.timeout()).toEqual([]);   // no engine yet: nothing to charge

    const session = createLiveSession(setup, dice());
    session.setCalling(true);
    session.setCallingDefense(true);
    for (let i = 0; i < 400 && !session.needsDefenseCall(); i++) {
      const s = session.coachState();
      session.next(session.needsCall() ? (s!.awaitingKickoffChoice ? 'regular_kick' : s!.awaitingXpChoice ? 'extra_point' : s!.down === 4 ? 'punt' : 'run') : undefined);
    }
    const before = session.coachState()!;
    const mine = (s: typeof before) => (setup.userSide === 'home' ? s.homeTimeouts : s.awayTimeouts);
    const had = mine(before), count = session.length();
    const made = session.timeout(0);
    expect(made.length).toBeGreaterThan(0);
    expect(made[0].description).toMatch(/timeout called/i);   // the engine writes a timeout as a no-gain line
    expect(mine(session.coachState()!)).toBe(had - 1);
    expect(session.length()).toBe(count + made.length);
    expect(session.needsDefenseCall()).toBe(true);   // still the same snap to call
    session.timeout(0); session.timeout(0);
    expect(mine(session.coachState()!)).toBe(Math.max(0, had - 3));
    if (had <= 3) expect(session.timeout(0)).toEqual([]);   // none left
  });

  it('sims to the end of the quarter, watched or coached, and the game carries on from there', () => {
    const watched = createLiveSession(setup, dice());
    for (let i = 0; i < 12; i++) watched.next();
    const made = watched.simQuarter();
    expect(made.length).toBeGreaterThan(5);
    expect(made.slice(0, -1).every(e => e.quarter === 1)).toBe(true);
    expect(made[made.length - 1].quarter).toBe(2);
    expect(watched.peek()?.quarter).toBe(2);
    // It is the same game the watched sim would have shown.
    const all = createLiveSession(setup, dice()).drain();
    expect(made.map(e => e.id)).toEqual(all.slice(12, 12 + made.length).map(e => e.id));
    expect(watched.length()).toBe(all.length);

    const session = createLiveSession(setup, dice());
    session.setCalling(true);
    for (let i = 0; i < 20; i++) session.next(session.needsCall() ? (session.coachState()!.awaitingKickoffChoice ? 'regular_kick' : 'run') : undefined);
    expect(session.coaching()).toBe(true);
    for (let q = session.coachState()!.quarter; q < 4; q++) {
      const part = session.simQuarter();
      expect(part.length).toBeGreaterThan(0);
      expect(session.coachState()!.quarter).toBe(q + 1);
      expect(session.peek()).toBeNull();
    }
    expect(session.finished()).toBe(false);
    session.drain();
    expect(session.finished()).toBe(true);
    expect(session.outcome().homeScore).not.toBe(session.outcome().awayScore);
  });
});

describe('around the live game', () => {
  it('shows the scores the rest of the week will have, without touching the league', () => {
    const frozen = JSON.stringify(league);
    const started = Date.now();
    const scores = weekScores(league, setup);
    const took = Date.now() - started;
    if (process.env.COLLEGE_LIVE_REPORT) console.info(`weekScores: ${scores.length} games in ${took} ms`);
    expect(JSON.stringify(league)).toBe(frozen);
    expect(scores.length).toBeGreaterThan(3);
    expect(scores.length).toBeLessThanOrEqual(16);
    expect(scores.some(s => s.id === setup.game.id)).toBe(false);
    expect(weekScores(league, setup)).toEqual(scores);

    // They are the scores the week sim records once the live game is in, whatever that game's result.
    const session = createLiveSession(setup, dice());
    for (let k = 0; k < 30; k++) session.next();
    session.setCalling(true);
    coachOut(session, 5);
    const after = applyPatch(league, simWeek(league, undefined, session.outcome())!.patch);
    for (const s of scores) {
      const g = after.games.find(x => x.id === s.id)!;
      expect(g.played).toBe(true);
      expect([s.home.byQuarter[3], s.away.byQuarter[3]], s.id).toEqual([g.homeScore, g.awayScore]);
      for (const side of [s.home, s.away]) {
        expect(side.byQuarter).toHaveLength(4);
        for (let i = 1; i < 4; i++) expect(side.byQuarter[i]).toBeGreaterThanOrEqual(side.byQuarter[i - 1]);
      }
    }
    // The user's conference comes first.
    const firstOther = scores.findIndex(s => !s.highlight);
    if (firstOther >= 0) expect(scores.slice(firstOther).every(s => !s.highlight)).toBe(true);
  });

  it('has a pregame show and, once both teams have played, where they rank', () => {
    const show = generateTemplatedPregame(collegePregameFacts(league, setup));
    expect(show.headline.length).toBeGreaterThan(10);
    expect(show.exchanges.length).toBeGreaterThan(3);
    const text = JSON.stringify(show);
    expect(text).toContain(setup.homeProgram.school);
    expect(text).toContain(setup.awayProgram.school);
    expect(text).not.toMatch(/undefined|NaN|\bnull\b/);
    expect(text).not.toMatch(/the league/i);

    // Before either team has played there is nothing to rank; a few weeks in there is.
    let later = league;
    for (let i = 0; i < 3; i++) { const r = simWeek(later); if (r) later = applyPatch(later, r.patch); }
    const laterSetup = liveGameSetup(later);
    if (laterSetup) {
      const ranks = matchupRanks(later, laterSetup);
      if (ranks) {
        expect(ranks.rows).toHaveLength(4);
        expect(ranks.teamCount).toBeGreaterThan(100);
        for (const row of ranks.rows) for (const side of [row.away, row.home]) {
          expect(side.rank).toBeGreaterThanOrEqual(1);
          expect(side.rank).toBeLessThanOrEqual(ranks.teamCount);
        }
      }
    }
  });
});
