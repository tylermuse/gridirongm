'use client';

// The parts of the live game page that both BS Football and BS College Football draw: speeds, the play styling,
// the quarter table, the drive chart, the win probability chart, the on-field energy lineup and the sim hint.
// Moved out of BS Football's game page as they stood, so the two games' pages cannot drift apart.

import { useEffect, type CSSProperties } from 'react';
import { teamColorStyle } from './teamColorStyle';
import { trackEvent } from '@bs/core/analytics/track';
import type { PlayEvent } from '../sim/playByPlay';
import { simQuarterLabel } from '../sim/simQuarterLabel';
import type { Position, SimPlayer } from '../types';

/** What the on-field energy lineup reads off a player. BS Football's Player and the college game's player both fit. */
export type FatiguePlayer = Pick<SimPlayer, 'id' | 'position'> & { ratings?: { stamina?: number } };


// ---------------------------------------------------------------------------
// Speed settings
// ---------------------------------------------------------------------------

export type Speed = '0.5x' | '1x' | '2x' | '5x' | 'max';

export const SPEED_MS: Record<Speed, number> = {
  '0.5x': 15000,
  '1x': 8000,
  '2x': 3500,
  '5x': 800,
  'max': 0,
};

/** How long a play the user did not call on offense stays up before the engine moves on: animation, reading time,
 *  and extra dwell for a turnover, score or kick. A broadcast paces this itself. */
export function playDwellMs(speed: Speed, lastEvent: PlayEvent | undefined, broadcastDriving: boolean): number {
  if (broadcastDriving) return 0;
  const animMs = SPEED_MS[speed] * 0.35;
  const pauseMs = speed === '0.5x' ? 6000 : speed === '1x' ? 3500 : speed === '2x' ? 1200 : speed === '5x' ? 1700 : 0;
  const isBigMoment = !!lastEvent && (
    lastEvent.type === 'interception' || lastEvent.type === 'fumble' ||
    lastEvent.type === 'touchdown' || !!lastEvent.isScoring ||
    lastEvent.type === 'field_goal_good' || lastEvent.type === 'field_goal_miss' ||
    lastEvent.type === 'punt'
  );
  const bigExtra = isBigMoment
    ? (speed === '0.5x' ? 8000 : speed === '1x' ? 5000 : speed === '2x' ? 3500 : speed === '5x' ? 2000 : 0)
    : 0;
  return Math.max(300, animMs + pauseMs + bigExtra);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function clamp(val: number, min: number, max: number) {
  return Math.max(min, Math.min(max, val));
}

// ---------------------------------------------------------------------------
// Fatigue-based auto-subs (display-only overlay — closes the gojostyttt
// live-game bundle). Derives each offensive skill starter's snap/usage load
// from the cumulative per-play stat bucket already carried on every PlayEvent,
// converts it to an effective energy (stamina minus usage scaled by position),
// and — when Auto-subs is ON — rotates in the next depth-chart player once a
// starter gasses out. Purely presentational: no sim-engine change, no
// playerStats mutation, no SAVE_VERSION bump.
// ---------------------------------------------------------------------------

// How fast each skill position drains per unit of usage (carry / target /
// dropback). RBs take the most punishment, so they gas out first.
export const FATIGUE_RATE: Partial<Record<Position, number>> = {
  RB: 4.0,
  WR: 2.4,
  TE: 2.4,
  QB: 0.4,
};

// Skill slots shown on the field, in display order, with how many start.
export const FATIGUE_SLOTS: { pos: Position; starters: number }[] = [
  { pos: 'QB', starters: 1 },
  { pos: 'RB', starters: 1 },
  { pos: 'WR', starters: 2 },
  { pos: 'TE', starters: 1 },
];

// Below this effective energy a gassed starter is pulled for the next man up.
export const FATIGUE_SUB_THRESHOLD = 40;

export interface FieldSlot<P extends FatiguePlayer = FatiguePlayer> {
  pos: Position;
  active: P;
  resting: P | null;   // the gassed starter, when a sub is on the field
  energy: number;           // 0-99 effective energy of the ACTIVE player
  subbed: boolean;
}

// Effective energy of a player given their accumulated usage this game.
export function fatigueEnergy(p: FatiguePlayer, load: number): number {
  const rate = FATIGUE_RATE[p.position] ?? 1.5;
  return clamp(Math.round((p.ratings?.stamina ?? 70) - load * rate), 0, 99);
}

// Build the current on-field skill lineup for the possessing offense, applying
// auto-subs when enabled. `sidePlayers` is expected in depth-chart order.
export function computeFatigueLineup<P extends FatiguePlayer>(
  event: PlayEvent | null,
  homePlayers: P[],
  awayPlayers: P[],
  autoSubsOn: boolean,
): FieldSlot<P>[] {
  if (!event) return [];
  const bucket = event.possession === 'home' ? event.homeBucketSnap : event.awayBucketSnap;
  const sidePlayers = event.possession === 'home' ? homePlayers : awayPlayers;
  // Usage (a proxy for snaps) per player id, from the cumulative bucket snapshot.
  const usage: Record<string, number> = {};
  if (bucket) {
    for (const [pid, r] of Object.entries(bucket.perRusher)) usage[pid] = (usage[pid] ?? 0) + r.attempts;
    for (const [pid, rc] of Object.entries(bucket.perReceiver)) usage[pid] = (usage[pid] ?? 0) + rc.targets;
  }
  const slots: FieldSlot<P>[] = [];
  for (const { pos, starters } of FATIGUE_SLOTS) {
    const depth = sidePlayers.filter(p => p.position === pos);
    for (let i = 0; i < starters; i++) {
      const starter = depth[i];
      if (!starter) continue;
      const starterEnergy = fatigueEnergy(starter, usage[starter.id] ?? 0);
      // The QB never rotates on fatigue; only skill runners/receivers do.
      const backup = pos === 'QB' ? undefined : depth[starters + i];
      if (autoSubsOn && backup && starterEnergy < FATIGUE_SUB_THRESHOLD) {
        slots.push({
          pos,
          active: backup,
          resting: starter,
          energy: fatigueEnergy(backup, usage[backup.id] ?? 0),
          subbed: true,
        });
      } else {
        slots.push({ pos, active: starter, resting: null, energy: starterEnergy, subbed: false });
      }
    }
  }
  return slots;
}

export function isSeparator(type: PlayEvent['type']): boolean {
  return ['quarter_end', 'halftime', 'two_minute_warning', 'overtime', 'final', 'timeout'].includes(type);
}

export function downLabel(down: number, yardsToGo: number): string {
  if (down < 1 || down > 4) return '';
  const ordinals = ['1st', '2nd', '3rd', '4th'];
  return `${ordinals[down - 1]} & ${yardsToGo <= 0 ? 'Goal' : yardsToGo}`;
}

/** Line of scrimmage as an NFL-style spot, e.g. "SF 35", "50", "KC 12".
 *  fieldPos = yards from the possessing team's own end zone. */
export function ballOnLabel(
  fieldPos: number | undefined,
  possession: 'home' | 'away',
  homeAbbr: string,
  awayAbbr: string,
): string {
  if (fieldPos == null || !Number.isFinite(fieldPos)) return '';
  const fp = Math.round(fieldPos);
  if (fp === 50) return '50';
  const offAbbr = possession === 'home' ? homeAbbr : awayAbbr;
  const defAbbr = possession === 'home' ? awayAbbr : homeAbbr;
  return fp < 50 ? `${offAbbr} ${fp}` : `${defAbbr} ${100 - fp}`;
}





// ---------------------------------------------------------------------------
// Quarter-by-quarter scoring table
// ---------------------------------------------------------------------------

export function QuarterScoreTable({
  events,
  homeAbbr, awayAbbr,
  homeColor, awayColor,
  homeTotal, awayTotal,
}: {
  events: PlayEvent[];
  homeAbbr: string;
  awayAbbr: string;
  homeColor: string;
  awayColor: string;
  homeTotal: number;
  awayTotal: number;
}) {
  // Calculate points per quarter
  const quarters = [1, 2, 3, 4];
  const homeByQ: number[] = [];
  const awayByQ: number[] = [];

  for (const q of quarters) {
    const qEvents = events.filter(e => e.quarter === q);
    if (qEvents.length === 0) {
      homeByQ.push(0);
      awayByQ.push(0);
    } else {
      const prevQ = events.filter(e => e.quarter < q);
      const prevHome = prevQ.length > 0 ? prevQ[prevQ.length - 1].homeScore : 0;
      const prevAway = prevQ.length > 0 ? prevQ[prevQ.length - 1].awayScore : 0;
      const endHome = qEvents[qEvents.length - 1].homeScore;
      const endAway = qEvents[qEvents.length - 1].awayScore;
      homeByQ.push(endHome - prevHome);
      awayByQ.push(endAway - prevAway);
    }
  }

  // Check for OT
  const hasOT = events.some(e => e.quarter > 4);
  if (hasOT) {
    const otEvents = events.filter(e => e.quarter > 4);
    const prevHome = events.filter(e => e.quarter <= 4).slice(-1)[0]?.homeScore ?? 0;
    const prevAway = events.filter(e => e.quarter <= 4).slice(-1)[0]?.awayScore ?? 0;
    homeByQ.push((otEvents.slice(-1)[0]?.homeScore ?? prevHome) - prevHome);
    awayByQ.push((otEvents.slice(-1)[0]?.awayScore ?? prevAway) - prevAway);
  }

  const cols = [...quarters.map(q => `${q}`), ...(hasOT ? ['OT'] : []), 'T'];

  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-[var(--text-sec)]">
          <th className="text-left py-1 w-16" />
          {cols.map(c => (
            <th key={c} className="py-1 text-center font-semibold w-8">{c}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          <td className="py-1 font-bold team-color-text" style={teamColorStyle(awayColor)}>{awayAbbr}</td>
          {awayByQ.map((pts, i) => (
            <td key={i} className="py-1 text-center text-[var(--text)]">{pts}</td>
          ))}
          <td className="py-1 text-center font-black text-[var(--text)]">{awayTotal}</td>
        </tr>
        <tr>
          <td className="py-1 font-bold team-color-text" style={teamColorStyle(homeColor)}>{homeAbbr}</td>
          {homeByQ.map((pts, i) => (
            <td key={i} className="py-1 text-center text-[var(--text)]">{pts}</td>
          ))}
          <td className="py-1 text-center font-black text-[var(--text)]">{homeTotal}</td>
        </tr>
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------------------
// Drive parsing + chart
// ---------------------------------------------------------------------------

export type DriveResult = 'td' | 'fg' | 'punt' | 'turnover' | 'downs' | 'end';

export interface Drive {
  possession: 'home' | 'away';
  startFieldPos: number;
  endFieldPos: number;
  plays: number;
  yards: number;
  result: DriveResult;
}

export function parseDrives(events: PlayEvent[]): Drive[] {
  const drives: Drive[] = [];
  let current: {
    possession: 'home' | 'away';
    startFieldPos: number;
    lastFieldPos: number;
    playCount: number;
  } | null = null;

  function finishDrive(result: DriveResult) {
    if (!current) return;
    drives.push({
      possession: current.possession,
      startFieldPos: current.startFieldPos,
      endFieldPos: current.lastFieldPos,
      plays: current.playCount,
      yards: current.lastFieldPos - current.startFieldPos,
      result,
    });
    current = null;
  }

  for (const ev of events) {
    if (isSeparator(ev.type) || ev.type === 'extra_point') continue;
    if (ev.type === 'kickoff') {
      if (current) finishDrive('end');
      continue;
    }
    if (!current || current.possession !== ev.possession) {
      if (current) finishDrive('end');
      current = {
        possession: ev.possession,
        startFieldPos: ev.fieldPos,
        lastFieldPos: ev.fieldPos,
        playCount: 0,
      };
    }
    current.lastFieldPos = ev.fieldPos + (ev.yardsGained > 0 ? ev.yardsGained : 0);
    current.playCount++;
    if (ev.type === 'touchdown') { current.lastFieldPos = 100; finishDrive('td'); }
    else if (ev.type === 'field_goal_good') finishDrive('fg');
    else if (ev.type === 'field_goal_miss') finishDrive('downs');
    else if (ev.type === 'punt') finishDrive('punt');
    else if (ev.type === 'interception' || ev.type === 'fumble') finishDrive('turnover');
  }
  if (current) finishDrive('end');
  return drives;
}

export const RESULT_COLORS: Record<DriveResult, string> = {
  td: '#22c55e', fg: '#eab308', turnover: '#ef4444', punt: '#9ca3af', downs: '#9ca3af', end: '#6b7280',
};
export const RESULT_LABELS: Record<DriveResult, string> = {
  td: 'TD', fg: 'FG', turnover: 'TO', punt: 'Punt', downs: 'Downs', end: '—',
};

export function DriveChart({ drives, homeColor, awayColor, homeAbbr, awayAbbr }: {
  drives: Drive[];
  homeColor: string;
  awayColor: string;
  homeAbbr: string;
  awayAbbr: string;
}) {
  if (drives.length === 0) return (
    <div className="text-sm text-[var(--text-sec)] text-center py-8 italic">No drives yet</div>
  );

  return (
    <div className="space-y-1">
      {drives.map((drive, idx) => {
        const teamColor = drive.possession === 'home' ? homeColor : awayColor;
        const teamAbbr = drive.possession === 'home' ? homeAbbr : awayAbbr;
        const startPct = clamp(drive.startFieldPos, 0, 100);
        const endPct = clamp(drive.endFieldPos, 0, 100);
        const barLeft = Math.min(startPct, endPct);
        const barWidth = Math.max(Math.abs(endPct - startPct), 2);

        return (
          <div key={idx} className="flex items-center gap-2">
            <span className="text-[10px] font-bold w-8 text-right shrink-0 team-color-text" style={teamColorStyle(teamColor)}>
              {teamAbbr}
            </span>
            <div className="flex-1 relative h-5 bg-[var(--surface-2)] rounded overflow-hidden">
              {/* 20-yard markers */}
              {[20, 40, 50, 60, 80].map(yd => (
                <div key={yd} className="absolute top-0 bottom-0 w-px bg-[var(--border)] opacity-40"
                  style={{ left: `${yd}%` }} />
              ))}
              {/* Drive bar */}
              <div className="absolute top-1 bottom-1 rounded transition-all duration-300 team-color-dot"
                style={{ left: `${barLeft}%`, width: `${barWidth}%`, backgroundColor: teamColor + 'cc', '--tc': teamColor } as CSSProperties} />
              {/* Result marker */}
              <div className="absolute top-0 bottom-0 w-1 rounded"
                style={{ left: `${clamp(endPct - 0.5, 0, 99.5)}%`, backgroundColor: RESULT_COLORS[drive.result] }} />
            </div>
            <span className="text-[10px] font-bold w-10 shrink-0" style={{ color: RESULT_COLORS[drive.result] }}>
              {RESULT_LABELS[drive.result]}
              {drive.result === 'td' || drive.result === 'fg' ? '' : ` ${drive.yards > 0 ? '+' : ''}${drive.yards}`}
            </span>
          </div>
        );
      })}
      {/* Legend */}
      <div className="flex gap-3 justify-center pt-2 flex-wrap">
        {(['td', 'fg', 'turnover', 'punt'] as DriveResult[]).map(r => (
          <div key={r} className="flex items-center gap-1">
            <div className="w-2 h-2 rounded-full" style={{ backgroundColor: RESULT_COLORS[r] }} />
            <span className="text-[9px] text-[var(--text-sec)]">{RESULT_LABELS[r]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Play-by-play styling
// ---------------------------------------------------------------------------

export function playBg(type: PlayEvent['type']): string {
  switch (type) {
    case 'touchdown': return 'bg-green-50 border-l-3 border-green-500';
    case 'field_goal_good': return 'bg-green-50/60 border-l-3 border-green-400';
    case 'interception': case 'fumble': return 'bg-red-100 border-l-4 border-red-600';
    case 'sack': return 'bg-red-50/60 border-l-3 border-red-300';
    case 'penalty': return 'bg-amber-50 border-l-3 border-amber-400';
    case 'halftime': case 'quarter_end': case 'two_minute_warning': case 'overtime': case 'final':
      return 'bg-[var(--surface-2)] border-l-3 border-[var(--border)]';
    case 'timeout': return 'bg-blue-50 border-l-3 border-blue-400';
    case 'extra_point': return 'bg-green-50/30';
    default: return 'hover:bg-[var(--surface-2)]/50';
  }
}

export function isTurnover(type: PlayEvent['type']): boolean {
  return type === 'interception' || type === 'fumble';
}

export function playTextColor(type: PlayEvent['type']): string {
  switch (type) {
    case 'touchdown': return 'text-green-700 font-bold';
    case 'field_goal_good': return 'text-green-600 font-semibold';
    case 'interception': case 'fumble': return 'text-red-700 font-bold';
    case 'sack': return 'text-red-600';
    case 'penalty': return 'text-amber-700';
    case 'halftime': case 'quarter_end': case 'two_minute_warning': case 'overtime': case 'final':
      return 'text-[var(--text-sec)] italic font-semibold';
    case 'timeout': return 'text-blue-700 font-semibold';
    default: return 'text-[var(--text)]';
  }
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

/** A play's line with its play-type icon in front, unless the Live Coach formatter already gave it one. */
export function withPlayIcon(evt: PlayEvent): string {
  const desc = evt.description;
  if (/^[🏃🎯🚀⚡🛡🥾🏹🎭]/.test(desc)) return desc;
  const ICONS: Partial<Record<string, string>> = {
    run: '🏃',
    pass_complete: '🎯',
    pass_incomplete: '🎯',
    sack: '💥',
    interception: '🔄',
    fumble: '🔄',
    punt: '🥾',
    field_goal_good: '🏹',
    field_goal_miss: '🏹',
    touchdown: '🏆',
  };
  const icon = ICONS[evt.type];
  return icon ? `${icon} ${desc}` : desc;
}

const CHIP_PLAY_TYPES = new Set(['run', 'pass_complete', 'pass_incomplete', 'sack', 'interception', 'fumble', 'touchdown', 'field_goal_good', 'field_goal_miss', 'punt']);

/**
 * The result chip shown over the 2D field when a play is revealed ("TOUCHDOWN", "+7 GAIN"), and how long it stays.
 * Null for events that are not plays. Turnovers and scores stay up longer so they are not missed.
 */
export function outcomeChipFor(event: PlayEvent | null | undefined): { text: string; color: string; ms: number } | null {
  if (!event || !event.type || !CHIP_PLAY_TYPES.has(event.type)) return null;
  let text = '';
  let color = 'bg-gray-700';
  const yds = event.yardsGained;

  if (event.type === 'field_goal_good') {
    text = '✅ FIELD GOAL GOOD'; color = 'bg-green-600';
  } else if (event.type === 'field_goal_miss') {
    text = '❌ NO GOOD'; color = 'bg-red-600';
  } else if (event.type === 'touchdown' || event.isScoring) {
    text = '🏆 TOUCHDOWN'; color = 'bg-green-600';
  } else if (event.type === 'interception') {
    text = '🔄 INTERCEPTED'; color = 'bg-orange-600';
  } else if (event.type === 'fumble') {
    text = '🔄 FUMBLE'; color = 'bg-orange-600';
  } else if (event.type === 'punt') {
    text = `🥾 PUNT ${yds > 0 ? `(${yds} yds)` : ''}`; color = 'bg-gray-600';
  } else if (event.type === 'pass_incomplete') {
    text = 'INCOMPLETE'; color = 'bg-gray-600';
  } else if (yds > 0) {
    const isFirstDown = event.down >= 1 && yds >= event.yardsToGo;
    if (isFirstDown) {
      text = `📍 1ST DOWN (+${yds})`; color = 'bg-yellow-500';
    } else {
      text = `+${yds} GAIN`; color = 'bg-blue-600';
    }
  } else if (yds < 0) {
    text = `${yds} LOSS`; color = 'bg-red-600';
  } else if (yds === 0 && event.type === 'run') {
    text = 'NO GAIN'; color = 'bg-gray-600';
  }
  if (!text) return null;

  const turnover = text.includes('🔄');
  const bigPlay = ['🏆', '✅', '❌', '🔄'].some(icon => text.includes(icon));
  return { text, color, ms: turnover ? 7000 : bigPlay ? 5500 : 1500 };
}

/** The result chip itself, pinned to the top of the field box. */
export function OutcomeChip({ chip }: { chip: { text: string; color: string } }) {
  return (
    <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 animate-bounce-in">
      <div className={`${chip.color} text-white font-black text-sm px-4 py-1.5 rounded-full shadow-lg`}>
        {chip.text}
      </div>
    </div>
  );
}

export type TabId = 'gamecast' | 'play-by-play' | 'drives' | 'stats';

// ---------------------------------------------------------------------------
// Win Probability Chart
// ---------------------------------------------------------------------------

export function WinProbabilityChart({
  events,
  totalEvents,
  homeColor,
  awayColor,
  homeAbbr,
  awayAbbr,
  userIsHome,
}: {
  events: PlayEvent[];
  totalEvents: number;
  homeColor: string;
  awayColor: string;
  homeAbbr: string;
  awayAbbr: string;
  userIsHome: boolean;
}) {
  if (events.length < 2) return null;

  // Orientation: user's team is always at the TOP of the Y-axis
  const topColor = userIsHome ? homeColor : awayColor;
  const botColor = userIsHome ? awayColor : homeColor;
  const topAbbr = userIsHome ? homeAbbr : awayAbbr;
  const botAbbr = userIsHome ? awayAbbr : homeAbbr;

  const W = 600;
  const H = 120;
  const PAD_X = 0;
  const PAD_Y = 8;
  const chartW = W - PAD_X * 2;
  const chartH = H - PAD_Y * 2;

  // Win probability for the "top" team (user's team) at each event
  // Higher k = more sensitive to score changes, more visual movement
  const probPoints: number[] = events.map(ev => {
    const diff = ev.homeScore - ev.awayScore;
    // Gentler curve: 13-pt lead in Q3 ≈ 87%, not 100%
    const quarterWeight = ev.quarter >= 4 ? 2.0 : ev.quarter >= 3 ? 1.3 : ev.quarter >= 2 ? 1.1 : 1;
    const k = 0.08 * quarterWeight; // 0.08 base: more realistic probabilities
    const homeProb = 1 / (1 + Math.exp(-k * diff));
    return userIsHome ? homeProb : 1 - homeProb;
  });

  const fullLen = Math.max(totalEvents, events.length, 1);
  const xStep = chartW / Math.max(1, fullLen - 1);
  const midY = PAD_Y + chartH / 2;
  const points = probPoints.map((p, i) => ({
    x: PAD_X + i * xStep,
    y: PAD_Y + (1 - p) * chartH, // top = user's team winning
  }));

  const lastPt = points[points.length - 1];
  const lastProb = probPoints[probPoints.length - 1];
  const topPct = Math.round(lastProb * 100);
  const botPct = 100 - topPct;
  const leadingColor = lastProb >= 0.5 ? topColor : botColor;

  const pathD = points.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
  const areaD = `${pathD} L ${lastPt.x.toFixed(1)} ${midY} L ${PAD_X} ${midY} Z`;

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-3">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-sec)]">Win Probability</span>
        <div className="flex items-center gap-3 text-xs font-bold">
          <span className="team-color-text" style={teamColorStyle(topColor)}>{topAbbr} {topPct}%</span>
          <span className="team-color-text" style={teamColorStyle(botColor)}>{botAbbr} {botPct}%</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 100 }} preserveAspectRatio="none">
        <line x1={PAD_X} y1={midY} x2={W - PAD_X} y2={midY} stroke="var(--border)" strokeWidth="1" strokeDasharray="4 3" />
        <defs>
          <clipPath id="clip-above-mid">
            <rect x={PAD_X} y={0} width={chartW} height={midY} />
          </clipPath>
          <clipPath id="clip-below-mid">
            <rect x={PAD_X} y={midY} width={chartW} height={chartH} />
          </clipPath>
        </defs>
        <path d={areaD} fill={topColor} opacity={0.15} clipPath="url(#clip-above-mid)" />
        <path d={areaD} fill={botColor} opacity={0.15} clipPath="url(#clip-below-mid)" />
        {/* Line segments colored by who's favored at each point */}
        {points.map((pt, i) => {
          if (i === 0) return null;
          const prev = points[i - 1];
          const segColor = probPoints[i] >= 0.5 ? topColor : botColor;
          return (
            <line
              key={i}
              x1={prev.x} y1={prev.y}
              x2={pt.x} y2={pt.y}
              stroke={segColor} strokeWidth="2" strokeLinejoin="round"
            />
          );
        })}
        {[0.25, 0.5, 0.75].map((frac, i) => {
          const x = PAD_X + frac * chartW;
          return (
            <g key={i}>
              <line x1={x} y1={PAD_Y} x2={x} y2={PAD_Y + chartH} stroke="var(--border)" strokeWidth="0.5" opacity={0.5} />
              <text x={x} y={H - 1} textAnchor="middle" fill="var(--text-sec)" fontSize="8" opacity={0.6}>
                Q{i + 2}
              </text>
            </g>
          );
        })}
        <circle cx={lastPt.x} cy={lastPt.y} r="3" fill={leadingColor} />
      </svg>
      <div className="flex justify-between text-[10px] mt-0.5">
        <div className="flex flex-col">
          <span style={{ color: topColor }} className="font-bold">{topAbbr}</span>
          <span style={{ color: botColor }} className="font-bold">{botAbbr}</span>
        </div>
      </div>
    </div>
  );
}

/** One-time "moving too slow?" hint pointing at sim-to-end-of-quarter (shown once per device; logs when it is first seen). */
export function SimQuarterHint({ quarter, gameId, onSim, onSimToEnd, onDismiss }: { quarter: number; gameId: string; onSim: () => void; onSimToEnd: () => void; onDismiss: () => void }) {
  useEffect(() => { trackEvent('sim_quarter_hint_shown', { game_id: gameId, quarter }); }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- once per mount
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 dark:bg-blue-950/40 dark:border-blue-900 px-3 py-2 text-xs">
      <span className="text-base leading-none" aria-hidden>⏩</span>
      <span className="flex-1 min-w-[12rem] text-[var(--text)]">
        <span className="font-semibold">No need to watch every snap.</span>{' '}
        Sim to the next quarter, or sim to the final whistle. The result counts either way.
      </span>
      <button onClick={onSim} className="shrink-0 rounded-md bg-blue-600 px-2.5 py-1.5 font-bold text-white hover:bg-blue-700">
        {simQuarterLabel(quarter)}
      </button>
      <button onClick={onSimToEnd} className="shrink-0 rounded-md border border-blue-300 bg-white px-2.5 py-1.5 font-bold text-blue-700 hover:bg-blue-100">
        Sim to End
      </button>
      <button onClick={onDismiss} aria-label="Dismiss" className="shrink-0 px-1 text-[var(--text-sec)] hover:text-[var(--text)]">✕</button>
    </div>
  );
}
