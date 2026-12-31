/**
 * Team Spotlight (the weekly show with Marcus Cole and Tony Blaze): what an
 * episode is about at every point of the year, what the server accepts from a
 * browser, and what it keeps of a writer's output. No model or voice is called.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { HELP_SHEET } from '@/../apps/bs-college-football/src/lib/feedback/helpSheet';
import { advanceOffseason } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';
import type { LeagueState } from '@/../apps/bs-college-football/src/lib/league/types';
import { MAX_CLIPS, clipEventOf, gameClips, pickClips } from '@/../apps/bs-college-football/src/lib/show/clips';
import { SHOW_CLIPS, shotsFor } from '@/../apps/bs-college-football/src/lib/show/episode';
import {
  MAX_STORY_TOPICS, MAX_TOPIC_NOTES, buildEpisode, buildShow, episodeLabel, hookLine, momentNote, recordWords, sanitizeEpisode, type EpisodeInput,
} from '@/../apps/bs-college-football/src/lib/show/notes';
import { MAX_LINES, WRITER_SYSTEM_PROMPT, lineReader, writerUserMessage, type WrittenLine } from '@/../apps/bs-college-football/src/lib/show/writer';
import { PODCAST_CREDITS_PER_MONTH } from '@bs/core/billing';
import { toSimPlay } from '@bs/sport-football/sim3d/liveSim3d';

const ME = 'bois';
let fresh: LeagueState;
const atWeek = new Map<number, LeagueState>();
let titles: LeagueState;
let crowned: LeagueState;
const winter: LeagueState[] = [];

beforeAll(() => {
  fresh = createLeague({ seed: 2026, userProgramId: ME, roster: rosterJson as unknown as RosterFile, now: 1_000 });
  let s = fresh;
  for (;;) { const r = simWeek(s); if (!r) break; s = applyPatch(s, r.patch); atWeek.set(s.meta.week, s); }
  s = applyPatch(s, advancePostseason(s)!.patch);
  titles = s;
  for (let i = 0; i < 12 && !s.meta.postseason?.championId; i++) s = applyPatch(s, advancePostseason(s)!.patch);
  crowned = s;
  for (let i = 0; i < 12; i++) { const r = advancePostseason(s); if (!r) break; s = applyPatch(s, r.patch); }
  for (let i = 0; i < 40; i++) { const r = advanceOffseason(s); if (!r) break; s = applyPatch(s, r.patch); winter.push(s); if (s.meta.phase === 'preseason') break; }
}, 300_000);

/** An episode is well formed: nothing blank or unfilled, inside its size limits, and it survives the server's check unchanged. */
function check(e: EpisodeInput) {
  expect(e.school).toBe('Boise State');
  expect(e.topics.length).toBeGreaterThan(0);
  expect(e.topics.filter(t => t.deep).length).toBeLessThanOrEqual(1);
  expect(e.topics.filter(t => !t.deep).length).toBeLessThanOrEqual(MAX_STORY_TOPICS);
  for (const t of e.topics) {
    expect(t.headline.length).toBeGreaterThan(5);
    expect(t.notes.length).toBeGreaterThan(0);
    expect(t.notes.length).toBeLessThanOrEqual(MAX_TOPIC_NOTES);
    for (const text of [t.headline, ...t.notes]) expect(text).not.toMatch(/undefined|NaN|null|\[object|  /);
  }
  for (const text of [hookLine(e), momentNote(e), episodeLabel(e)]) expect(text).not.toMatch(/undefined|NaN|null/);
  expect(sanitizeEpisode(JSON.parse(JSON.stringify(e)))).toEqual(e);
  expect(buildEpisode).toBeTypeOf('function');
}

describe('what an episode is about', () => {
  it('every topic has something for the screen, and the screen graphics are no part of the episode that is sent', () => {
    const seen = new Set<string>();
    for (const s of [fresh, ...atWeek.values(), titles, crowned, ...winter]) {
      const show = buildShow(s);
      if (!show) continue;
      expect(show.episode).toEqual(buildEpisode(s));
      expect(JSON.stringify(show.episode)).not.toMatch(/"graphic"|"stats"|"points"|"clips"|"event"/);
      expect(show.graphics.length).toBe(show.episode.topics.length);
      show.graphics.forEach((g, i) => {
        const t = show.episode.topics[i];
        expect((g.stats?.length ?? 0) + (g.points?.length ?? 0) + (g.board?.rows.length ?? 0), t.headline).toBeGreaterThan(0);
        if (g.board) {
          expect(g.board.rows.length).toBeLessThanOrEqual(5);
          expect(new Set(g.board.rows.map(r => r.rank)).size).toBe(g.board.rows.length);
          for (const r of g.board.rows) expect(`${r.abbr}|${r.school}|${r.color}|${r.value ?? ''}`).not.toMatch(/undefined|NaN|null/);
          seen.add(g.board.title.replace(/^.* standings$/, 'standings'));
          // The viewer's own program is always on a ranking it belongs to.
          if (g.board.title !== 'Recruiting class rankings' || s.meta.offseason?.signing?.classes.some(c => c.programId === ME)) expect(g.board.rows.some(r => r.mine), g.board.title).toBe(true);
          if (g.board.title === 'Recruiting class rankings') for (const r of g.board.rows) { expect(r.stars).toHaveLength(3); expect(r.size).toBeGreaterThan(0); }
        }
        if (g.line) {
          seen.add('line');
          for (const t2 of g.line.teams) { expect(t2.byPeriod.reduce((a, b) => a + b, 0)).toBe(t2.total); expect(t2.byPeriod.length).toBe(g.line.periods.length); }
          expect(g.line.teams.filter(x => x.mine).length).toBe(1);
        }
        for (const st of g.stats ?? []) expect(`${st.label}|${st.value}|${st.note ?? ''}`).not.toMatch(/undefined|NaN|null/);
        for (const pt of g.points ?? []) { expect(pt.length).toBeLessThanOrEqual(110); expect(pt).not.toMatch(/undefined|NaN/); }
        if (t.deep) expect(g.stats!.length).toBeGreaterThanOrEqual(2);
      });
    }
    // Over a year the show draws every kind of table it has.
    expect([...seen].sort()).toEqual(['Preseason Top 25', 'Recruiting class rankings', 'Top 25', 'line', 'standings']);
  });

  it('the game topic carries its scores as plays the 3D sim can run', () => {
    let games = 0, clips = 0, scores = 0;
    const kinds = new Set<string>();
    for (const s of atWeek.values()) {
      const show = buildShow(s);
      const i = show?.episode.topics.findIndex(t => t.deep) ?? -1;
      if (!show || i < 0) continue;
      const g = show.graphics[i];
      const game = s.games.find(x => x.homeId === g.homeId && x.awayId === g.awayId && x.played && x.season === s.meta.season && [x.homeId, x.awayId].includes(ME));
      // Only the game topic has replays, and it says who played.
      show.graphics.forEach((o, k) => { if (k !== i) expect(o.clips).toBeUndefined(); });
      if (!g.clips) continue;
      expect(game, 'the game the clips are from').toBeTruthy();
      const plays = s.boxScores.find(b => b.id === game!.id)!.scoringPlays;
      games++; scores += plays.length; clips += g.clips.length;
      expect(g.clips.map(c => c.n)).toEqual([...new Set(g.clips.map(c => c.n))].sort((a, b) => a - b));
      for (const c of g.clips) {
        const p = plays[c.n - 1], e = c.event;
        kinds.add(e.type);
        expect(c.ours).toBe(p.teamId === ME);
        expect(c.score).toEqual(p.score);
        expect(c.caption.length).toBeGreaterThan(3);
        expect(c.caption).not.toMatch(/XP|undefined|[()]/);
        expect(e.fieldPos).toBeGreaterThanOrEqual(1); expect(e.fieldPos).toBeLessThanOrEqual(99);
        expect(e).toEqual(clipEventOf(plays, c.n, game!.homeId));
        // The side with the ball is the side that scored, and the board never passes the score the play left.
        const scorer = p.teamId === game!.homeId ? 'home' : 'away';
        expect(e.possession).toBe(e.type === 'kickoff' ? (scorer === 'home' ? 'away' : 'home') : scorer);
        expect(e.homeScore).toBeLessThanOrEqual(p.score[1]); expect(e.awayScore).toBeLessThanOrEqual(p.score[0]);
        const before = plays[c.n - 2]?.score ?? [0, 0];
        if (e.type !== 'kickoff') expect(e.homeScore + e.awayScore - before[0] - before[1]).toBe(c.kind === 'fg' ? 3 : 6);
        // The sim's bridge accepts it as a score.
        const msg = toSimPlay(e);
        expect(msg, p.description).toBeTruthy();
      }
      // A short reel: never more than the cap, in game order. The viewer's touchdowns come first; one place can go to the other side's best (the score that won it).
      const reel = pickClips(g.clips, 3);
      expect(reel.length).toBe(Math.min(3, g.clips.length));
      expect(reel.map(c => c.n)).toEqual([...reel.map(c => c.n)].sort((a, b) => a - b));
      const mine = g.clips.filter(c => c.ours && c.kind === 'td').length;
      expect(reel.filter(c => c.ours && c.kind === 'td').length).toBeGreaterThanOrEqual(Math.min(3, mine) - 1);
      expect(pickClips(g.clips, 99).length).toBeLessThanOrEqual(MAX_CLIPS);
    }
    expect(games).toBeGreaterThan(8);
    // Most scores can be shown (the rest are returns and safeties), as runs, passes and kicks.
    expect(clips / scores).toBeGreaterThan(0.8);
    expect([...kinds].sort()).toEqual(expect.arrayContaining(['field_goal_good', 'pass_complete', 'run']));
    expect(gameClips([], 'a', 'a')).toEqual([]);
  });

  it('before the season: a preview with no results in it', () => {
    const e = buildEpisode(fresh)!;
    check(e);
    expect(e).toMatchObject({ phase: 'preseason', record: '', week: 0 });
    expect(e.topics.some(t => t.deep)).toBe(false);
    expect(episodeLabel(e)).toBe('2026 Season Preview');
    expect(momentNote(e)).toMatch(/^PRESEASON/);
    expect(hookLine(e)).toBe('A brand new season, and a lot to sort out. Today, Boise State.');
  });

  it('every week: the coach\'s game first when he played, then where the program stands and the week\'s stories', () => {
    let games = 0;
    for (const [week, s] of atWeek) {
      const e = buildEpisode(s)!;
      check(e);
      expect(e).toMatchObject({ phase: 'regular', week });
      expect(episodeLabel(e)).toBe(`Week ${week} Breakdown`);
      expect(buildEpisode(s)).toEqual(e);
      const game = s.games.find(g => g.season === 2026 && g.week === week && (g.homeId === ME || g.awayId === ME));
      expect(!!e.topics[0].deep).toBe(!!game);
      if (game) {
        games++;
        const score = `${Math.max(game.homeScore, game.awayScore)}-${Math.min(game.homeScore, game.awayScore)}`;
        expect(e.topics[0].headline).toMatch(new RegExp(`^Boise State (beats|falls to) .+, ${score}$`));
        expect(e.topics[0].notes.join(' ')).toMatch(/passing yards/);
        expect(e.topics[0].notes.join(' ')).toMatch(/Scoring, in order/);
      }
      const standing = e.topics.find(t => t.headline === 'Where Boise State stands')!;
      expect(standing.notes[0]).toMatch(new RegExp(`^Boise State is ${e.record}, \\d+-\\d+ in the `));
      expect(e.record).toMatch(/^\d+-\d+$/);
    }
    expect(games).toBe(12);
  });

  it('the postseason: championship week, then the playoff', () => {
    const t = buildEpisode(titles)!;
    check(t);
    expect(t.phase).toBe('titles');
    expect(episodeLabel(t)).toBe('Championship Week');
    const c = buildEpisode(crowned)!;
    check(c);
    expect(c.phase).toBe('playoff');
    expect(c.topics.some(x => x.headline === 'The national championship')).toBe(true);
  });

  it('the winter: last season\'s record, and never a game to come', () => {
    expect(winter.length).toBeGreaterThan(2);
    const final = atWeek.get(14) ?? [...atWeek.values()].pop()!;
    const mark = final.standings.find(s => s.programId === ME && s.season === 2026)!;
    for (const s of winter.filter(x => x.meta.phase !== 'preseason')) {
      const e = buildEpisode(s);
      if (!e) continue;
      check(e);
      expect(e.phase).toBe('offseason');
      expect(e.record).toBe(`${mark.wins}-${mark.losses}`);
      expect(e.topics.some(t => t.deep)).toBe(false);
      expect(e.topics.map(t => t.notes.join(' ')).join(' ')).not.toMatch(/Next game/);
      expect(momentNote(e)).toMatch(/LAST season/);
    }
  });
});

describe('what the server accepts from a browser', () => {
  const base = { school: 'Boise State', nickname: 'Broncos', conference: 'Pac-12', season: 2026, phase: 'regular', week: 3, record: '2-1', rank: 0 };
  it('refuses an episode with no school, no topics or an unknown phase', () => {
    for (const bad of [null, 'x', {}, { ...base, topics: [] }, { ...base, school: '', topics: [{ headline: 'A topic', icon: 'x', notes: ['a'] }] }, { ...base, phase: 'tradeDeadline', topics: [{ headline: 'A topic', icon: 'x', notes: ['a'] }] }]) {
      expect(sanitizeEpisode(bad)).toBeNull();
    }
  });
  it('cuts an oversized episode down to one episode\'s worth', () => {
    const topic = (n: number, deep = false) => ({ headline: `Topic ${n}`, icon: '🏈', ...(deep ? { deep: true } : {}), notes: Array.from({ length: 30 }, () => 'x'.repeat(5000)) });
    const e = sanitizeEpisode({ ...base, record: '2-1; DROP', rank: 99, topics: [topic(0, true), topic(1, true), ...Array.from({ length: 9 }, (_, i) => topic(i + 2))] })!;
    expect(e.topics.filter(t => t.deep).length).toBe(1);
    expect(e.topics.length).toBe(1 + MAX_STORY_TOPICS);
    expect(e.record).toBe('');
    expect(e.rank).toBe(0);
    for (const t of e.topics) { expect(t.notes.length).toBe(MAX_TOPIC_NOTES); for (const n of t.notes) expect(n.length).toBeLessThanOrEqual(960); }
    expect(JSON.stringify(e).length).toBeLessThan(20_000);
  });
});

describe('the writer', () => {
  it('is briefed for college football, and told which moment it is', () => {
    expect(WRITER_SYSTEM_PROMPT).toMatch(/Marcus Cole/);
    expect(WRITER_SYSTEM_PROMPT).toMatch(/Tony Blaze/);
    expect(WRITER_SYSTEM_PROMPT).toMatch(/transfer portal/);
    expect(WRITER_SYSTEM_PROMPT).toMatch(/Never use pro terms/);
    const e = buildEpisode(atWeek.get(5)!)!;
    const user = writerUserMessage(e);
    expect(user).toMatch(/^MOMENT: REGULAR SEASON, after week 5 of 14\./);
    expect(user).toContain('Boise State');
    expect(user).toContain('"depth": "deep"');
  });

  it('keeps lines in topic order, by the two hosts, inside each topic\'s count', () => {
    const e = buildEpisode([...atWeek.values()].find(s => buildEpisode(s)!.topics[0].deep)!)!;
    const got: WrittenLine[] = [];
    const read = lineReader(e, l => got.push(l));
    const line = (t: number, speaker: string, text = 'A line about the game that is long enough.') => JSON.stringify({ t, speaker, text });
    expect(read('Here is the script:')).toBe(false);
    expect(read(line(1, 'marcus'))).toBe(true);
    expect(read(line(1, 'coach'))).toBe(false);
    expect(read(line(1, 'tony', '   '))).toBe(false);
    expect(read(line(99, 'tony'))).toBe(false);
    for (let i = 0; i < 10; i++) read(line(1, i % 2 ? 'marcus' : 'tony'));
    expect(got.filter(l => l.topic === 0).length).toBe(MAX_LINES.deep);
    expect(read(`  ${line(2, 'tony')},`)).toBe(true);
    expect(read(line(1, 'marcus'))).toBe(false); // back to a finished topic
    for (let i = 0; i < 10; i++) read(line(2, 'marcus'));
    expect(got.filter(l => l.topic === 1).length).toBe(MAX_LINES.topic);
    expect(got.every(l => l.speaker === 'marcus' || l.speaker === 'tony')).toBe(true);
  });

  it('lets the writer say which score a line is about, in the game topic only and never on its first line', () => {
    expect(WRITER_SYSTEM_PROMPT).toMatch(/"play":<that score.s number>/);
    const state = [...atWeek.values()].find(s => { const b = buildShow(s)!; return b.episode.topics[0].deep && (b.graphics[0].clips?.length ?? 0) > 1; })!;
    const { episode: e, graphics } = buildShow(state)!;
    // The numbers the writer is given are the ones the replays go by.
    const scoring = e.topics[0].notes.find(n => n.startsWith('Scoring, in order and numbered'))!;
    const numbered = [...scoring.matchAll(/#(\d+) (?:Q\d|overtime) /g)].map(m => Number(m[1]));
    expect(numbered.length).toBeGreaterThan(1);
    expect(numbered).toEqual([...numbered].sort((a, b) => a - b));
    for (const c of graphics[0].clips!) if (numbered.includes(c.n)) expect(scoring).toContain(`#${c.n} `);
    expect(graphics[0].clips!.some(c => numbered.includes(c.n))).toBe(true);

    const got: WrittenLine[] = [];
    const read = lineReader(e, l => got.push(l));
    const line = (t: number, play?: unknown) => JSON.stringify({ t, speaker: 'tony', text: 'A line about the game that is long enough.', ...(play === undefined ? {} : { play }) });
    read(line(1, 2));        // the tee-up line never carries a play
    read(line(1, 2));
    read(line(1, '3'));      // not a number
    read(line(1, 2.5));
    read(line(2, 1));        // not the game
    expect(got.map(l => l.play)).toEqual([undefined, 2, undefined, undefined, undefined]);
    expect(Object.keys(got[0])).not.toContain('play');
  });
});

describe('the picture', () => {
  it('opens a topic on its card and only cuts to the listening host for a full line', () => {
    const long = 'This is a full turn with easily more than a dozen words in it, the kind a host makes a point with.';
    expect(shotsFor([{ speaker: 'marcus', text: long }, { speaker: 'tony', text: long }, { speaker: 'marcus', text: long }, { speaker: 'tony', text: 'Right.' }]))
      .toEqual(['card', 'marcus', 'card', 'card']);
    expect(shotsFor([{ speaker: 'marcus', text: long }, { speaker: 'tony', text: long }, { speaker: 'marcus', text: 'Yeah, no.' }])).toEqual(['card', 'marcus', 'marcus']);
  });
  it('uses the hosts\' recorded welcome and sign-offs, which never name a league', () => {
    for (const c of Object.values(SHOW_CLIPS)) {
      expect(c.text).not.toMatch(/NFL|GM|general manager|trade|draft/i);
      expect(c.speech.end).toBeGreaterThan(c.speech.start);
    }
  });
});

describe('the words around it', () => {
  it('says a record the way a host does', () => {
    expect(recordWords('6-2')).toBe('six and two');
    expect(recordWords('11-0')).toBe('eleven and zero');
    expect(recordWords('')).toBeNull();
  });
  it('the help sheet tells players about the show and its limit', () => {
    expect(HELP_SHEET).toContain('"Team Spotlight"');
    expect(HELP_SHEET).toContain('"Watch your episode"');
    expect(HELP_SHEET).toContain(`${PODCAST_CREDITS_PER_MONTH.premium} new episodes a month`);
    expect(HELP_SHEET).not.toContain('there is no audio show yet');
    expect(HELP_SHEET.length).toBeLessThanOrEqual(24_000);
  });
});
