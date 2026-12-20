/**
 * Team Spotlight video show — the game's key plays, for the 3D replays.
 *
 * BS Football cuts to a re-enactment of each score while the hosts talk about
 * it. A basketball game has a hundred scores, so the show picks the handful
 * that mattered: the go-ahead basket, the late ones in a close game, the
 * dunks and threes from the players who carried it. The user's recent games
 * keep their possession log (see trimPlayLogs), so each pick is the real
 * possession, which Court Cam (the live 3D sim) already knows how to run:
 * the real shooter, spot, result, five on the floor and score.
 *
 * Pure (client-safe).
 */
import type { PlayLog, PlayLogEntry } from '@bs/sport-basketball';

type Possession = Extract<PlayLogEntry, { k: 'p' }>;

export interface KeyPlay {
  /** 1-based, the number the writer uses to point at it. */
  n: number;
  /** Index of the possession in the game's play log. */
  idx: number;
  quarter: number;
  /** Clock when the basket went in ("2:31"). */
  timeLeft: string;
  ours: boolean;
  /** The scorer. */
  playerId: string;
  assistId?: string;
  /** Caption ("Wagler three-pointer"). */
  title: string;
  /** What it did to the game ("takes the lead"), when it did something. */
  swing?: string;
  /** Score after it, from the team's side. */
  us: number;
  them: number;
}

export interface GameClips {
  gameId: string;
  usHome: boolean;
  plays: KeyPlay[];
}

/** How many replays an episode can carry. */
export const MAX_KEY_PLAYS = 6;

const clock = (t: number) => `${Math.floor(Math.max(0, t) / 60)}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;

function shotName(p: Possession, and1: boolean): string {
  const base = p.st === 'three' ? 'three-pointer' : p.d ? 'dunk' : p.st === 'at_rim' ? 'layup' : p.st === 'post' ? 'post bucket' : 'jumper';
  return and1 ? `and-one ${base}` : base;
}

/**
 * The game's key plays, in order. `lastNameOf` names a player (the log only
 * has ids); a basket by someone it can't name is skipped.
 */
export function keyPlaysOf(playLog: PlayLog | undefined, usHome: boolean, lastNameOf: (id: string) => string | undefined, max = MAX_KEY_PLAYS): KeyPlay[] {
  if (!playLog?.entries?.length) return [];
  const ids = playLog.ids;
  type Cand = KeyPlay & { score: number; /** Put its side ahead. */ lead: boolean };
  const cands: Cand[] = [];
  const points = new Map<string, number>();
  let prevH = 0, prevA = 0;
  let finalH = 0, finalA = 0;
  for (const e of playLog.entries) if (e.k === 'p') { finalH = e.h; finalA = e.a; }
  const usWon = usHome ? finalH > finalA : finalA > finalH;

  playLog.entries.forEach((e, idx) => {
    if (e.k !== 'p') return;
    const beforeH = prevH, beforeA = prevA;
    prevH = e.h; prevA = e.a;
    const scorerIdx = e.e.find(x => x[1] === 'fgm')?.[0];
    for (const x of e.e) if (x[1] === 'pts') points.set(ids[x[0]], (points.get(ids[x[0]]) ?? 0) + (x[2] ?? 1));
    if (scorerIdx == null || e.pts < 2) return;
    const playerId = ids[scorerIdx];
    const last = lastNameOf(playerId);
    if (!last) return;
    const offHome = e.o === 'h';
    const ours = offHome === usHome;
    // Margins from the scoring side.
    const before = offHome ? beforeH - beforeA : beforeA - beforeH;
    const after = offHome ? e.h - e.a : e.a - e.h;
    const and1 = e.e.some(x => x[1] === 'a1');
    const late = e.q >= 4;
    // A lead change in the first half is just the game finding its level.
    const period = late ? 2 : e.q === 3 ? 1 : 0.3;

    let score = 0;
    let swing: string | undefined;
    const opener = beforeH + beforeA === 0;
    if (before <= 0 && after > 0 && !opener) { score += 3 * period; if (e.q >= 3) swing = before === 0 ? 'breaks the tie' : 'takes the lead'; }
    else if (before < 0 && after === 0) { score += 2 * period; if (e.q >= 3) swing = 'ties it'; }
    if (late && e.t <= 180 && Math.abs(before) <= 6) { score += 4; if (e.t <= 60) score += 2; }
    if (e.d) score += 2;
    if (e.st === 'three') score += 1.5;
    if (and1) score += 1.5;
    if (e.c) score += 0.5;
    const assistIdx = e.e.find(x => x[1] === 'ast')?.[0];
    const us = usHome ? e.h : e.a, them = usHome ? e.a : e.h;
    cands.push({
      n: 0, idx, quarter: e.q, timeLeft: clock(e.t), ours, playerId,
      ...(assistIdx != null ? { assistId: ids[assistIdx] } : {}),
      title: `${last} ${shotName(e, and1)}`, ...(swing ? { swing } : {}), us, them, score, lead: before <= 0 && after > 0,
    });
  });
  if (!cands.length) return [];

  // The basket that put the winner ahead for good.
  let winner: Cand | undefined;
  for (const c of cands) if (c.lead) winner = c.ours === usWon ? c : undefined;
  if (winner) { winner.score += 6; winner.swing = 'the go-ahead basket for good'; }
  // The players who carried it get their best baskets in: each side's leading scorers.
  const ourIds = new Set(cands.filter(c => c.ours).map(c => c.playerId));
  const leaders = (mine: boolean) => [...points.entries()].filter(([id]) => ourIds.has(id) === mine).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => id);
  const ourTop = leaders(true), theirTop = leaders(false);
  for (const c of cands) {
    const r = (c.ours ? ourTop : theirTop).indexOf(c.playerId);
    if (r === 0) c.score += c.ours ? 3 : 2; else if (r > 0) c.score += 1.5;
  }

  const picked: Cand[] = [];
  const perPlayer = new Map<string, number>();
  const ranked = [...cands].sort((a, b) => b.score - a.score || a.idx - b.idx);
  const take = (pool: Cand[], limit: number) => {
    for (const c of pool) {
      if (picked.length >= limit) break;
      if (picked.includes(c) || (perPlayer.get(c.playerId) ?? 0) >= 2) continue;
      // Not two from the same trip up and down the floor.
      if (picked.some(p => Math.abs(p.idx - c.idx) <= 3)) continue;
      picked.push(c);
      perPlayer.set(c.playerId, (perPlayer.get(c.playerId) ?? 0) + 1);
    }
  };
  // The basket that won it is always in.
  if (winner) take([winner], 1);
  // It's the team's show, win or lose: half the replays are theirs, then the best of what's left.
  take(ranked.filter(c => c.ours), Math.ceil(max / 2) + (winner && !winner.ours ? 1 : 0));
  take(ranked, max);
  return picked.sort((a, b) => a.idx - b.idx).map((c, i) => {
    const p: KeyPlay & { score?: number; lead?: boolean } = { ...c, n: i + 1 };
    delete p.score;
    delete p.lead;
    return p;
  });
}

const qName = (q: number) => (q <= 4 ? `Q${q}` : q === 5 ? 'OT' : `${q - 4}OT`);

/** "Q4 2:31" */
export const keyPlayWhen = (p: KeyPlay) => `${qName(p.quarter)} ${p.timeLeft}`;

/** One key play as a writer's note: "#3 Q4 2:31, LAC: Wagler three-pointer, takes the lead (LAC 101-99)". */
export function keyPlayNote(p: KeyPlay, ab: string, oppAb: string): string {
  return `#${p.n} ${keyPlayWhen(p)}, ${p.ours ? ab : oppAb}: ${p.title}${p.swing ? `, ${p.swing}` : ''} (${ab} ${p.us}-${p.them})`;
}

const wordRe = (w: string) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');

/**
 * Which key play each spoken line cuts to (null = none). A line the writer
 * marked with a play's number gets that play. Otherwise a line that names a
 * player gets his next key play that hasn't been used, so an episode written
 * before the writer knew about key plays still shows them.
 * `lines[i]` is null for anything that isn't a voiced line of the game breakdown.
 */
export function assignKeyPlays(lines: ({ text: string; play?: number } | null)[], plays: KeyPlay[], lastNameOf: (id: string) => string | undefined): (number | null)[] {
  const used = new Set<number>();
  for (const l of lines) if (l?.play && plays[l.play - 1]) used.add(l.play);
  const names = plays.map(p => { const n = lastNameOf(p.playerId); return n ? wordRe(n) : null; });
  return lines.map(l => {
    if (!l) return null;
    if (l.play && plays[l.play - 1]) return l.play;
    const hit = plays.find((p, i) => !used.has(p.n) && names[i]?.test(l.text));
    if (!hit) return null;
    used.add(hit.n);
    return hit.n;
  });
}
