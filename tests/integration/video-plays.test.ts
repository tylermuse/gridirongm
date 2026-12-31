/**
 * Video plays (test): the film picked for a result must end where the engine's play ended, and every play the films can't
 * show truthfully stays in 3D with a reason.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { videoFor, countPlay, emptyCounts, VIDEO_PLAYS } from '@bs/sport-football/sim3d/videoPlays';
import type { SimPlayMessage, SimPlayResult } from '@bs/sport-football/sim3d/liveSim3d';

const play = (res: SimPlayResult, fieldPos = 30, who?: SimPlayMessage['who']) =>
  videoFor({ res, who, pre: { fieldPos, down: 1, toGo: 10, quarter: 1, clock: 900, homeScore: 0, awayScore: 0 } });

describe('videoFor', () => {
  it('ends an ordinary play on the engine\'s yardage', () => {
    for (let y = -3; y <= 12; y++) expect(play({ kind: 'run', yards: y }).clip).toMatchObject({ key: y <= 3 ? 'run_short' : 'run', yards: y });
    for (let y = 3; y <= 36; y++) expect(play({ kind: 'complete', yards: y }).clip).toMatchObject({ key: y <= 19 ? 'short' : 'deep', yards: y });
  });
  it('takes every touchdown it shows over the goal line, and nothing else', () => {
    for (let goal = 1; goal <= 60; goal++) for (const kind of ['run', 'complete'] as const) {
      const td = play({ kind, yards: goal }, 100 - goal).clip;
      if (td) { expect(td.td).toBe(true); expect(td.key === 'run_td' || td.key === 'deep_td' ? td.yards >= goal : td.yards > goal).toBe(true); }
      const short = play({ kind, yards: goal - 1 }, 100 - goal).clip;
      if (short) { expect(short.td).toBeUndefined(); expect(short.yards).toBeLessThan(goal); }
    }
  });
  it('puts kicks and interceptions at the engine\'s spots', () => {
    expect(play({ kind: 'fg', good: false }, 60).clip).toMatchObject({ key: 'fg', yards: 57, miss: true });
    expect(play({ kind: 'kickoff', ret: 24 }, 35).clip).toMatchObject({ land: 64, tk: 41 });
    expect(play({ kind: 'kickoff', touchback: true }, 35).clip).toMatchObject({ dead: true });
    expect(play({ kind: 'punt', catchAt: 25, endAt: 25 }).clip).toMatchObject({ land: 45, dead: true });
    expect(play({ kind: 'punt', catchAt: 25, endAt: 37 }).clip).toMatchObject({ land: 45, tk: 33 });
    expect(play({ kind: 'int', depth: 'short', catchAt: 58, endAt: 60 }).clip).toMatchObject({ key: 'int_short', yards: 10 });
  });
  it('leaves what no film shows to the 3D players, with a reason', () => {
    const left: SimPlayResult[] = [{ kind: 'complete', yards: 6, style: 'screen' }, { kind: 'run', yards: 25 }, { kind: 'run', yards: 6, fumble: true, kept: true },
      { kind: 'int', depth: 'deep', catchAt: 40, endAt: 70 }, { kind: 'kickoff', td: true }, { kind: 'punt', catchAt: 30, endAt: 100, td: true }, { kind: 'run', yards: 11, oob: true }];
    for (const r of left) { const v = play(r); expect(v.clip).toBeUndefined(); expect(v.why).toBeTruthy(); }
    expect(play({ kind: 'run', yards: 2 }, 30, { ball: { n: 7, s: '#fff', pos: 'QB' } }).clip).toBeUndefined();   // a quarterback's run is never shown as a handoff
  });
  it('has a film on disk for every key', () => {
    for (const k of VIDEO_PLAYS) for (const ext of ['mp4', 'jpg', 'json']) expect(fs.existsSync(`public/video-plays-app/v/${k}.${ext}`)).toBe(true);
  });
  it('counts repeats and 3D plays', () => {
    let c = emptyCounts();
    for (const k of ['short', 'short', null, 'short', 'run']) c = countPlay(c, k, k ? undefined : 'Screen pass');
    expect(c).toMatchObject({ plays: 5, films: { short: 3, run: 1 }, in3d: { 'Screen pass': 1 }, backToBack: 1 });
  });
});
