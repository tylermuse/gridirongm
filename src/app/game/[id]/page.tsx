'use client';

import { use, useRef, useEffect, useState, useCallback, useMemo, Fragment } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useGameStore, flushToStorage, flushPendingSave } from '@/lib/engine/store';
import { GameShell } from '@/components/game/GameShell';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { simulatePlayByPlay, liveGameToGameResult, livePlayerStatsAtEvent, deriveScoringPlaysFromEvents, type LiveGamePlan } from '@/lib/engine/playByPlay';
import { isPlayerSuspended } from '@/lib/engine/discipline';
import { isSittingOut } from '@/lib/engine/sitOuts';
import { pushSimTelemetryRecord, meanStarterOvr } from '@/lib/engine/simTelemetry';
import { createLiveCoachEngine, type LiveCoachEngine } from '@/lib/engine/liveCoachEngine';
import { atDepthPositions, lineupDepthChart } from '@/lib/engine/lineup';
import { gameDayRoster } from '@/lib/engine/gameDay';
import { qbOutNotice } from '@/lib/engine/qbStatus';
import { playerAvailable } from '@/lib/engine/simulate';
import { Confetti } from '@/components/ui/Confetti';
import { AnimatedField } from '@/components/game/AnimatedField';
import { LiveSim3D, useSim3DMode, readSim3DPref, sim3dTestArm } from '@/components/game/LiveSim3D';
import { AdBreakOverlay } from '@/components/game/AdBreakOverlay';
import { adBreakProvider, adBreakSlotFor, preloadApplixir, type AdBreakSlot, type AdBreakOutcome } from '@/lib/ads/adBreaks';
import { sim3dCapArm, readSim3DQuota, countGame, SIM3D_WEEKLY_FREE_GAMES, type Sim3DQuotaState } from '@/lib/sim3dQuota';
import { nextSnapSituation } from '@/lib/engine/scorebugSituation';
import { clockSeconds, formationForSet, scoreBeforeTry } from '@/lib/engine/liveSim3d';
import { ScoreBug } from '@/components/game/ScoreBug';
import { GamePlanModal } from '@/components/game/GamePlanModal';
import { buildMatchupMetrics, rankForMetric } from '@/lib/engine/matchupRanks';
import { PlayCallMenu, type PlayCallType } from '@/components/game/PlayCallMenu';
import { FullscreenOverlay } from '@/components/game/FullscreenOverlay';
import { DefenseCallMenu } from '@/components/game/DefenseCallMenu';
import type { DefensiveLook } from '@/lib/engine/defensiveLooks';
import type { PlayEvent, LiveGameResult } from '@/lib/engine/playByPlay';
import { generateHalftimeBreakdown, generateHalftimeAudioBreakdown, COMMENTATORS } from '@/lib/engine/debate';
import { useGameBroadcast } from '@/lib/engine/useGameBroadcast';
import { broadcastClipLines, simAllows, teaserEndIndex } from '@/lib/engine/gameBroadcast';
import { UNLOCK_AUDIO } from '@/lib/engine/unlockAudio';
import { buildPregameFacts, generateTemplatedPregame } from '@/lib/engine/pregameShow';
import { useExhibition, isExhibitionGameId, stashUploadForSeason } from '@/lib/engine/exhibition';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { trackEvent } from '@bs/core/analytics/track';
import { simQuarterLabel } from '@/components/game/simQuarterLabel';
import { trackFeature } from '@bs/core/analytics/feature';
import { EMPTY_BOOTH_RECORD, judgeFollow, type BoothFollow, type BoothHost, type BoothRecord, type BoothTake } from '@/lib/engine/boothAdvice';
import type { Player, Position, GameResult, Team, PlayerStats } from '@/types';
import { pricingHref } from '@bs/core/analytics/paywall';
import { openUpgradeOffer } from '@/lib/upgradeOffer';

/** Merge two player-stat maps by summing numeric fields. Used to combine the
 *  pre-pivot bucket stats (plays the pre-sim ran before the user took over)
 *  with the live engine's own stats (plays the user coached after the pivot).
 *  The two sources cover disjoint plays, so summation is additive.
 *  gamesPlayed is pinned to 1 rather than summed. */
function mergePlayerStats(
  base: Record<string, Partial<PlayerStats>>,
  extra: Record<string, Partial<PlayerStats>>,
): Record<string, Partial<PlayerStats>> {
  const out: Record<string, Partial<PlayerStats>> = {};
  for (const [pid, st] of Object.entries(base)) out[pid] = { ...st };
  for (const [pid, st] of Object.entries(extra)) {
    const cur = (out[pid] ? { ...out[pid] } : {}) as Record<string, number>;
    for (const key in st) {
      const v = (st as Record<string, number>)[key];
      if (typeof v !== 'number') continue;
      cur[key] = key === 'gamesPlayed' ? 1 : (cur[key] ?? 0) + v;
    }
    cur.gamesPlayed = 1;
    out[pid] = cur as Partial<PlayerStats>;
  }
  return out;
}

// Audio play-by-play broadcast. In prod it's a Premium feature (gated on tier
// below + server-side in /api/game-audio). This env flag is only a local-dev
// override so it can be tested on localhost without a premium account.
const GAME_AUDIO_DEV_OVERRIDE = process.env.NEXT_PUBLIC_GAME_AUDIO === '1';
/** What to tell the player when a broadcast stops. The game itself keeps playing. */
function broadcastErrorText(code: string | null): string {
  if (code === 'tts_quota') return 'The studio voices are over capacity right now. The game keeps playing without audio.';
  if (code === 'premium_required' || code === 'auth_required') return 'The live audio broadcast is a Premium feature.';
  if (code === 'not_configured') return "The audio broadcast isn't set up on this server yet.";
  return 'The audio broadcast dropped out. The game keeps playing, and you can retry any time.';
}
/**
 * 3D live sim is free for everyone — a retention feature, not a paywall. Decided 2026-11-06 after the two-week
 * launch experiment (/admin/analytics → 3D Live Sim card): 3D-on devices came back after 7+ days ~2× as often
 * (20.7% vs 10.7%) with ~50% more sessions per device. Premium upsells live inside the sim (broadcast teaser,
 * break card) instead of in front of it. Set to false only to make 3D Premium-only again (founders + admins keep it).
 */
const SIM3D_FREE_FOR_ALL = true;
/** UTC day (YYYY-MM-DD) this browser last used the free broadcast teaser; the server enforces the real cap. */
const TEASER_DAY_KEY = 'bsgm.broadcastTeaser.day';
/** How many games this browser has watched with the 3D sim on; the quarter-break Premium cards skip the first one. */
const SIM3D_GAMES_KEY = 'bsgm.sim3d.games';
const utcDay = () => new Date().toISOString().slice(0, 10);
/** Where the in-sim Premium card shows: the breaks between quarters, the end of the free broadcast teaser, and a
 *  capped free device that has used this week's 3D games (src/lib/sim3dQuota.ts). */
type UpsellReason = 'q1' | 'half' | 'q3' | 'teaser_end' | 'cap_out';
/** One benefit per break, so a free player watching a whole game in 3D sees the case for Premium once, in three parts. */
const UPSELL_COPY: Record<UpsellReason, { title: string; body: string }> = {
  q1: {
    title: 'End of the first quarter — want the call?',
    body: 'Premium puts Marcus & Tony on every play of every game: a live audio broadcast synced to the 3D sim.',
  },
  half: {
    title: "Halftime. Here's what Premium adds",
    body: 'A spoken halftime breakdown of both teams and second-half adjustments.',
  },
  q3: {
    title: 'End of the third quarter',
    body: 'Premium also means no ads, 3× the scout points and free-agent intel, and Team Spotlight episodes every month. Cancel anytime.',
  },
  teaser_end: {
    title: 'That was Marcus & Tony on the call.',
    body: 'Premium puts the live broadcast on every play of every game, plus the spoken halftime breakdown, AI commentary and no ads.',
  },
  cap_out: {
    title: `You've watched your ${SIM3D_WEEKLY_FREE_GAMES} free 3D games this week.`,
    body: 'Premium is unlimited 3D for every game, with Marcus & Tony on the call. Your free 3D games reset Monday, and the game keeps playing in 2D.',
  },
};

// ---------------------------------------------------------------------------
// Speed settings
// ---------------------------------------------------------------------------

type Speed = '0.5x' | '1x' | '2x' | '5x' | 'max';

const SPEED_MS: Record<Speed, number> = {
  '0.5x': 15000,
  '1x': 8000,
  '2x': 3500,
  '5x': 800,
  'max': 0,
};

/** Calling the defense in Live Coach is opt-in and remembered per browser. */
const CALL_DEFENSE_KEY = 'bs-live-coach-call-defense';
function readCallDefensePref(): boolean {
  try { return window.localStorage.getItem(CALL_DEFENSE_KEY) === '1'; } catch { return false; }
}

/** How long a play the user did not call on offense stays up before the engine moves on: animation, reading time,
 *  and extra dwell for a turnover, score or kick. A broadcast paces this itself. */
function playDwellMs(speed: Speed, lastEvent: PlayEvent | undefined, broadcastDriving: boolean): number {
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

function clamp(val: number, min: number, max: number) {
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
const FATIGUE_RATE: Partial<Record<Position, number>> = {
  RB: 4.0,
  WR: 2.4,
  TE: 2.4,
  QB: 0.4,
};

// Skill slots shown on the field, in display order, with how many start.
const FATIGUE_SLOTS: { pos: Position; starters: number }[] = [
  { pos: 'QB', starters: 1 },
  { pos: 'RB', starters: 1 },
  { pos: 'WR', starters: 2 },
  { pos: 'TE', starters: 1 },
];

// Below this effective energy a gassed starter is pulled for the next man up.
const FATIGUE_SUB_THRESHOLD = 40;

interface FieldSlot {
  pos: Position;
  active: Player;
  resting: Player | null;   // the gassed starter, when a sub is on the field
  energy: number;           // 0-99 effective energy of the ACTIVE player
  subbed: boolean;
}

// Effective energy of a player given their accumulated usage this game.
function fatigueEnergy(p: Player, load: number): number {
  const rate = FATIGUE_RATE[p.position] ?? 1.5;
  return clamp(Math.round((p.ratings?.stamina ?? 70) - load * rate), 0, 99);
}

// Build the current on-field skill lineup for the possessing offense, applying
// auto-subs when enabled. `sidePlayers` is expected in depth-chart order.
function computeFatigueLineup(
  event: PlayEvent | null,
  homePlayers: Player[],
  awayPlayers: Player[],
  autoSubsOn: boolean,
): FieldSlot[] {
  if (!event) return [];
  const bucket = event.possession === 'home' ? event.homeBucketSnap : event.awayBucketSnap;
  const sidePlayers = event.possession === 'home' ? homePlayers : awayPlayers;
  // Usage (a proxy for snaps) per player id, from the cumulative bucket snapshot.
  const usage: Record<string, number> = {};
  if (bucket) {
    for (const [pid, r] of Object.entries(bucket.perRusher)) usage[pid] = (usage[pid] ?? 0) + r.attempts;
    for (const [pid, rc] of Object.entries(bucket.perReceiver)) usage[pid] = (usage[pid] ?? 0) + rc.targets;
  }
  const slots: FieldSlot[] = [];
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

function isSeparator(type: PlayEvent['type']): boolean {
  return ['quarter_end', 'halftime', 'two_minute_warning', 'overtime', 'final', 'timeout'].includes(type);
}

function downLabel(down: number, yardsToGo: number): string {
  if (down < 1 || down > 4) return '';
  const ordinals = ['1st', '2nd', '3rd', '4th'];
  return `${ordinals[down - 1]} & ${yardsToGo <= 0 ? 'Goal' : yardsToGo}`;
}

/** Line of scrimmage as an NFL-style spot, e.g. "SF 35", "50", "KC 12".
 *  fieldPos = yards from the possessing team's own end zone. */
function ballOnLabel(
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

function QuarterScoreTable({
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
          <td className="py-1 font-bold team-color-text" style={{ color: awayColor }}>{awayAbbr}</td>
          {awayByQ.map((pts, i) => (
            <td key={i} className="py-1 text-center text-[var(--text)]">{pts}</td>
          ))}
          <td className="py-1 text-center font-black text-[var(--text)]">{awayTotal}</td>
        </tr>
        <tr>
          <td className="py-1 font-bold team-color-text" style={{ color: homeColor }}>{homeAbbr}</td>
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

type DriveResult = 'td' | 'fg' | 'punt' | 'turnover' | 'downs' | 'end';

interface Drive {
  possession: 'home' | 'away';
  startFieldPos: number;
  endFieldPos: number;
  plays: number;
  yards: number;
  result: DriveResult;
}

function parseDrives(events: PlayEvent[]): Drive[] {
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

const RESULT_COLORS: Record<DriveResult, string> = {
  td: '#22c55e', fg: '#eab308', turnover: '#ef4444', punt: '#9ca3af', downs: '#9ca3af', end: '#6b7280',
};
const RESULT_LABELS: Record<DriveResult, string> = {
  td: 'TD', fg: 'FG', turnover: 'TO', punt: 'Punt', downs: 'Downs', end: '—',
};

function DriveChart({ drives, homeColor, awayColor, homeAbbr, awayAbbr }: {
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
            <span className="text-[10px] font-bold w-8 text-right shrink-0 team-color-text" style={{ color: teamColor }}>
              {teamAbbr}
            </span>
            <div className="flex-1 relative h-5 bg-[var(--surface-2)] rounded overflow-hidden">
              {/* 20-yard markers */}
              {[20, 40, 50, 60, 80].map(yd => (
                <div key={yd} className="absolute top-0 bottom-0 w-px bg-[var(--border)] opacity-40"
                  style={{ left: `${yd}%` }} />
              ))}
              {/* Drive bar */}
              <div className="absolute top-1 bottom-1 rounded transition-all duration-300"
                style={{ left: `${barLeft}%`, width: `${barWidth}%`, backgroundColor: teamColor + 'cc' }} />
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

function playBg(type: PlayEvent['type']): string {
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

function isTurnover(type: PlayEvent['type']): boolean {
  return type === 'interception' || type === 'fumble';
}

function playTextColor(type: PlayEvent['type']): string {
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

type TabId = 'gamecast' | 'play-by-play' | 'drives' | 'stats';

// ---------------------------------------------------------------------------
// Win Probability Chart
// ---------------------------------------------------------------------------

function WinProbabilityChart({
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
          <span className="team-color-text" style={{ color: topColor }}>{topAbbr} {topPct}%</span>
          <span className="team-color-text" style={{ color: botColor }}>{botAbbr} {botPct}%</span>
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

// ---------------------------------------------------------------------------
// Pre-matchup team stat rankings (read-only; reuses standings/stats aggregates)
// ---------------------------------------------------------------------------
function ordinalRank(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

/**
 * Compact pre-game card showing where both teams rank league-wide in four key
 * categories: points/game, passing yards/game, rushing yards/game, and points
 * allowed/game. Read-only: it reuses the exact aggregates from the Standings page
 * (record.pointsFor / record.pointsAgainst) and the Stats page (team passing +
 * rushing yards per game), so ranks match those pages exactly. No engine changes.
 */
function MatchupRankings({ homeTeam, awayTeam, teams, players }: {
  homeTeam: Team;
  awayTeam: Team;
  teams: Team[];
  players: Player[];
}) {
  const anyGames = teams.some(t => t.record.wins + t.record.losses + t.record.ties > 0);
  if (!anyGames) return null;

  // Four ranked pre-matchup categories (PPG, Pass Y/G, Rush Y/G, Pts Allowed/G),
  // computed from the same aggregates as the Standings + Stats pages. See
  // buildMatchupMetrics for the math; kept in a shared util so it's unit-tested.
  const metrics = buildMatchupMetrics(players);
  const rankOf = (t: Team, m: (typeof metrics)[number]) => rankForMetric(t, m, teams);

  const rankColor = (rank: number) => {
    const third = teams.length / 3;
    if (rank <= third) return 'text-green-600';
    if (rank > teams.length - third) return 'text-red-500';
    return 'text-[var(--text)]';
  };

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3">
      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-sec)] text-center mb-2">
        League Ranks
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-3 gap-y-1">
        <div className="text-xs font-bold text-[var(--text)] text-left truncate">{awayTeam.abbreviation}</div>
        <div />
        <div className="text-xs font-bold text-[var(--text)] text-right truncate">{homeTeam.abbreviation}</div>
        {metrics.map(m => {
          const ar = rankOf(awayTeam, m);
          const hr = rankOf(homeTeam, m);
          return (
            <Fragment key={m.key}>
              <div className="flex items-baseline justify-start gap-1.5 text-xs">
                <span className={`tabular-nums font-bold ${rankColor(ar)}`}>{ordinalRank(ar)}</span>
                <span className="tabular-nums text-[var(--text-sec)]">{m.fmt(m.value(awayTeam))}</span>
              </div>
              <div className="text-[10px] text-[var(--text-sec)] whitespace-nowrap text-center px-1">{m.label}</div>
              <div className="flex items-baseline justify-end gap-1.5 text-xs">
                <span className="tabular-nums text-[var(--text-sec)]">{m.fmt(m.value(homeTeam))}</span>
                <span className={`tabular-nums font-bold ${rankColor(hr)}`}>{ordinalRank(hr)}</span>
              </div>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

/** End of a /live exhibition: replay it, pick another matchup, or start a real
 *  season with the uploaded league. Rematch and new matchup stay on this page
 *  load (the league is in memory only); the season reloads into the normal
 *  new-league flow so the player's own save is restored and backed up first. */
function ExhibitionNextSteps({ gameId }: { gameId: string }) {
  const router = useRouter();
  const [startingSeason, setStartingSeason] = useState(false);
  const startSeason = async () => {
    setStartingSeason(true);
    trackEvent('exhibition_next', { game_id: gameId, choice: 'season' });
    try { await stashUploadForSeason(); } catch { /* the import panel still opens; they can re-upload */ }
    window.location.href = '/?import=fbgm';
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button
          variant="primary"
          size="md"
          onClick={() => { trackEvent('exhibition_next', { game_id: gameId, choice: 'rematch' }); router.push('/live?rematch=1'); }}
        >
          Run it back
        </Button>
        <Button
          variant="secondary"
          size="md"
          onClick={() => { trackEvent('exhibition_next', { game_id: gameId, choice: 'matchup' }); router.push('/live'); }}
        >
          New matchup
        </Button>
      </div>
      <div className="pt-3 border-t border-[var(--border)]">
        <p className="text-sm font-semibold">Like what you saw?</p>
        <p className="text-xs text-[var(--text-sec)] mb-2">
          Run this league as GM: draft, trades, free agency and every game in 3D.
        </p>
        <Button variant="secondary" size="sm" busy={startingSeason} onClick={startSeason}>
          Play a full season with this league →
        </Button>
      </div>
      <p className="text-[10px] text-[var(--text-sec)]">Exhibition: not saved to any league.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page component
// ---------------------------------------------------------------------------

export default function GamePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();

  const {
    schedule, teams, players, phase, userTeamId, commitLiveGame, playoffBracket, season,
    initLiveScoreboard, liveScoreboard,
  } = useGameStore();

  // Try schedule first, then check playoff bracket for unplayed matchups
  let game = schedule.find(g => g.id === id) ?? null;
  const playoffMatchup = playoffBracket?.find(m => m.id === id && !m.winnerId && m.homeTeamId && m.awayTeamId) ?? null;
  if (!game && playoffMatchup) {
    // Create a temporary GameResult from the matchup data for the live game engine
    game = {
      id: playoffMatchup.id, week: 99, season,
      homeTeamId: playoffMatchup.homeTeamId!, awayTeamId: playoffMatchup.awayTeamId!,
      homeScore: 0, awayScore: 0, played: false, playerStats: {},
    };
  }
  const isPlayoffGame = !!playoffMatchup || !!playoffBracket?.find(m => m.id === id);
  // /live exhibition: one game between any two teams of an uploaded league,
  // played in memory. Never on the schedule and never committed (see exhibition.ts).
  const exhibition = useExhibition();
  const isExhibition = !!exhibition && exhibition.id === id;
  if (!game && isExhibition) {
    const currentWeek = schedule.find(g => !g.played)?.week ?? 1;
    game = {
      id, week: currentWeek, season,
      homeTeamId: exhibition.homeTeamId, awayTeamId: exhibition.awayTeamId,
      homeScore: 0, awayScore: 0, played: false, playerStats: {},
    };
  }

  // Around-the-League scoreboard: pre-sim the week's other games once on mount
  // (regular season only) so their scores can progress alongside the user's
  // live game + surface at halftime. Idempotent per week in the store.
  useEffect(() => {
    if (phase === 'regular' && !isPlayoffGame && !isExhibition) initLiveScoreboard(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, phase, isPlayoffGame, isExhibition]);
  /** Sit-outs only cost regular-season games. */
  const sitOutsApply = phase === 'regular' && !isPlayoffGame && !isExhibition;
  const homeTeam = game ? teams.find(t => t.id === game.homeTeamId) ?? null : null;
  const awayTeam = game ? teams.find(t => t.id === game.awayTeamId) ?? null : null;
  const homePlayers = useMemo(() => {
    if (!game) return [];
    // Suspended players are ineligible — keep the live-coach path in lockstep
    // with the auto-sim filter at store.ts so a suspended starter doesn't
    // appear in the Watch Live box score after a discipline event fires.
    // Lined up as the depth chart has them: a player placed at another
    // position plays it, at his rating there (same as the quick sim).
    const roster = atDepthPositions(homeTeam, gameDayRoster(homeTeam, players.filter(p => p.teamId === game.homeTeamId && !isPlayerSuspended(p) && !(sitOutsApply && isSittingOut(p, season, game.week)))));
    if (!homeTeam?.depthChart) return roster.sort((a, b) => b.ratings.overall - a.ratings.overall);
    // Lined up so each formation slot's player starts — the 3D lineup reads
    // the first N at each position (lineup.ts).
    const dc = lineupDepthChart(homeTeam, roster);
    return [...roster].sort((a, b) => {
      const ai = dc[a.position as Position]?.indexOf(a.id) ?? -1;
      const bi = dc[b.position as Position]?.indexOf(b.id) ?? -1;
      return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
    });
  }, [game, players, homeTeam, season, sitOutsApply]);
  const awayPlayers = useMemo(() => {
    if (!game) return [];
    const roster = atDepthPositions(awayTeam, gameDayRoster(awayTeam, players.filter(p => p.teamId === game.awayTeamId && !isPlayerSuspended(p) && !(sitOutsApply && isSittingOut(p, season, game.week)))));
    if (!awayTeam?.depthChart) return roster.sort((a, b) => b.ratings.overall - a.ratings.overall);
    // Lined up so each formation slot's player starts — the 3D lineup reads
    // the first N at each position (lineup.ts).
    const dc = lineupDepthChart(awayTeam, roster);
    return [...roster].sort((a, b) => {
      const ai = dc[a.position as Position]?.indexOf(a.id) ?? -1;
      const bi = dc[b.position as Position]?.indexOf(b.id) ?? -1;
      return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
    });
  }, [game, players, awayTeam, season, sitOutsApply]);

  // A depth-chart QB1 who is injured sits without any other notice; say so.
  const qbOutNotices = useMemo(() => {
    const sides = [
      { team: awayTeam, roster: awayPlayers },
      { team: homeTeam, roster: homePlayers },
    ];
    return sides.flatMap(({ team, roster }) => {
      const notice = team ? qbOutNotice(roster, team.depthChart) : null;
      return notice && team ? [{ team, ...notice }] : [];
    });
  }, [homeTeam, awayTeam, homePlayers, awayPlayers]);

  // Determine if user is in this game and needs to set a game plan first
  const userInGame = !!game && (game.homeTeamId === userTeamId || game.awayTeamId === userTeamId);
  const userTeamSide: 'home' | 'away' | null = !game ? null
    : game.homeTeamId === userTeamId ? 'home'
    : game.awayTeamId === userTeamId ? 'away'
    : null;

  // Pregame Show open state (declared early: every playback loop below is
  // held while it's up, so nothing sims behind the modal before Kick Off).
  const pregameSeenKey = `bsfb-pregame-seen-${id}`;
  const PREGAME_AUTO_OFF_KEY = 'bsfb-pregame-auto-off';
  // An exhibition goes straight to kickoff: the whole point of /live is the 3D game.
  const [pregameOpen, setPregameOpen] = useState(userInGame && !!game && !game.played && !isExhibition);
  const [pregameAutoOff, setPregameAutoOff] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const autoOff = window.localStorage.getItem(PREGAME_AUTO_OFF_KEY) === '1';
      setPregameAutoOff(autoOff);
      if (autoOff || window.sessionStorage.getItem(pregameSeenKey)) setPregameOpen(false);
    } catch { /* storage unavailable — keep default */ }
  }, [pregameSeenKey]);

  // Game plan is no longer a gate before the live sim — the sim starts
  // immediately (default plan) and the user opens the Game Plan modal from the
  // in-sim button if they want to adjust. Kept as always-true so the sim-init
  // guard below still reads cleanly.
  const [gamePlanReady, setGamePlanReady] = useState(true);
  const [livePlan, setLivePlan] = useState<LiveGamePlan | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  // Mid-game game-plan adjustment modal (shown via the "Game Plan" button when paused)
  const [showMidGamePlan, setShowMidGamePlan] = useState(false);
  const [showHalftimeReport, setShowHalftimeReport] = useState(false);
  // Whether closing the Halftime Report should resume playback (true when it
  // auto-opened mid-game or was opened while the game was playing).
  const resumeAfterHalftimeRef = useRef(false);
  // Premium spoken halftime breakdown (Marcus + Tony).
  const [htAudio, setHtAudio] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');
  const htAudioRef = useRef<HTMLAudioElement | null>(null);
  // The rendered breakdown for this game's half (object URL): replays are
  // instant and never regenerate.
  const htUrlRef = useRef<string | null>(null);
  // False once the report is closed, so a breakdown that finishes rendering
  // after the user left doesn't start talking.
  const htWantedRef = useRef(false);

  // Persist the confirmed game plan across a mobile back-nav remount. Without it,
  // gamePlanReady + livePlan (ephemeral React state) reset to the modal's defaults
  // whenever the user navigates back and the page remounts. Keyed by game id in
  // sessionStorage; restored on mount. Restoring in an effect (not a lazy useState
  // initializer) keeps SSR and the first client render identical, so there's no
  // hydration mismatch — worst case a brief flash of the modal before it restores.
  const planStorageKey = `bsfb-gameplan-${id}`;
  useEffect(() => {
    if (!userInGame || typeof window === 'undefined') return;
    try {
      const raw = window.sessionStorage.getItem(planStorageKey);
      if (raw) {
        const saved = JSON.parse(raw) as { plan: LiveGamePlan | null };
        setLivePlan(saved.plan);
        setGamePlanReady(true);
      }
    } catch { /* ignore corrupt / unavailable storage */ }
  }, [planStorageKey, userInGame]);

  const simRef = useRef<LiveGameResult | null>(null);
  if (simRef.current === null && homeTeam && awayTeam && game && !game.played && gamePlanReady && !simError) {
    try {
      const mcafeeMode = useGameStore.getState().leagueSettings?.mcafeeMode ?? false;
      simRef.current = simulatePlayByPlay(
        homeTeam, awayTeam, homePlayers, awayPlayers, isPlayoffGame, mcafeeMode,
        livePlan ?? undefined,
      );
      // Sim-balance telemetry (dev-only, gated on features.devPanels in the
      // store sink). Live-sim path is a separate branch from fast-sim, so
      // append the same record shape here at result time.
      if (simRef.current) {
        const homeOvr = meanStarterOvr(homePlayers);
        const awayOvr = meanStarterOvr(awayPlayers);
        const ovrDelta = homeOvr - awayOvr;
        const scoreDelta = simRef.current.homeScore - simRef.current.awayScore;
        const homeWon = scoreDelta > 0;
        pushSimTelemetryRecord({
          gameId: game.id,
          week: game.week,
          season: game.season,
          homeTeam: game.homeTeamId,
          awayTeam: game.awayTeamId,
          homeOvr,
          awayOvr,
          ovrDelta,
          homeScore: simRef.current.homeScore,
          awayScore: simRef.current.awayScore,
          scoreDelta,
          simMode: 'live',
          upset: Math.abs(ovrDelta) >= 4 && ((ovrDelta > 0) !== homeWon),
          createdAt: Date.now(),
        });
      }
    } catch (err) {
      console.error('[Watch Live] simulatePlayByPlay error:', err);
      setSimError(err instanceof Error ? err.message : 'Failed to start simulation');
    }
  }
  const liveResult = simRef.current;

  // Animation state
  const [revealedCount, setRevealedCount] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>('1x');
  // Fatigue-based auto-subs — display-only mid-game rotation. Default ON.
  const [autoSubsOn, setAutoSubsOn] = useState(true);
  const [committed, setCommitted] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('gamecast');
  // Live Coach mode — when on, the playback pauses before each user offensive
  // snap and shows the play call menu. Toggleable at any time during the game.
  // Defaults ON only for games the user is actively managing (userTeamSide set);
  // spectator / sim-past-weeks games start OFF so they simulate without pausing.
  // A /live exhibition starts with Live Coach and Call Defense on: the player
  // coaches their roster from the first snap (the call menu is kept in view, below).
  const [liveCoachOn, setLiveCoachOn] = useState(userTeamSide !== null);
  const [liveCoachPaused, setLiveCoachPaused] = useState(false);
  // Keep the call menu on screen when the game stops for the user's call: off
  // screen, a paused 3D game just looks frozen, and on phones the menu sat
  // below the field so every play meant scrolling down to call it. Only the
  // in-flow slot (below lg) moves the page; the desktop sidebar slot is sticky.
  useEffect(() => {
    if (!liveCoachPaused) return;
    const id = requestAnimationFrame(() => {
      const slot = [...document.querySelectorAll<HTMLElement>('[data-play-call-slot]')]
        .find(el => el.offsetParent !== null && el.childElementCount > 0);
      if (!slot) return;
      const r = slot.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => cancelAnimationFrame(id);
  }, [liveCoachPaused]);
  // Live Coach engine — generates events one-at-a-time after takeover
  const liveEngineRef = useRef<LiveCoachEngine | null>(null);
  const [liveExtraEvents, setLiveExtraEvents] = useState<PlayEvent[]>([]);
  const [liveEnginePivotIdx, setLiveEnginePivotIdx] = useState<number | null>(null);
  // Ask the Booth: the call the user last took from Marcus or Tony, judged once its play is in, and the running record
  const boothFollowRef = useRef<BoothFollow | null>(null);
  const [boothRecord, setBoothRecord] = useState<BoothRecord>(EMPTY_BOOTH_RECORD);
  const [boothVerdict, setBoothVerdict] = useState<{ host: BoothHost; right: boolean; side: BoothFollow['side']; agreed?: boolean; atCount: number } | null>(null);
  useEffect(() => {
    const f = boothFollowRef.current;
    if (!f || !userTeamSide || liveExtraEvents.length <= f.fromIdx) return;
    boothFollowRef.current = null;
    const right = judgeFollow(f, liveExtraEvents, userTeamSide);
    setBoothVerdict(right === null ? null : { host: f.host, right, side: f.side, agreed: f.agreed, atCount: liveExtraEvents.length });
    if (right === null) return;
    const hosts: BoothHost[] = f.agreed ? ['marcus', 'tony'] : [f.host];
    setBoothRecord(r => {
      const next = { ...r };
      for (const h of hosts) next[h] = { right: r[h].right + (right ? 1 : 0), wrong: r[h].wrong + (right ? 0 : 1) };
      return next;
    });
  }, [liveExtraEvents, userTeamSide]);
  // Guard: prevents the auto-run effect from generating multiple events
  // before the current one has finished animating + pause.
  const pendingAutoPlayRef = useRef(false);
  // Post-play outcome chip — shows result briefly above the field
  const [outcomeChip, setOutcomeChip] = useState<{ text: string; color: string } | null>(null);
  const outcomeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Two-phase reveal: animationComplete tracks whether the current play's
  // field animation has finished. ScoreBug shows previous event's numbers
  // until this becomes true.
  const [animationComplete, setAnimationComplete] = useState(true);
  // 3D live sim: while a play is animating in the sim the page holds its advance (same idea as the broadcast gate)
  const [sim3dPref, setSim3dOn] = useSim3DMode();   // the browser's saved choice; sim3dOn (below) also requires Premium
  const [sim3dActive, setSim3dActive] = useState(false);

  // Combined event stream — use pre-computed events up to the pivot,
  // then engine-generated events after Live Coach took over.
  const allEvents: PlayEvent[] = useMemo(() => {
    const pre = liveResult?.events ?? [];
    if (liveEnginePivotIdx === null) return pre;
    return [...pre.slice(0, liveEnginePivotIdx), ...liveExtraEvents];
  }, [liveResult, liveEnginePivotIdx, liveExtraEvents]);

  const totalEvents = allEvents.length;
  // The game is "finished" when there are no more events AND the engine (if used) reports done
  const engineDone = liveEngineRef.current?.isFinished() ?? false;
  const isFinished = revealedCount >= totalEvents && (liveEnginePivotIdx === null || engineDone);

  const currentEvent = allEvents[revealedCount - 1] ?? null;
  const previousEvent = revealedCount >= 2 ? (allEvents[revealedCount - 2] ?? null) : null;
  const revealedEvents = allEvents.slice(0, revealedCount);

  // Seed and activate the live-coach engine, pivoting from the pre-computed
  // sim at the most recently revealed event. Idempotent (no-op once the
  // engine exists). Previously this logic lived only inline in the toggle
  // button's onClick, so it only ever ran on a manual OFF→ON click — when
  // PR #400 made liveCoachOn default to true, the toggle rendered green
  // but the engine was never created, so the play-call modal (gated on
  // liveEngineRef.current) never rendered and the pre-computed sim kept
  // auto-picking every play.
  // Live Coach telemetry — one record per game-page mount. Answers "do people
  // actually call plays, and how many before they bail?" Events:
  //   live_coach_started        engine created (trigger: default | toggle)
  //   live_coach_play_called    one per user snap decision
  //   live_coach_auto_sim       "Auto-sim rest" from the play-call menu
  //   live_coach_off / _on      toggled from the menu or toolbar
  //   live_coach_game_finished  game reached final with Live Coach having been used
  // A started game with no _finished row = the user left mid-game.
  const lcTelemetryRef = useRef({
    started: false,
    finishedSent: false,
    playsCalled: 0,
    defenseCalled: 0,
    quartersSkipped: 0,
    endedBy: null as null | 'auto_sim' | 'off' | 'end_game',
  });
  const trackLiveCoach = useCallback((event: string, extra?: Record<string, unknown>) => {
    const es = liveEngineRef.current?.getState();
    const userScore = es ? (userTeamSide === 'away' ? es.awayScore : es.homeScore) : null;
    const oppScore = es ? (userTeamSide === 'away' ? es.homeScore : es.awayScore) : null;
    trackEvent(event, {
      game_id: id,
      playoff: isPlayoffGame,
      plays_called: lcTelemetryRef.current.playsCalled,
      quarter: es ? (es.overtime && es.quarter < 5 ? 5 : es.quarter) : null,
      score_diff: userScore !== null && oppScore !== null ? userScore - oppScore : null,
      ...extra,
    });
  }, [id, isPlayoffGame, userTeamSide]);
  const trackPlayCall = useCallback((playCall: PlayCallType) => {
    const es = liveEngineRef.current?.getState();
    lcTelemetryRef.current.playsCalled += 1;
    trackLiveCoach('live_coach_play_called', {
      play: playCall,
      down: es?.down ?? null,
      distance: es?.yardsToGo ?? null,
      field_pos: es?.fieldPos ?? null,
      def_look: es?.defLook ?? null,
    });
  }, [trackLiveCoach]);

  // Calling the defense too: before each opponent scrimmage snap the engine shows their set and waits for a look.
  // Off by default (it roughly doubles the calls in a game) and remembered per browser.
  const [callDefenseOn, setCallDefenseOnState] = useState(isExhibition);
  useEffect(() => {
    // effect-gated read of localStorage so SSR and the first client render agree (no hydration mismatch).
    // An exhibition always starts with Call Defense on, whatever the saved choice.
    setCallDefenseOnState(isExhibition || readCallDefensePref());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Keep the engine in step with the switch (it may have been created before the saved choice was read).
  useEffect(() => {
    liveEngineRef.current?.setCallDefense(callDefenseOn);
  }, [callDefenseOn, liveEnginePivotIdx]);
  const setCallDefenseOn = useCallback((on: boolean, source: 'toolbar' | 'menu') => {
    setCallDefenseOnState(on);
    try { window.localStorage.setItem(CALL_DEFENSE_KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
    liveEngineRef.current?.setCallDefense(on);
    trackLiveCoach(on ? 'live_coach_defense_on' : 'live_coach_defense_off', { source });
  }, [trackLiveCoach]);

  const activateLiveEngine = useCallback((trigger: 'default' | 'toggle') => {
    if (liveEngineRef.current !== null || !homeTeam || !awayTeam) return;
    const seedEvent = allEvents[revealedCount - 1] ?? allEvents[0];
    if (!seedEvent) return;
    liveEngineRef.current = createLiveCoachEngine(
      homeTeam, awayTeam, homePlayers, awayPlayers,
      {
        quarter: seedEvent.quarter,
        timeSecs: parseInt(seedEvent.timeStr.split(':')[0], 10) * 60 + parseInt(seedEvent.timeStr.split(':')[1] ?? '0', 10),
        possession: seedEvent.possession,
        fieldPos: seedEvent.fieldPos,
        down: Math.max(1, seedEvent.down),
        yardsToGo: Math.max(1, seedEvent.yardsToGo),
        homeScore: seedEvent.homeScore,
        awayScore: seedEvent.awayScore,
        isGameOver: false,
        twoMinWarningQ2Fired: seedEvent.quarter > 2 || (seedEvent.quarter === 2 && seedEvent.timeStr <= '2:00'),
        twoMinWarningQ4Fired: seedEvent.quarter > 4 || (seedEvent.quarter === 4 && seedEvent.timeStr <= '2:00'),
        overtime: seedEvent.quarter > 4,
        awaitingXpChoice: false,
        awaitingKickoffChoice: false,
        homeTimeouts: 3,
        awayTimeouts: 3,
      },
      userTeamSide ?? 'home',
      isPlayoffGame,
      { callDefense: callDefenseOn, opponentDefScheme: (() => {
        // the CPU team's defensive scheme (its DC's, else its HC's) tilts which looks it shows the user
        const cpu = (userTeamSide ?? 'home') === 'home' ? awayTeam : homeTeam;
        const dc = cpu.coaches?.find(c => c.role === 'DC'), hc = cpu.coaches?.find(c => c.role === 'HC');
        return dc?.defensiveScheme ?? hc?.defensiveScheme ?? null;
      })() },
    );
    // Pivot right AFTER the seed event so the kept pre-sim slice always
    // includes it. When this runs at kickoff (revealedCount 0) the auto-start
    // reveals event 1 in the same commit; pivoting at 0 left revealedCount one
    // past the end of the event list, so currentEvent was undefined and the
    // field/clock sat frozen for the opening plays until something resynced.
    setLiveEnginePivotIdx(Math.max(1, revealedCount));
    setLiveExtraEvents([]);
    if (!lcTelemetryRef.current.started) {
      lcTelemetryRef.current.started = true;
      trackLiveCoach('live_coach_started', { trigger });
    }
  }, [homeTeam, awayTeam, homePlayers, awayPlayers, allEvents, revealedCount, userTeamSide, isPlayoffGame, trackLiveCoach, callDefenseOn]);

  // Auto-activate as soon as the game is ready when Live Coach defaults ON
  // (managed games) — mirrors what a manual toggle-click already did, so a
  // default-on toggle actually gates play selection instead of just
  // showing green.
  useEffect(() => {
    if (pregameOpen) return; // hold until Kick Off
    if (liveCoachOn && userTeamSide !== null && liveEngineRef.current === null && totalEvents > 0) {
      activateLiveEngine('default');
    }
  }, [liveCoachOn, userTeamSide, totalEvents, activateLiveEngine, pregameOpen]);

  // Close out the Live Coach record once the game reaches its final.
  useEffect(() => {
    const t = lcTelemetryRef.current;
    if (!isFinished || !t.started || t.finishedSent) return;
    t.finishedSent = true;
    trackLiveCoach('live_coach_game_finished', {
      ended_by: t.endedBy ?? 'played',
      quarters_skipped: t.quartersSkipped,
      defense_calls: t.defenseCalled,
    });
  }, [isFinished, trackLiveCoach]);

  // Halftime Report (feature #9): a user-opened breakdown of the first half —
  // leaders + a Cole/Blaze take. Available once playback passes the halftime
  // whistle. The halftime PlayEvent carries the cumulative first-half stat
  // snapshot (addEvent attaches it), so we read straight from it.
  const halftimeEventIdx = useMemo(() => allEvents.findIndex(e => e.type === 'halftime'), [allEvents]);
  const halftimeReached = halftimeEventIdx >= 0 && revealedCount > halftimeEventIdx;
  // First-half player stats. Pre-computed halftime events carry bucket
  // snapshots; when Live Coach took over before the half, the engine's halftime
  // event instead carries its own stats, merged onto the pre-pivot stats the
  // same way buildFinalGameResult builds the final box score.
  const halftimeStatsFor = useCallback((ev: PlayEvent): Record<string, Partial<PlayerStats>> => {
    if (!ev.engineStatsSnap) return livePlayerStatsAtEvent(ev, homePlayers, awayPlayers);
    const pre = liveResult?.events ?? [];
    const lastBucketEvent = liveEnginePivotIdx !== null && liveEnginePivotIdx > 0 ? pre[liveEnginePivotIdx - 1] : undefined;
    const preStats = lastBucketEvent ? livePlayerStatsAtEvent(lastBucketEvent, homePlayers, awayPlayers) : {};
    return mergePlayerStats(preStats, ev.engineStatsSnap);
  }, [homePlayers, awayPlayers, liveResult, liveEnginePivotIdx]);
  const halftimeBreakdown = useMemo(() => {
    if (!halftimeReached || !homeTeam || !awayTeam) return null;
    const ev = allEvents[halftimeEventIdx];
    if (!ev) return null;
    const stats = halftimeStatsFor(ev);
    return generateHalftimeBreakdown({
      homeTeam, awayTeam,
      homeScore: ev.homeScore, awayScore: ev.awayScore,
      stats, players: [...homePlayers, ...awayPlayers],
    });
  }, [halftimeReached, halftimeEventIdx, allEvents, homeTeam, awayTeam, homePlayers, awayPlayers, halftimeStatsFor]);

  // Auto-open the Halftime Report the moment playback crosses the half (once),
  // and pause so the user can read/listen instead of having to hunt for the
  // button. Only fires on the live transition — not when loading a game that's
  // already past halftime.
  // Skipped when the crossing lands on a finished game (End Game / max speed
  // jump straight past the half) — the report would just sit on top of the
  // final score. The Halftime Report button still opens it on demand.
  // During a broadcast it opens from onCallDone instead, once Marcus has called
  // the half, so the report doesn't cut him off.
  const prevHalftimeReachedRef = useRef(halftimeReached);
  const broadcastDrivingRef = useRef(false);
  const halftimeAutoOpenedRef = useRef(false);
  useEffect(() => {
    if (halftimeReached && !prevHalftimeReachedRef.current && !isFinished && !broadcastDrivingRef.current) {
      halftimeAutoOpenedRef.current = true;
      resumeAfterHalftimeRef.current = true;
      setShowHalftimeReport(true);
      setIsPlaying(false);
    }
    prevHalftimeReachedRef.current = halftimeReached;
  }, [halftimeReached, isFinished]);

  // Premium: generate + play the in-depth spoken halftime breakdown.
  // Phones only let audio start inside the tap itself; the old version started
  // it after the (slow) generation request, so the first tap or two were
  // silently blocked. Now the tap starts (unlocks) the audio element right
  // away with a tiny silent clip, and the same element plays the breakdown
  // when it arrives.
  const playHalftimeAudio = useCallback(async () => {
    const audio = htAudioRef.current ?? (htAudioRef.current = new Audio());
    if (htAudio === 'playing') { audio.pause(); setHtAudio('idle'); return; }
    if (htAudio === 'loading') return;
    htWantedRef.current = true;
    if (htUrlRef.current) {
      audio.src = htUrlRef.current;
      audio.currentTime = 0;
      audio.play().then(() => setHtAudio('playing')).catch(() => setHtAudio('error'));
      return;
    }
    audio.src = UNLOCK_AUDIO;
    audio.play().catch(() => { /* unlock only */ });
    const ev = allEvents[halftimeEventIdx];
    if (!ev || !homeTeam || !awayTeam) return;
    setHtAudio('loading');
    try {
      const stats = halftimeStatsFor(ev);
      const lines = generateHalftimeAudioBreakdown({
        homeTeam, awayTeam,
        homeScore: ev.homeScore, awayScore: ev.awayScore,
        stats, players: [...homePlayers, ...awayPlayers],
      });
      const res = await fetch('/api/halftime-audio', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines }),
      });
      if (!res.ok) { setHtAudio('error'); return; }
      const url = URL.createObjectURL(await res.blob());
      htUrlRef.current = url;
      audio.onended = () => setHtAudio('idle');
      if (!htWantedRef.current) { setHtAudio('idle'); return; }
      audio.src = url;
      await audio.play();
      setHtAudio('playing');
    } catch { setHtAudio('error'); }
  }, [htAudio, allEvents, halftimeEventIdx, homeTeam, awayTeam, homePlayers, awayPlayers, halftimeStatsFor]);
  useEffect(() => () => {
    htAudioRef.current?.pause();
    if (htUrlRef.current) URL.revokeObjectURL(htUrlRef.current);
  }, []); // stop on unmount
  const closeHalftimeReport = () => {
    setShowHalftimeReport(false);
    htWantedRef.current = false;
    if (htAudio === 'playing') { htAudioRef.current?.pause(); setHtAudio('idle'); }
    if (resumeAfterHalftimeRef.current && !isFinished) setIsPlaying(true);
    resumeAfterHalftimeRef.current = false;
  };

  // Audio broadcast (Premium). Per-play, audio-driven: the spoken
  // call reveals each play and gates the advance, so the voice stays in sync
  // with the on-screen action. Narrates from the current play forward.
  // Live audio broadcast is a Premium feature (founders + admins grandfathered).
  // The dev override lets it be tested on localhost without a premium account.
  const { tier: subTier, isAdmin: subIsAdmin, isFoundingMember, user: subUser, loading: subLoading } = useSubscription();
  const canBroadcast = GAME_AUDIO_DEV_OVERRIDE || subTier === 'premium' || subIsAdmin || isFoundingMember;
  const isPremium = subTier === 'premium' || subIsAdmin || isFoundingMember;
  // 3D live sim access: free for everyone (see SIM3D_FREE_FOR_ALL). /admin/analytics keeps comparing 3D-on vs
  // 3D-off devices (admin_sim3d_cohorts) and the default-on test arms (admin_sim3d_default_test).
  // Weekly free-3D cap test (src/lib/sim3dQuota.ts). Read once per game, after the subscription has loaded, so a
  // Premium player is never locked while it loads and a game that opens with allowance left plays out in 3D.
  const [quota, setQuota] = useState<Sim3DQuotaState | null>(null);
  const quotaGameRef = useRef<string | null>(null);
  useEffect(() => {
    if (subLoading || !id || quotaGameRef.current === id) return;
    quotaGameRef.current = id;
    const q = readSim3DQuota({ gameId: id, isPremium, isExhibition, arm: isPremium ? null : sim3dCapArm() });
    setQuota(q);
    if (q.blocked) trackEvent('sim3d_quota_blocked', { game_id: id, used: q.used, limit: SIM3D_WEEKLY_FREE_GAMES, cap_arm: 'cap' });
  }, [subLoading, id, isPremium, isExhibition]);
  const quotaBlocked = !!quota?.blocked;
  const sim3dAllowed = (SIM3D_FREE_FOR_ALL || isPremium) && !quotaBlocked;
  // An exhibition starts in 3D whatever this browser's saved choice; the toggle
  // still works for the game and leaves the saved choice alone.
  const [exhibition3d, setExhibition3d] = useState(true);
  const sim3dOn = (isExhibition ? exhibition3d : sim3dPref) && sim3dAllowed;
  const toggleSim3d = (on: boolean) => { if (isExhibition) setExhibition3d(on); else setSim3dOn(on); };

  // Pregame Show: Marcus + Tony break down the matchup before kickoff. Opens
  // automatically for the user's own games and holds the auto-start until the
  // user kicks off. Everyone gets the templated show (no LLM call, so the text
  // never swaps mid-read). Shown once per game per session; users can opt out
  // of the auto-open.
  const pregameFacts = useMemo(() => {
    if (!pregameOpen || !game || !homeTeam || !awayTeam) return null;
    return buildPregameFacts({
      gameId: game.id, season: game.season, week: game.week, isPlayoff: isPlayoffGame,
      homeTeam, awayTeam, homePlayers, awayPlayers, teams, players, playoffBracket,
    });
    // Built once when the show opens; roster churn mid-show shouldn't reshuffle it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pregameOpen, game?.id]);
  const templatedPregame = useMemo(() => (pregameFacts ? generateTemplatedPregame(pregameFacts) : null), [pregameFacts]);
  const pregameShow = templatedPregame;
  const closePregame = useCallback(() => {
    setPregameOpen(false);
    try { window.sessionStorage.setItem(pregameSeenKey, '1'); } catch { /* ignore */ }
  }, [pregameSeenKey]);
  const togglePregameAutoOff = useCallback(() => {
    setPregameAutoOff(prev => {
      const next = !prev;
      try {
        if (next) window.localStorage.setItem(PREGAME_AUTO_OFF_KEY, '1');
        else window.localStorage.removeItem(PREGAME_AUTO_OFF_KEY);
      } catch { /* ignore */ }
      return next;
    });
  }, []);
  const broadcast = useGameBroadcast();
  const { stop: stopBroadcast, seek: seekBroadcast, notify: notifyBroadcast } = broadcast;
  const broadcastOn = broadcast.status !== 'idle';
  // Driving = the audio is the clock. A run that errored or finished hands the
  // reveal back to the page's own timers, so it can never leave the game frozen.
  const broadcastDriving = broadcastOn && broadcast.status !== 'error' && broadcast.status !== 'done';
  broadcastDrivingRef.current = broadcastDriving;
  // Read live by the broadcast: a Live Coach game grows its event list as it goes.
  const allEventsRef = useRef(allEvents);
  allEventsRef.current = allEvents;
  const revealedCountRef = useRef(revealedCount);
  revealedCountRef.current = revealedCount;
  const sim3dActiveRef = useRef(sim3dActive);
  sim3dActiveRef.current = sim3dActive;
  const sim3dDeadIdRef = useRef<number | null>(null);
  const sim3dOnRef = useRef(sim3dOn);
  sim3dOnRef.current = sim3dOn;
  // One feature_used per game actually watched in 3D (not per toggle).
  const sim3dTrackedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!sim3dActive || sim3dTrackedRef.current === id) return;
    sim3dTrackedRef.current = id;
    trackFeature('live_sim_3d', { game_id: id });
  }, [sim3dActive, id]);
  // Live speed ref so the broadcast can read the current speed for inter-call
  // dwell without restarting. Slower speed = longer gaps; the call is never cut.
  const speedRef = useRef(speed);
  speedRef.current = speed;
  // Free broadcast teaser: a signed-in free user hears one drive of the Marcus & Tony call (over the 3D sim when it's
  // on), once a day — the server caps it (TEASER_LINES_PER_DAY in /api/game-audio) — and then gets the Premium card.
  const [teaserUsedToday, setTeaserUsedToday] = useState(false);
  useEffect(() => {
    // one-time sync from browser state on mount
    try { setTeaserUsedToday(window.localStorage.getItem(TEASER_DAY_KEY) === utcDay()); } catch { /* storage blocked */ }
  }, []);
  const canTeaser = !canBroadcast && !subLoading && !!subUser && !teaserUsedToday;
  const teaserRunningRef = useRef(false);
  const toggleBroadcast = useCallback(() => {
    if (broadcastOn && broadcast.status !== 'error') { teaserRunningRef.current = false; broadcast.stop(); return; }
    if (!homeTeam || !awayTeam || isFinished) return;
    const teaser = !canBroadcast;
    if (teaser && !canTeaser && !teaserRunningRef.current) return; // a teaser that errored can still be retried
    setIsPlaying(true);
    const fromIndex = Math.max(0, revealedCount - 1);
    const homeAbbr = homeTeam.abbreviation, awayAbbr = awayTeam.abbreviation;
    const homeName = homeTeam.city, awayName = awayTeam.city;
    // The breath between one call ending and the next snap. Short: the call already runs the length of the play.
    const BROADCAST_DWELL: Record<Speed, number> = { '0.5x': 2000, '1x': 600, '2x': 250, '5x': 0, 'max': 0 };
    if (teaser) {
      teaserRunningRef.current = true;
      setTeaserUsedToday(true);
      try { window.localStorage.setItem(TEASER_DAY_KEY, utcDay()); } catch { /* storage blocked */ }
      trackEvent('broadcast_teaser_started', { game_id: id, sim3d: sim3dOn });
    } else {
      trackFeature('broadcast', { game_id: id, sim3d: sim3dOn });
    }
    broadcast.start({
      fromIndex,
      count: () => allEventsRef.current.length,
      linesFor: (i) => broadcastClipLines(allEventsRef.current, i, homeAbbr, awayAbbr, fromIndex, homeName, awayName),
      isFinished: () => !liveEngineRef.current || liveEngineRef.current.isFinished(),
      ...(teaser ? { teaser: true, toIndex: teaserEndIndex(allEventsRef.current, fromIndex) } : {}),
      // The broadcast is the clock — it reveals each play as its call begins.
      onShowPlay: (i) => {
        if (i + 1 > revealedCountRef.current) setAnimationComplete(false);
        setRevealedCount(prev => Math.max(prev, i + 1));
      },
      onCallDone: (i) => {
        if (allEventsRef.current[i]?.type !== 'halftime' || halftimeAutoOpenedRef.current) return;
        halftimeAutoOpenedRef.current = true;
        resumeAfterHalftimeRef.current = true;
        setShowHalftimeReport(true);
        setIsPlaying(false);
      },
      postClipDelayMs: () => BROADCAST_DWELL[speedRef.current] ?? 0,
      // With the 3D sim on, Marcus calls the play as it runs, from the snap, and
      // the next play waits for both the call and the sim to finish. A score,
      // turnover or field goal is held to the whistle so the voice doesn't give
      // the ending away before it's on screen.
      gate: (stage, i) => simAllows(stage, allEventsRef.current[i], { active: sim3dActiveRef.current, deadId: sim3dDeadIdRef.current }),
      willAnimate: () => sim3dOnRef.current,
    });
  }, [broadcastOn, broadcast, homeTeam, awayTeam, revealedCount, isFinished, canBroadcast, canTeaser, id, sim3dOn]);

  // While the broadcast drives the reveal, mirror the game's play/pause onto
  // the audio so the Pause button stops the call too.
  useEffect(() => {
    if (!broadcastDriving) return;
    if (isPlaying) broadcast.resume(); else broadcast.pause();
  }, [isPlaying, broadcastDriving]); // eslint-disable-line react-hooks/exhaustive-deps
  // The play-call menu holds the game paused. However it's dismissed (Skip Qtr,
  // Auto-sim, Live Coach off), the broadcast has to pick back up, not sit waiting
  // for someone to press Play.
  const wasLiveCoachPausedRef = useRef(liveCoachPaused);
  useEffect(() => {
    if (wasLiveCoachPausedRef.current && !liveCoachPaused && broadcastDriving) setIsPlaying(true);
    wasLiveCoachPausedRef.current = liveCoachPaused;
  }, [liveCoachPaused, broadcastDriving]);
  // A Live Coach play just landed: the broadcast may be waiting to call it.
  useEffect(() => { notifyBroadcast(); }, [totalEvents, notifyBroadcast]);
  // While the 3D sim is still running a play, its line isn't news yet: keep it out of the feed and the bug until the snap is over
  // While the 3D sim plays a snap its text is held back (no spoilers); it shows at the whistle, before the sim's result callout.
  const [sim3dDeadId, setSim3dDeadId] = useState<number | null>(null);
  const [sim3dResultId, setSim3dResultId] = useState<number | null>(null);
  sim3dDeadIdRef.current = sim3dDeadId;
  // 3D telemetry: one row per game-page visit saying whether 3D was on (device cohort for admin_sim3d_cohorts) and the default-on test arm
  const sim3dViewSentRef = useRef(false);
  const sim3dGamesRef = useRef(0);
  /** Count this visit as one of this browser's 3D games (SIM3D_GAMES_KEY), at most once per visit. */
  const noteSim3dGame = () => {
    if (sim3dGamesRef.current > 0) return;
    try {
      const n = (parseInt(window.localStorage.getItem(SIM3D_GAMES_KEY) || '0', 10) || 0) + 1;
      window.localStorage.setItem(SIM3D_GAMES_KEY, String(n));
      sim3dGamesRef.current = n;
    } catch { /* storage blocked */ }
  };
  useEffect(() => {
    if (sim3dViewSentRef.current || !game) return;
    sim3dViewSentRef.current = true;
    // read the saved choice directly: the hook's own read lands a render later than this first effect
    // sim3dTestArm() reports the device's arm from the ended default-on test (enrollment stopped Dec 12), so old events stay comparable
    const on = sim3dAllowed && readSim3DPref();
    trackEvent('sim3d_game_view', { game_id: id, on, allowed: sim3dAllowed, premium: isPremium, arm: sim3dTestArm(), cap_arm: isPremium ? null : sim3dCapArm(), exhibition: isExhibition });
    if (on) noteSim3dGame();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit
  }, [game]);
  // 3D switched on after the game opened in 2D: from then on it's a 3D game like one that opened in 3D, so it counts
  // toward the weekly allowance (src/lib/sim3dQuota.ts) and past the first-3D-game skip. Without this, a capped player
  // who turned 3D off in one game opened the next in 2D, turned 3D back on, and never used a free game. Exhibitions
  // never count. Before the view row is sent, that effect reads the saved choice (now on) and counts the visit itself.
  const noteSim3dTurnedOn = () => {
    if (isExhibition || !sim3dViewSentRef.current) return;
    noteSim3dGame();
  };

  // Premium card inside the 3D sim, for free players. Never a hard stop: the game keeps running and the card is a
  // dismissible strip under the controls. It shows at the breaks between quarters (end of Q1, halftime, end of Q3),
  // each pitching a different Premium benefit (UPSELL_COPY), and when the free broadcast teaser drive ends. Each break
  // shows once per game; none show during a device's first 3D game, so the hook forms before the pitch.
  // Commercial breaks (src/lib/ads/adBreaks.ts). Provider is fixed for the page view; 'off' unless switched on.
  const adProvider = useMemo(() => adBreakProvider(), []);
  const [upsell, setUpsell] = useState<null | UpsellReason>(null);
  const upsellShownRef = useRef<Set<UpsellReason>>(new Set());
  const showUpsell = useCallback((reason: UpsellReason) => {
    if (upsellShownRef.current.has(reason)) return;
    upsellShownRef.current.add(reason);
    setUpsell(reason);
    trackEvent('sim3d_upsell_shown', { game_id: id, reason, sim3d: sim3dOn, arm: sim3dTestArm(), cap_arm: sim3dCapArm() });
  }, [id, sim3dOn]);
  useEffect(() => {
    if (!upsell) return;
    const t = setTimeout(() => setUpsell(null), 25000);
    return () => clearTimeout(t);
  }, [upsell]);
  // The teaser drive is over (or today's allowance ran out): hand the reveal back to the normal clock, then pitch.
  useEffect(() => {
    if (!teaserRunningRef.current || broadcast.status !== 'done') return;
    teaserRunningRef.current = false;
    broadcast.stop();
    if (!isPremium) showUpsell('teaser_end');
  }, [broadcast.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastRevealed = allEvents[revealedCount - 1];
  const quarterBreak: UpsellReason | null =
    lastRevealed?.type === 'halftime' ? 'half'
    : lastRevealed?.type === 'quarter_end' && lastRevealed.quarter === 1 ? 'q1'
    : lastRevealed?.type === 'quarter_end' && lastRevealed.quarter === 3 ? 'q3'
    : null;
  useEffect(() => {
    if (!quarterBreak || subLoading || isPremium || !sim3dOn) return;
    if (sim3dGamesRef.current < 2) return;
    if (quota?.capped) return; // the weekly meter is the pitch for capped devices, not a card every quarter
    if (adProvider !== 'off') return; // the commercial break carries the Premium pitch at these breaks
    showUpsell(quarterBreak);
  }, [quarterBreak, subLoading, isPremium, sim3dOn, showUpsell, quota?.capped, adProvider]);

  // Weekly 3D allowance: a game counts once a full quarter has been watched in 3D (any break: a game joined late
  // still counts). Recorded for both test arms so their usage compares; only the 'cap' arm is ever locked. Never
  // counts Premium, exhibitions, or the device's first-ever 3D game.
  const quotaCountedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!quarterBreak || !quota || subLoading || isPremium || isExhibition || !sim3dOn) return;
    if (sim3dGamesRef.current < 2 || quotaCountedRef.current === id) return;
    quotaCountedRef.current = id;
    if (quota.thisGameCounted) return;
    const used = countGame(id);
    trackEvent('sim3d_quota_used', { game_id: id, used, limit: SIM3D_WEEKLY_FREE_GAMES, cap_arm: sim3dCapArm(), capped: quota.capped });
    if (quota.capped) setQuota(q => (q ? { ...q, used, left: Math.max(0, SIM3D_WEEKLY_FREE_GAMES - used), thisGameCounted: true } : q));
  }, [quarterBreak, quota, subLoading, isPremium, isExhibition, sim3dOn, id]);

  // Out of free 3D games and this browser wants 3D: say why it's in 2D, once, when the game opens.
  const capOutShownRef = useRef(false);
  useEffect(() => {
    if (!quotaBlocked || capOutShownRef.current) return;
    capOutShownRef.current = true;
    if (readSim3DPref()) showUpsell('cap_out');
  }, [quotaBlocked, showUpsell]);
  const [tabHidden, setTabHidden] = useState(false);
  useEffect(() => {
    const on = () => setTabHidden(document.visibilityState === 'hidden');
    on(); document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  // Commercial breaks: free players watching in 3D get one video ad at the end of Q1, halftime, the end of Q3 and the
  // two-minute warnings, like a TV broadcast. The game pauses for the break and resumes after; if no ad comes back
  // it resumes at once. Never for Premium, exhibitions, max speed, a hidden tab, or a device's first-ever 3D game
  // (same grace as the upsell cards). Each break runs at most once per game.
  const [adBreak, setAdBreak] = useState<AdBreakSlot | null>(null);
  const adBreakOpenRef = useRef(false);
  adBreakOpenRef.current = adBreak !== null;
  const adSlotsRunRef = useRef<Set<AdBreakSlot>>(new Set());
  const adResumeRef = useRef(false);
  const adSlot = adBreakSlotFor(lastRevealed);
  useEffect(() => {
    if (adProvider === 'applixir' && !subLoading && !isPremium && sim3dOn) preloadApplixir();
  }, [adProvider, subLoading, isPremium, sim3dOn]);
  useEffect(() => {
    if (!adSlot || adProvider === 'off' || subLoading || isPremium || isExhibition || !sim3dOn) return;
    if (speed === 'max' || tabHidden || isFinished) return;
    if (sim3dGamesRef.current < 2 || adSlotsRunRef.current.has(adSlot)) return;
    adSlotsRunRef.current.add(adSlot);
    adResumeRef.current = isPlaying;
    setIsPlaying(false);
    setAdBreak(adSlot);
    trackEvent('ad_break_shown', { game_id: id, slot: adSlot, provider: adProvider, cap_arm: sim3dCapArm() });
  }, [adSlot, adProvider, subLoading, isPremium, isExhibition, sim3dOn, speed, tabHidden, isFinished, isPlaying, id]);
  const endAdBreak = useCallback((outcome: AdBreakOutcome, msWatching: number) => {
    trackEvent('ad_break_ended', { game_id: id, slot: adBreak, provider: adProvider, outcome, ms: msWatching });
    setAdBreak(null);
    if (adResumeRef.current && !showHalftimeReport && !isFinished) setIsPlaying(true);
    adResumeRef.current = false;
  }, [id, adBreak, adProvider, showHalftimeReport, isFinished]);

  const simLastId = revealedEvents[revealedEvents.length - 1]?.id ?? null;
  // the play's text and feed line wait for its result banner in 3D (they used to come at the whistle, ~1 s before the banner, while players were still moving)
  const simHoldId = sim3dOn && sim3dActive && simLastId !== sim3dResultId ? simLastId : null;
  const displayEvents = useMemo(() => [...revealedEvents].reverse().filter(e => e.id !== simHoldId), [revealedEvents, simHoldId]);
  const drives = useMemo(() => parseDrives(revealedEvents), [revealedEvents]);
  // Current on-field skill lineup w/ energy + auto-subs, from the revealed event.
  const fatigueLineup = useMemo(
    () => computeFatigueLineup(allEvents[revealedCount - 1] ?? null, homePlayers, awayPlayers, autoSubsOn),
    [allEvents, revealedCount, homePlayers, awayPlayers, autoSubsOn],
  );

  // Compute current drive stats
  const currentDrive = useMemo(() => {
    if (drives.length === 0) return { plays: 0, yards: 0 };
    const last = drives[drives.length - 1];
    // If last drive ended, no active drive
    if (last.result !== 'end') return { plays: 0, yards: 0 };
    return { plays: last.plays, yards: last.yards };
  }, [drives]);

  // Two-phase play reveal: animation-gated sequential advance
  // Pattern: reveal event → animation plays → onAnimationComplete fires →
  // short pause → reveal next event. No setInterval overlap.
  const nextPlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearNextPlayTimer = useCallback(() => {
    if (nextPlayTimerRef.current !== null) {
      clearTimeout(nextPlayTimerRef.current);
      nextPlayTimerRef.current = null;
    }
  }, []);

  // Called by AnimatedField when the play animation finishes
  const handleAnimationComplete = useCallback(() => {
    setAnimationComplete(true);
  }, []);

  // Tick counter — incremented after each auto-run delay completes to
  // re-trigger the auto-run effect (since revealedCount/totalEvents both
  // change by +1, netting zero change in the "are we caught up?" check).
  const [autoRunTick, setAutoRunTick] = useState(0);

  // ── Live Coach: when engine is active, auto-run AI plays as needed ──
  // Fires when we run out of events to reveal AND the engine is still going.
  useEffect(() => {
    // The broadcast drives the reveal: the next play is only needed once it has
    // caught up, after the current call and its dwell.
    if (broadcastDriving && broadcast.status !== 'waiting') return;
    if (pregameOpen) return; // nothing plays behind the Pregame Show
    if (adBreakOpenRef.current) return; // nothing plays during a commercial break
    if (sim3dActive) return; // the 3D sim is still showing the last play
    if (liveEngineRef.current === null) return;
    if (liveEngineRef.current.isFinished()) return;
    if (liveCoachPaused) return;
    if (revealedCount < totalEvents) return; // still events to reveal

    // Check if next play is user offensive OR awaiting XP/2PT choice
    const engineState = liveEngineRef.current.getState();
    const isUserOffenseNow = !!userTeamSide && engineState.possession === userTeamSide && !engineState.isGameOver;
    // ...or a CPU scrimmage snap the user is calling the defense on (the engine only shows a set for those)
    const isUserDefenseNow = callDefenseOn && !!userTeamSide && engineState.possession !== userTeamSide && !!engineState.offSet && !engineState.isGameOver;
    const needsUserInput = isUserOffenseNow || isUserDefenseNow || engineState.awaitingXpChoice || engineState.awaitingKickoffChoice || !!engineState.awaitingTwoPointCall;
    if (liveCoachOn && needsUserInput) {
      // Let the play that was just revealed finish animating first. Pausing
      // swaps the field to the static engine snapshot (id -1), which cancelled
      // every user-called play's animation mid-flight — the whole opening drive
      // looked frozen until the opponent got the ball.
      // (Only when a revealed play is actually on the field — at kickoff the
      // engine pivots before anything is shown, and nothing would ever report
      // completion.)
      if (!animationComplete && !tabHidden && speed !== 'max' && allEvents[revealedCount - 1]) return;
      setLiveCoachPaused(true);
      setIsPlaying(false);
      return;
    }

    // Guard: don't generate a new event if one is still animating/pausing
    if (pendingAutoPlayRef.current) return;

    // Auto-run AI play — generate ONE event and schedule reveal with delay.
    // The delay gives time for the animation to play and the user to read.
    const newEvents = liveEngineRef.current.runOnePlay();
    if (newEvents.length > 0) {
      pendingAutoPlayRef.current = true;
      setLiveExtraEvents(prev => [...prev, ...newEvents]);

      // Dwell: animation + reading time for the speed, longer for big moments (turnovers, scores, kicks).
      // 5/25 (icantletugoo msg 1502864375202189493): 5x reads at ~2s a play; 'max' is near-instant.
      // A broadcast already paced this with the call and its dwell.
      const delay = playDwellMs(speed, newEvents[newEvents.length - 1], broadcastDriving);

      // Reveal the event immediately (so animation starts) — unless a broadcast
      // is driving, which reveals it once its call is ready to go.
      if (!broadcastDriving) {
        setRevealedCount(prev => prev + 1);
        setIsPlaying(true);
        setAnimationComplete(false);
      }

      // After delay, clear the guard and bump tick to re-trigger this effect
      setTimeout(() => {
        pendingAutoPlayRef.current = false;
        setAutoRunTick(t => t + 1);
      }, delay);
    }
  }, [revealedCount, totalEvents, liveCoachPaused, liveCoachOn, callDefenseOn, userTeamSide, isPlaying, speed, autoRunTick, broadcastDriving, broadcast.status, pregameOpen, animationComplete, allEvents, sim3dActive, tabHidden]);

  // ── Live Coach: detect if the NEXT event is a user offensive play snap ──
  // We check after an event reveals and before scheduling the next one.
  // A "user offensive snap" is the start of a new play (run/pass/sack) on the
  // user team's possession. We don't pause for kickoffs, FG/punt result events,
  // quarter ends, or defensive plays.
  const PLAY_TYPES_THAT_TRIGGER_PAUSE = new Set([
    'run', 'pass_complete', 'pass_incomplete', 'sack', 'fumble', 'interception', 'penalty',
  ]);
  const nextEvent = allEvents[revealedCount] ?? null;
  const nextEventIsUserSnap =
    !!nextEvent && userTeamSide !== null &&
    nextEvent.possession === userTeamSide &&
    PLAY_TYPES_THAT_TRIGGER_PAUSE.has(nextEvent.type);
  // Only pause via this path when the engine is NOT active. Once the engine
  // has taken over, the auto-run effect manages pausing via engine state.
  const shouldPauseForLiveCoach = liveCoachOn && nextEventIsUserSnap && !liveCoachPaused && liveEngineRef.current === null;

  // When animation completes and we're playing, schedule the next play reveal
  useEffect(() => {
    clearNextPlayTimer();
    // When the broadcast is driving, the audio gates the advance — skip the
    // speed-timer path entirely so the two don't race.
    if (broadcastDriving) return;
    if (pregameOpen) return; // hold until Kick Off
    // a background tab never fires the 2D field's animation frames: don't wait on them there, or the CPU's drive freezes
    if ((!animationComplete && !tabHidden) || !isPlaying || isFinished || speed === 'max') return;
    if (sim3dActive) return; // wait for the 3D sim to finish the play
    // Live Coach pause: stop here, surface the play call menu instead of advancing
    if (shouldPauseForLiveCoach) {
      setLiveCoachPaused(true);
      return;
    }
    // Post-animation pause — gives time to read the play description before advancing
    const PAUSE_MS: Record<Speed, number> = { '0.5x': 6000, '1x': 3500, '2x': 1200, '5x': 150, 'max': 0 };
    // Big-moment extended pause — turnovers and scoring plays deserve extra
    // dwell time so the user actually sees what happened before possession flips.
    const TURNOVER_EXTRA: Record<Speed, number> = { '0.5x': 7000, '1x': 4500, '2x': 3000, '5x': 2000, 'max': 0 };
    const isBigMoment =
      currentEvent?.type === 'interception' ||
      currentEvent?.type === 'fumble' ||
      currentEvent?.type === 'touchdown' ||
      currentEvent?.type === 'field_goal_miss' ||
      currentEvent?.type === 'field_goal_good' ||
      currentEvent?.type === 'punt' ||
      currentEvent?.isScoring === true;
    // the 3D sim already holds on a score / kick (celebration, ref signal, result banner): no second dwell on top (Tyler: FG/PAT ran twice as long as it should)
    const pause = PAUSE_MS[speed] + (isBigMoment && !sim3dOn ? TURNOVER_EXTRA[speed] : 0);
    nextPlayTimerRef.current = setTimeout(() => {
      setRevealedCount(prev => {
        if (prev >= totalEvents) {
          // Only stop playback if the live engine isn't active —
          // when the engine is running, the auto-run effect will
          // generate the next event and keep things moving.
          if (!liveEngineRef.current || liveEngineRef.current.isFinished()) {
            setIsPlaying(false);
          }
          return prev;
        }
        return prev + 1;
      });
      setAnimationComplete(false);
    }, pause);
    return clearNextPlayTimer;
  }, [animationComplete, isPlaying, isFinished, speed, totalEvents, clearNextPlayTimer, shouldPauseForLiveCoach, currentEvent, broadcastDriving, pregameOpen, sim3dActive, tabHidden, sim3dOn]);

  // ── Live game clock: tick the scorebug clock down between play reveals ──
  // 2026-09-20/21 spec (gojostyttt, 4 votes on #football-feature-vote). Each
  // PlayEvent carries the real in-game clock (timeStr, e.g. "12:34"). Between
  // reveals we tick that value down 1s at a time toward the NEXT event's time
  // so the scorebug reads Q1 15:00 -> Q4 0:00 like a live broadcast.
  //
  // This was pulled from PR #416 because the first attempt interpolated the
  // clock continuously off a changing events identity and froze it at 15:00 in
  // watch mode. The fix: key the effect to revealedCount so it RESETS and snaps
  // to the current event's true time on every reveal, and floor the countdown
  // at the next event's clock so it can never race ahead of what happened.
  const [clockSecs, setClockSecs] = useState<number | null>(null);
  useEffect(() => {
    const parseClock = (t: string) => {
      const [m, sec] = t.split(':');
      return (parseInt(m, 10) || 0) * 60 + (parseInt(sec ?? '0', 10) || 0);
    };
    // When Live Coach is paused for user input the scorebug shows the engine's
    // own exact clock, so don't run the ticking countdown then.
    if (currentEvent == null || liveCoachPaused) {
      setClockSecs(null);
      return;
    }
    const startSecs = parseClock(currentEvent.timeStr);
    setClockSecs(startSecs);
    // Only tick while actively watching the pre-computed stream.
    if (!isPlaying || isFinished || speed === 'max') return;
    // Floor at the next event's clock within the same quarter (or 0:00 at a
    // quarter boundary) so the ticking clock never passes the next real snap.
    const nextEv = allEvents[revealedCount];
    let floorSecs = nextEv && nextEv.quarter === currentEvent.quarter
      ? parseClock(nextEv.timeStr)
      : 0;
    // Live Coach engine generates plays lazily, so there's no next event to
    // floor at. Use the engine's authoritative clock instead: the next snap
    // happens at timeSecs minus the pending runoff — zero runoff (timeout,
    // incompletion, out of bounds) means the clock is stopped, so no ticking.
    if (!nextEv && liveEngineRef.current && !liveEngineRef.current.isFinished()) {
      const es = liveEngineRef.current.getState();
      // When the game stops for the user's call before the next snap, the menu
      // shows the whistle time (es.timeSecs) and the runoff comes off at the
      // snap (a timeout cancels it). Ticking into the runoff first made the
      // clock jump BACK up when the menu opened, so stop at the whistle.
      const waitsForUser = liveCoachOn && !es.isGameOver && (
        (!!userTeamSide && es.possession === userTeamSide)
        || (callDefenseOn && !!userTeamSide && es.possession !== userTeamSide && !!es.offSet)
        || !!es.awaitingXpChoice || !!es.awaitingKickoffChoice || !!es.awaitingTwoPointCall);
      if (es.quarter === currentEvent.quarter) floorSecs = Math.max(0, es.timeSecs - (waitsForUser ? 0 : (es.pendingRunoff ?? 0)));
    }
    if (startSecs <= floorSecs) return;
    const TICK_MS: Record<Speed, number> = { '0.5x': 1500, '1x': 1000, '2x': 550, '5x': 250, 'max': 0 };
    const tickMs = TICK_MS[speed] || 1000;
    const iv = setInterval(() => {
      setClockSecs(prev => (prev == null || prev <= floorSecs ? prev : prev - 1));
    }, tickMs);
    return () => clearInterval(iv);
  }, [revealedCount, isPlaying, isFinished, speed, liveCoachPaused, currentEvent, allEvents, liveCoachOn, callDefenseOn, userTeamSide]);

  const skipToEnd = useCallback(() => {
    clearNextPlayTimer();
    stopBroadcast();
    // If the live engine is active, run it to completion first
    if (liveEngineRef.current && !liveEngineRef.current.isFinished()) {
      lcTelemetryRef.current.endedBy = 'end_game';
      const allRest: PlayEvent[] = [];
      let safety = 0;
      while (!liveEngineRef.current.isFinished() && safety < 500) {
        const evs = liveEngineRef.current.runOnePlay();
        allRest.push(...evs);
        safety++;
      }
      if (allRest.length > 0) {
        setLiveExtraEvents(prev => {
          const updated = [...prev, ...allRest];
          // Set revealedCount to the new total after all events are added
          const newTotal = (liveEnginePivotIdx ?? 0) + updated.length;
          setRevealedCount(newTotal);
          return updated;
        });
      }
      setLiveCoachOn(false);
      setLiveCoachPaused(false);
    } else {
      setRevealedCount(totalEvents);
    }
    setAnimationComplete(true);
    setIsPlaying(false);
  }, [totalEvents, clearNextPlayTimer, liveEnginePivotIdx, stopBroadcast]);

  // Skip to the start of the next quarter. Community ask (idontknow01754) for a
  // fast-forward-by-quarter control. Reuses the existing reveal path — it just
  // jumps revealedCount to the first pre-computed event of a later quarter (or
  // finalizes the game at Q4/OT end). Only available on the pre-computed event
  // stream; while the Live Coach engine is generating plays lazily we leave it
  // to End Game, so there is no new sim path here.
  const skipToNextQuarter = useCallback(() => {
    if (isFinished) return;
    clearNextPlayTimer();

    // Live Coach engine active: advance it play-by-play (auto-resolving snaps,
    // exactly like End Game) until the quarter ticks over or the game ends,
    // then reveal through the opening of the new quarter. Reuses the engine's
    // existing runOnePlay path — no new sim logic.
    if (liveEngineRef.current && !liveEngineRef.current.isFinished()) {
      lcTelemetryRef.current.quartersSkipped += 1;
      const startQ = liveEngineRef.current.getState().quarter;
      const collected: PlayEvent[] = [];
      let safety = 0;
      while (!liveEngineRef.current.isFinished() && safety < 500) {
        collected.push(...liveEngineRef.current.runOnePlay());
        safety++;
        if (liveEngineRef.current.getState().quarter > startQ) break;
      }
      if (collected.length > 0) {
        setLiveExtraEvents(prev => {
          const updated = [...prev, ...collected];
          setRevealedCount((liveEnginePivotIdx ?? 0) + updated.length);
          return updated;
        });
        // A running broadcast picks up from the new spot.
        if (broadcastDrivingRef.current) seekBroadcast(allEvents.length + collected.length - 1);
      }
      setLiveCoachPaused(false);
      setAnimationComplete(true);
      return;
    }

    // Pre-computed event stream: jump to the first event of a later quarter
    // (or finalize the game if we are already in the last quarter / OT).
    const curIdx = Math.max(0, revealedCount - 1);
    const curQuarter = allEvents[curIdx]?.quarter ?? 1;
    const nextIdx = allEvents.findIndex(ev => ev.quarter > curQuarter);
    setRevealedCount(nextIdx === -1 ? totalEvents : nextIdx + 1);
    setAnimationComplete(true);
    // A running broadcast picks up from the new spot; skipping to the end stops it.
    if (broadcastDrivingRef.current) { if (nextIdx === -1) stopBroadcast(); else seekBroadcast(nextIdx); }
  }, [isFinished, clearNextPlayTimer, revealedCount, allEvents, totalEvents, liveEnginePivotIdx, seekBroadcast, stopBroadcast]);

  // Sim-to-end-of-quarter, from wherever the user found it (Tyler: most players never discovered the old icon-only Skip Qtr and
  // played through every snap). The hint offers it once per device, after a few plays.
  const SIM_HINT_KEY = 'bsgm.simQtrHint';
  const [simHintDone, setSimHintDone] = useState(true);
  useEffect(() => { try { setSimHintDone(window.localStorage.getItem(SIM_HINT_KEY) === 'done'); } catch { /* storage blocked: never nag */ } }, []);
  const retireSimHint = useCallback(() => { setSimHintDone(true); try { window.localStorage.setItem(SIM_HINT_KEY, 'done'); } catch { /* storage blocked */ } }, []);
  const simQuarter = useCallback((source: 'controls' | 'playcall' | 'defense_call' | 'hint') => {
    trackEvent('sim_quarter_clicked', { game_id: id, source, quarter: allEvents[Math.max(0, revealedCount - 1)]?.quarter ?? 1 });
    retireSimHint();
    skipToNextQuarter();
  }, [id, allEvents, revealedCount, retireSimHint, skipToNextQuarter]);

  useEffect(() => {
    if (speed === 'max' && isPlaying && !isFinished && !pregameOpen) {
      clearNextPlayTimer();
      stopBroadcast();
      setRevealedCount(totalEvents);
      setAnimationComplete(true);
      setIsPlaying(false);
    }
  }, [speed, isPlaying, isFinished, totalEvents, clearNextPlayTimer, pregameOpen, stopBroadcast]);

  // Add play-type icon to event descriptions that don't already have one
  // (Live Coach events already have icons; this covers CPU/pre-computed events)
  function addPlayTypeIcon(evt: PlayEvent): string {
    const desc = evt.description;
    // Already has an icon from the Live Coach formatter
    if (/^[🏃🎯🚀⚡🛡🥾🏹🎭]/.test(desc)) return desc;
    // Add icon based on event type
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

  // Post-play outcome chip — fire whenever a new play event is revealed
  useEffect(() => {
    if (!currentEvent || !currentEvent.type) return;
    const PLAY_TYPES = new Set(['run', 'pass_complete', 'pass_incomplete', 'sack', 'interception', 'fumble', 'touchdown', 'field_goal_good', 'field_goal_miss', 'punt']);
    if (!PLAY_TYPES.has(currentEvent.type)) return;

    let text = '';
    let color = 'bg-gray-700';
    const yds = currentEvent.yardsGained;

    if (currentEvent.type === 'field_goal_good') {
      text = '✅ FIELD GOAL GOOD'; color = 'bg-green-600';
    } else if (currentEvent.type === 'field_goal_miss') {
      text = '❌ NO GOOD'; color = 'bg-red-600';
    } else if (currentEvent.type === 'touchdown' || currentEvent.isScoring) {
      text = '🏆 TOUCHDOWN'; color = 'bg-green-600';
    } else if (currentEvent.type === 'interception') {
      text = '🔄 INTERCEPTED'; color = 'bg-orange-600';
    } else if (currentEvent.type === 'fumble') {
      text = '🔄 FUMBLE'; color = 'bg-orange-600';
    } else if (currentEvent.type === 'punt') {
      text = `🥾 PUNT ${yds > 0 ? `(${yds} yds)` : ''}`; color = 'bg-gray-600';
    } else if (currentEvent.type === 'pass_incomplete') {
      text = 'INCOMPLETE'; color = 'bg-gray-600';
    } else if (yds > 0) {
      // Check if first down was achieved
      const isFirstDown = currentEvent.down >= 1 && yds >= currentEvent.yardsToGo;
      if (isFirstDown) {
        text = `📍 1ST DOWN (+${yds})`; color = 'bg-yellow-500';
      } else {
        text = `+${yds} GAIN`; color = 'bg-blue-600';
      }
    } else if (yds < 0) {
      text = `${yds} LOSS`; color = 'bg-red-600';
    } else if (yds === 0 && currentEvent.type === 'run') {
      text = 'NO GAIN'; color = 'bg-gray-600';
    }

    if (!text) return;

    // Big plays persist longer so the user doesn't miss them — especially
    // turnovers and scores, which now get extra pause time on the play-advance
    // loop so the chip is still visible when possession flips.
    const isTurnover = ['🔄'].some(icon => text.includes(icon));
    const isBigPlay = ['🏆', '✅', '❌', '🔄'].some(icon => text.includes(icon));
    const chipDuration = isTurnover ? 7000 : isBigPlay ? 5500 : 1500;

    if (outcomeTimerRef.current) clearTimeout(outcomeTimerRef.current);
    setOutcomeChip({ text, color });
    outcomeTimerRef.current = setTimeout(() => setOutcomeChip(null), chipDuration);
  }, [revealedCount]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-start: reveal first play when game starts (held while the Pregame
  // Show is up — "Kick Off" closes it and this fires).
  useEffect(() => {
    if (liveResult && totalEvents > 0 && revealedCount === 0 && !pregameOpen) {
      setIsPlaying(true);
      setRevealedCount(1);
      setAnimationComplete(false);
    }
  }, [liveResult, totalEvents, revealedCount, pregameOpen]);

  // Build the game result from whichever source has the final score:
  // the live engine if it was active, otherwise the pre-computed sim.
  function buildFinalGameResult(): GameResult | null {
    if (!game) return null;
    if (liveEngineRef.current) {
      // Live engine was active. Score comes from ITS final state (user's
      // play-calls actually moved it). PlayerStats and scoringPlays read
      // from the combined event stream (pre-sim up to pivot + live engine
      // events after) — using the pre-sim's full playerStats was
      // surfacing as the box-score-shows-pre-sim-result symptom that
      // lakerfan21_32127 reported on 5/12: live-coached playoff games
      // saved a stat line for plays the user had overridden.
      const es = liveEngineRef.current.getState();
      const pivotIdx = liveEnginePivotIdx;
      const events: PlayEvent[] = pivotIdx !== null
        ? [...(liveResult?.events ?? []).slice(0, pivotIdx), ...liveExtraEvents]
        : (liveResult?.events ?? []);
      // Per-player stats = pre-pivot bucket stats (from the last pre-sim event
      // before the pivot, where the playByPlay engine accumulates them) MERGED
      // with the live engine's own per-play stats for everything the user
      // coached after the pivot. Live engine events carry no bucket snapshots,
      // so previously every coached play was dropped from the box score
      // (jslusser1945_25790 8/13 + Commish 8/15: live-coached games recorded 0
      // player stats). Merging fixes that without re-introducing the pre-sim
      // ghost plays the user replaced (lakerfan21_32127 5/12).
      // Coached from the first play (pivot 0 — Live Coach defaults on for
      // managed games): nothing from the pre-sim counts. Falling back to the
      // pre-sim's final bucket here added a whole simulated game on top of
      // the coached one, doubling every stat line (62/87, 702 yds).
      const lastBucketEvent = pivotIdx !== null && pivotIdx > 0
        ? (liveResult?.events ?? [])[pivotIdx - 1]
        : undefined;
      const preStats = lastBucketEvent
        ? livePlayerStatsAtEvent(lastBucketEvent, homePlayers, awayPlayers)
        : {};
      const stats = mergePlayerStats(preStats, liveEngineRef.current.getPlayerStats());
      return {
        ...game,
        homeScore: es.homeScore,
        awayScore: es.awayScore,
        played: true,
        playerStats: stats,
        scoringPlays: deriveScoringPlaysFromEvents(events, game.homeTeamId, game.awayTeamId),
      };
    }
    if (liveResult) {
      return liveGameToGameResult(liveResult, game);
    }
    return null;
  }

  const handleCommit = useCallback(async () => {
    if (!game || committed || isExhibition) return;
    const gameResult = buildFinalGameResult();
    if (!gameResult) return;
    commitLiveGame(gameResult, isPlayoffGame ? id : undefined);
    setCommitted(true);
    await flushToStorage();
    router.push(isPlayoffGame ? '/playoffs' : '/');
  }, [game, committed, commitLiveGame, router, isPlayoffGame, id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-commit when game finishes — no manual "Save & Continue" needed
  useEffect(() => {
    // An exhibition is never written into the season (see exhibition.ts).
    if (isFinished && game && !committed && !isExhibition) {
      const gameResult = buildFinalGameResult();
      if (!gameResult) return;
      // Safety: if the live engine is active and scores are tied, OT should
      // have happened. Don't commit a tie if the engine hasn't truly finished.
      if (liveEngineRef.current && !liveEngineRef.current.isFinished()) return;
      commitLiveGame(gameResult, isPlayoffGame ? id : undefined);
      setCommitted(true);
      // Fire-and-forget flush — Zustand's in-memory state is already updated
      // so subsequent navigation will see the new bracket. The flush is only
      // for durability against tab close; we don't block on it.
      flushToStorage().catch(err => console.error('[auto-commit] flushToStorage failed:', err));
      console.log('[auto-commit] committed game', { id, homeScore: gameResult.homeScore, awayScore: gameResult.awayScore, isPlayoffGame });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFinished, committed]);

  // Safety net: write any queued autosave if the tab closes during/after game
  useEffect(() => {
    window.addEventListener('beforeunload', flushPendingSave);
    return () => window.removeEventListener('beforeunload', flushPendingSave);
  }, []);

  // "Continue →" on the Game Over banner. It used to await a full
  // flushToStorage() (stringify the whole league + IndexedDB write — the
  // auto-commit above already started one) before router.push, with no
  // feedback: >1s of nothing on big saves/slow phones (123 dead clicks/week),
  // and if the write rejected the push never ran at all. Now: spinner
  // immediately, a capped wait on the flush, and navigation regardless.
  const continueHref = isPlayoffGame ? '/playoffs' : '/';
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  useEffect(() => {
    if (isFinished) router.prefetch(continueHref);
  }, [isFinished, continueHref, router]);
  const handleContinue = useCallback(async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    try {
      await Promise.race([
        flushToStorage(),
        new Promise<void>(resolve => setTimeout(resolve, 2500)),
      ]);
    } catch (err) {
      // The in-memory store already has the result; the persist middleware
      // retries on the next change. Don't strand the user on this page.
      console.error('[Continue] flushToStorage failed:', err);
    }
    router.push(continueHref);
    // If the navigation stalls, give the button back after a while.
    setTimeout(() => {
      leavingRef.current = false;
      setLeaving(false);
    }, 8000);
  }, [continueHref, router]);

  // Guard conditions
  // An exhibition only exists for the page load it was started in.
  if (isExhibitionGameId(id) && !isExhibition) {
    return (
      <GameShell>
        <div className="max-w-2xl mx-auto mt-16 text-center space-y-4">
          <p className="text-[var(--text-sec)] text-lg">That exhibition has ended.</p>
          <Link href="/live" className="inline-block font-semibold text-blue-600 hover:underline">Start another one →</Link>
        </div>
      </GameShell>
    );
  }
  if (phase !== 'regular' && phase !== 'playoffs') {
    return (
      <GameShell>
        <div className="max-w-2xl mx-auto mt-16 text-center">
          <p className="text-[var(--text-sec)] text-lg">Live games are only available during the regular season and playoffs.</p>
        </div>
      </GameShell>
    );
  }
  if (!game) {
    return (
      <GameShell>
        <div className="max-w-2xl mx-auto mt-16 text-center">
          <p className="text-[var(--text-sec)] text-lg">Game not found.</p>
        </div>
      </GameShell>
    );
  }
  if (game.played && !simRef.current) {
    // Show post-game summary for already-played games
    const scoringPlays = game.scoringPlays ?? [];
    const pStats = game.playerStats ?? {};
    return (
      <GameShell>
        <div className="max-w-4xl mx-auto space-y-4 py-4">
          {/* Score header */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 text-center">
            <div className="text-xs text-[var(--text-sec)] uppercase tracking-wider mb-2">Final</div>
            <div className="flex items-center justify-center gap-6">
              <div className="text-center">
                <div className="text-3xl font-black">{game.awayScore}</div>
                <div className="text-sm font-bold text-[var(--text-sec)]">{awayTeam?.abbreviation ?? '??'}</div>
              </div>
              <div className="text-xl text-[var(--text-sec)]">—</div>
              <div className="text-center">
                <div className="text-3xl font-black">{game.homeScore}</div>
                <div className="text-sm font-bold text-[var(--text-sec)]">{homeTeam?.abbreviation ?? '??'}</div>
              </div>
            </div>
          </div>

          {/* Scoring Summary */}
          {scoringPlays.length > 0 && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-sec)] mb-3">Scoring Summary</h3>
              <div className="space-y-2">
                {scoringPlays.map((play, i) => (
                  <div key={i} className="flex items-center gap-3 text-sm border-b border-[var(--border)] last:border-0 pb-2 last:pb-0">
                    <span className="text-xs font-bold text-[var(--text-sec)] w-8">{play.quarter ? `Q${play.quarter}` : ''}</span>
                    <span className="font-medium">{play.teamId === game.homeTeamId ? homeTeam?.abbreviation : awayTeam?.abbreviation}</span>
                    <span className="flex-1 text-[var(--text-sec)]">{play.description}</span>
                    <span className="font-mono font-bold text-xs">{play.score[0]}-{play.score[1]}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Player Stats */}
          {Object.keys(pStats).length > 0 && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-sec)] mb-3">Key Performers</h3>
              <div className="grid grid-cols-2 gap-4">
                {[{ teamId: game.homeTeamId, team: homeTeam }, { teamId: game.awayTeamId, team: awayTeam }].map(({ teamId, team }) => {
                  const teamPlayerStats = Object.entries(pStats)
                    .filter(([pid]) => players.find(p => p.id === pid)?.teamId === teamId)
                    .map(([pid, stats]) => ({ player: players.find(p => p.id === pid), stats }))
                    .filter(x => x.player)
                    .sort((a, b) => {
                      const aVal = (a.stats.passYards ?? 0) + (a.stats.rushYards ?? 0) + (a.stats.receivingYards ?? 0) + (a.stats.tackles ?? 0) * 3;
                      const bVal = (b.stats.passYards ?? 0) + (b.stats.rushYards ?? 0) + (b.stats.receivingYards ?? 0) + (b.stats.tackles ?? 0) * 3;
                      return bVal - aVal;
                    })
                    .slice(0, 5);
                  return (
                    <div key={teamId}>
                      <div className="text-xs font-bold text-[var(--text-sec)] mb-2">{team?.abbreviation ?? '??'}</div>
                      <div className="space-y-1.5">
                        {teamPlayerStats.map(({ player: p, stats: s }) => {
                          if (!p) return null;
                          let statLine = '';
                          if ((s.passYards ?? 0) > 0) statLine = `${s.passYards} YDS, ${s.passTDs ?? 0} TD, ${s.interceptions ?? 0} INT`;
                          else if ((s.rushYards ?? 0) > 0) statLine = `${s.rushYards} YDS, ${s.rushTDs ?? 0} TD`;
                          else if ((s.receivingYards ?? 0) > 0) statLine = `${s.receptions ?? 0} REC, ${s.receivingYards} YDS`;
                          else if ((s.tackles ?? 0) > 0) statLine = `${s.tackles} TKL${(s.sacks ?? 0) > 0 ? `, ${s.sacks} SCK` : ''}`;
                          if (!statLine) return null;
                          return (
                            <div key={p.id} className="text-xs">
                              <span className="font-medium">{p.firstName[0]}. {p.lastName}</span>
                              <span className="text-[var(--text-sec)] ml-1">{p.position}</span>
                              <span className="text-[var(--text-sec)] ml-2">{statLine}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="text-center">
            <Button onClick={() => router.push('/')}>Back to Dashboard</Button>
          </div>
        </div>
      </GameShell>
    );
  }
  if (!liveResult) {
    const reason = simError
      ? simError
      : !homeTeam || !awayTeam
        ? 'Team data not loaded.'
        : game?.played
          ? 'This game has already been played.'
          : 'Preparing simulation…';
    return (
      <GameShell>
        <div className="max-w-2xl mx-auto mt-16 text-center space-y-4">
          {simError ? (
            <>
              <div className="text-4xl">⚠️</div>
              <h2 className="text-lg font-bold">Simulation failed to start</h2>
              <p className="text-sm text-[var(--text-sec)]">{reason}</p>
              <div className="flex gap-2 justify-center">
                <Button onClick={() => { setSimError(null); simRef.current = null; }}>Retry</Button>
                <Button variant="ghost" onClick={() => router.push('/')}>Back to Dashboard</Button>
              </div>
            </>
          ) : game?.played ? (
            <>
              <div className="text-4xl">✅</div>
              <h2 className="text-lg font-bold">Game already played</h2>
              <p className="text-sm text-[var(--text-sec)]">This game has been simulated. View the box score from the dashboard or news.</p>
              <Button onClick={() => router.push('/')}>Back to Dashboard</Button>
            </>
          ) : (
            <>
              <p className="text-[var(--text-sec)]">{reason}</p>
              <Button variant="ghost" size="sm" onClick={() => router.push('/')}>Cancel</Button>
            </>
          )}
        </div>
      </GameShell>
    );
  }

  const isUserGame = game.homeTeamId === userTeamId || game.awayTeamId === userTeamId;
  // Defensive fallbacks — use || instead of ?? so empty strings also fall
  // through. We've seen teams (particularly post-migration/expansion teams)
  // end up with empty `primaryColor` or `abbreviation`, which made the home
  // side of the scorebug render invisibly (empty-text box + light color).
  const homeColor = homeTeam?.primaryColor || '#3b82f6';
  const awayColor = awayTeam?.primaryColor || '#ef4444';
  const homeAbbr = homeTeam?.abbreviation || 'HME';
  const awayAbbr = awayTeam?.abbreviation || 'AWY';
  const homeRecord = homeTeam?.record;
  const awayRecord = awayTeam?.record;

  // When Live Coach is paused for user input, show the ENGINE state on the
  // field/scorebug (which is ahead of the last revealed pre-computed event).
  const engineSnapshot = liveCoachPaused && liveEngineRef.current ? liveEngineRef.current.getState() : null;

  // Defensive timeout: while Live Coach runs and the opponent has the ball, the
  // user can stop the clock between the AI's snaps (offensive timeouts live in
  // the play-call menu). Read fresh engine state each render — every reveal re-renders.
  const liveEngineState = liveCoachOn && liveEngineRef.current && !isFinished ? liveEngineRef.current.getState() : null;
  const userOnDefense = !!liveEngineState && !!userTeamSide && !liveEngineState.isGameOver
    && liveEngineState.possession !== userTeamSide
    && !liveEngineState.awaitingXpChoice && !liveEngineState.awaitingKickoffChoice;
  const userTimeoutsLeft = liveEngineState && userTeamSide
    ? (userTeamSide === 'home' ? liveEngineState.homeTimeouts : liveEngineState.awayTimeouts) : 0;
  const defensiveTimeoutSaves = liveEngineState?.pendingRunoff ?? 0;
  const callDefensiveTimeout = () => {
    const eng = liveEngineRef.current;
    if (!eng || !userTeamSide) return;
    // Keep whatever runoff already ticked off the on-screen clock; the engine
    // cancels the rest, so the clock freezes where the user sees it.
    const es = eng.getState();
    const elapsed = clockSecs != null ? Math.max(0, es.timeSecs - clockSecs) : 0;
    const evs = eng.callTimeoutFor(userTeamSide, elapsed);
    if (evs.length === 0) return;
    // Reveal through the timeout immediately so the scorebug snaps to it.
    const newTotal = allEvents.length + evs.length;
    setLiveExtraEvents(prev => [...prev, ...evs]);
    setRevealedCount(newTotal);
    resumeIfNoDefenseCall();
  };

  // ── Ask the Booth ──
  const BOOTH_PLAY_TYPES = ['run', 'pass_complete', 'pass_incomplete', 'sack', 'interception', 'fumble', 'punt', 'field_goal_good', 'field_goal_miss'];
  /** Marcus & Tony's take on this snap, for either menu. `es` is the engine state the menu is showing. */
  const boothFor = (es: ReturnType<LiveCoachEngine['getState']>, side: 'offense' | 'defense') => {
    if (!userTeamSide) return undefined;
    const userScore = userTeamSide === 'home' ? es.homeScore : es.awayScore;
    const oppScore = userTeamSide === 'home' ? es.awayScore : es.homeScore;
    const special = side === 'offense' && (es.awaitingXpChoice || es.awaitingKickoffChoice || !!es.awaitingTwoPointCall);
    return {
      situation: {
        quarter: es.overtime && es.quarter < 5 ? 5 : es.quarter,
        timeSecs: es.timeSecs, down: es.down, yardsToGo: es.yardsToGo, fieldPos: es.fieldPos,
        userLead: userScore - oppScore,
        timeoutsLeft: userTeamSide === 'home' ? es.homeTimeouts : es.awayTimeouts,
      },
      seed: es.quarter * 100000 + es.timeSecs * 10 + es.down,
      record: boothRecord,
      // only on the next snap: once another play has run, the verdict is old news
      lastVerdict: boothVerdict && !liveExtraEvents.slice(boothVerdict.atCount).some(e => BOOTH_PLAY_TYPES.includes(e.type)) ? boothVerdict : null,
      onAsk: () => trackLiveCoach('live_coach_booth_asked', { side }),
      onFollow: (take: BoothTake, agreed: boolean) => {
        boothFollowRef.current = {
          host: take.host, agreed, side: special ? 'special' : side, call: take.call,
          down: es.down, yardsToGo: es.yardsToGo, fromIdx: liveExtraEvents.length,
        };
        setBoothVerdict(null);
        trackLiveCoach('live_coach_booth_followed', { host: take.host, agreed, call: take.call, side, down: es.down, distance: es.yardsToGo });
      },
    };
  };

  // ── Calling the defense ──
  /** Is the Call the Defense menu what the pause is for? (CPU scrimmage snap, set showing, defense calling on) */
  const defenseCallPending = (es: ReturnType<LiveCoachEngine['getState']>) =>
    callDefenseOn && !!userTeamSide && es.possession !== userTeamSide && !!es.offSet
    && !es.awaitingXpChoice && !es.awaitingKickoffChoice && !es.awaitingTwoPointCall;
  /** If the game is held for a defensive call that is no longer wanted (defense calling switched off, or a timeout
   *  changed the CPU's mind to a kick), let it run again. Reads the engine directly: call it after changing it. */
  function resumeIfNoDefenseCall() {
    const eng = liveEngineRef.current;
    if (!eng || !liveCoachPaused || !userTeamSide) return;
    const es = eng.getState();
    const cpuSnap = es.possession !== userTeamSide && !es.awaitingXpChoice && !es.awaitingKickoffChoice && !es.awaitingTwoPointCall;
    if (cpuSnap && !es.offSet) { setLiveCoachPaused(false); setIsPlaying(true); }
  }
  const submitDefenseCall = (look: DefensiveLook) => {
    const eng = liveEngineRef.current;
    if (!eng) return;
    const es = eng.getState();
    lcTelemetryRef.current.defenseCalled += 1;
    trackLiveCoach('live_coach_defense_called', {
      look, off_set: es.offSet ?? null, down: es.down, distance: es.yardsToGo, field_pos: es.fieldPos,
      defense_calls: lcTelemetryRef.current.defenseCalled,
    });
    setOutcomeChip(null);
    const newEvents = eng.runOnePlay(undefined, look);
    if (newEvents.length > 0) {
      setLiveExtraEvents(prev => [...prev, ...newEvents]);
      setRevealedCount(prev => prev + 1);
      setAnimationComplete(false);
      // Hold the engine while this play is on screen. The next defensive call still comes up as soon as the animation
      // ends; the hold is for what the CPU does on its own next (a punt, a kick), which would otherwise cut this play off.
      if (!broadcastDriving) {
        pendingAutoPlayRef.current = true;
        setTimeout(() => {
          pendingAutoPlayRef.current = false;
          setAutoRunTick(t => t + 1);
        }, playDwellMs(speed, newEvents[newEvents.length - 1], false));
      }
    }
    setLiveCoachPaused(false);
    setIsPlaying(true);
  };
  /** Timeout from the defense menu: the snap hasn't come, so the whole between-plays runoff is saved. */
  const callTimeoutFromDefenseMenu = () => {
    const eng = liveEngineRef.current;
    if (!eng || !userTeamSide) return;
    const evs = eng.callTimeoutFor(userTeamSide, 0);
    if (evs.length === 0) return;
    const newTotal = allEvents.length + evs.length;
    setLiveExtraEvents(prev => [...prev, ...evs]);
    setRevealedCount(newTotal);
    resumeIfNoDefenseCall();
  };
  const autoSimRestFromMenu = () => {
    lcTelemetryRef.current.endedBy = 'auto_sim';
    trackLiveCoach('live_coach_auto_sim');
    if (liveEngineRef.current) {
      const allRest: PlayEvent[] = [];
      let safety = 0;
      while (!liveEngineRef.current.isFinished() && safety < 500) {
        allRest.push(...liveEngineRef.current.runOnePlay());
        safety++;
      }
      if (allRest.length > 0) setLiveExtraEvents(prev => [...prev, ...allRest]);
    }
    setLiveCoachOn(false);
    setLiveCoachPaused(false);
    setIsPlaying(true);
  };
  /** How the user's previous defensive call fared (shown in the defense menu) */
  const lastDefenseRead = (() => {
    for (let i = liveExtraEvents.length - 1; i >= 0; i--) {
      const e = liveExtraEvents[i];
      if (e.userDefCall) return { call: e.userDefCall, edge: e.userDefEdge ?? 0 };
      // an older call is stale once another snap or a kick has happened
      if (['run', 'pass_complete', 'pass_incomplete', 'sack', 'interception', 'punt', 'kickoff'].includes(e.type)) return null;
    }
    return null;
  })();
  const renderDefenseMenu = (es: ReturnType<LiveCoachEngine['getState']>, compact = false) => (
    <DefenseCallMenu
      compact={compact}
      state={{
        quarter: es.overtime && es.quarter < 5 ? 5 : es.quarter,
        timeStr: `${Math.floor(es.timeSecs / 60)}:${String(es.timeSecs % 60).padStart(2, '0')}`,
        homeScore: es.homeScore,
        awayScore: es.awayScore,
        homeAbbr: homeTeam?.abbreviation || 'HOME',
        awayAbbr: awayTeam?.abbreviation || 'AWAY',
        down: es.down,
        yardsToGo: es.yardsToGo,
        fieldPos: es.fieldPos,
        offenseAbbr: (es.possession === 'home' ? homeTeam?.abbreviation : awayTeam?.abbreviation) || 'CPU',
      }}
      offSet={es.offSet!}
      lastRead={lastDefenseRead}
      timeoutsRemaining={userTeamSide === 'home' ? es.homeTimeouts : es.awayTimeouts}
      pendingRunoff={es.pendingRunoff ?? 0}
      onCall={submitDefenseCall}
      onTimeout={callTimeoutFromDefenseMenu}
      onStopCalling={() => { setCallDefenseOn(false, 'menu'); resumeIfNoDefenseCall(); }}
      onAutoSimRest={autoSimRestFromMenu}
      onSimQuarter={() => simQuarter('defense_call')}
      booth={boothFor(es, 'defense')}
    />
  );
  const liveHomeScore = engineSnapshot?.homeScore ?? currentEvent?.homeScore ?? 0;
  const liveAwayScore = engineSnapshot?.awayScore ?? currentEvent?.awayScore ?? 0;
  // Derive effective quarter — if the engine is in overtime but its quarter
  // field wasn't updated (pre-fix engines set overtime=true but left quarter=4),
  // bump the displayed quarter to 5 so the scoreboard shows "OT".
  const rawEngineQuarter = engineSnapshot?.quarter ?? currentEvent?.quarter ?? 1;
  const liveQuarter = (engineSnapshot?.overtime && rawEngineQuarter < 5) ? 5 : rawEngineQuarter;
  const liveTime = engineSnapshot
    ? `${Math.floor(engineSnapshot.timeSecs / 60)}:${String(engineSnapshot.timeSecs % 60).padStart(2, '0')}`
    : currentEvent?.timeStr ?? '15:00';
  // Ticking scorebug clock (1-sec live countdown, gojostyttt feature). Use the
  // second-by-second value while watching the pre-computed stream; fall back to
  // the exact engine/event time when paused for input, finished, or idle.
  const tickingTime = (!engineSnapshot && clockSecs != null && !isFinished)
    ? `${Math.floor(clockSecs / 60)}:${String(clockSecs % 60).padStart(2, '0')}`
    : liveTime;
  // Once the play on screen is over (2D animation and 3D sim both done) the header, drive ribbon and 3D formation show
  // the NEXT snap's situation, the same one the 3D scorebug moved to (see nextSnapSituation)
  // How the user's previous called snap fared against the look it ran into (shown in the play-call menu)
  const lastLookRead = (() => {
    for (let i = liveExtraEvents.length - 1; i >= 0; i--) {
      const e = liveExtraEvents[i];
      if (e.defLook) return { look: e.defLook, edge: e.lookEdge ?? 0 };
      // an older read is stale once the other team has snapped the ball or a kick has happened
      if (['run', 'pass_complete', 'pass_incomplete', 'sack', 'interception', 'punt', 'kickoff'].includes(e.type)) return null;
    }
    return null;
  })();
  const afterPlay = engineSnapshot || isFinished || !currentEvent || !animationComplete || sim3dActive ? null
    : nextSnapSituation(allEvents[revealedCount], liveEngineRef.current?.getState());
  const livePoss = engineSnapshot?.possession ?? afterPlay?.possession ?? currentEvent?.possession ?? 'home';
  const liveFieldPos = engineSnapshot?.fieldPos ?? afterPlay?.fieldPos ?? currentEvent?.fieldPos ?? 25;
  const liveDown = engineSnapshot?.down ?? afterPlay?.down ?? currentEvent?.down ?? 1;
  const liveYtg = engineSnapshot?.yardsToGo ?? afterPlay?.yardsToGo ?? currentEvent?.yardsToGo ?? 10;
  // Between a touchdown and its try the spot is still the pre-TD snap (e.g. 1st & 10 at the 23): the 3D sim lined the offense up there.
  // While the user picks XP / go-for-2, or the CPU's XP is the next event, it should show the kick unit at the 15 instead.
  const nextEvForSim = engineSnapshot ? null : (allEvents[revealedCount] ?? null);
  const xpPending = !!engineSnapshot?.awaitingXpChoice
    || (!!nextEvForSim && nextEvForSim.type === 'extra_point' && !/^2-PT|two-point/i.test(nextEvForSim.description));
  // Same after the PAT / a field goal: the kickoff is next, so the kicking team lines up at its 35 (onside kicks too)
  const kickoffPending = !xpPending && (!!engineSnapshot?.awaitingKickoffChoice || (!!nextEvForSim && nextEvForSim.type === 'kickoff'));
  // The CPU's 4th-down kick is the next play: once the last play is over, the idle 3D sim lines up the punt / kick unit instead of the shotgun offense
  const kickNext = !xpPending && !kickoffPending && !!afterPlay && !!nextEvForSim
    ? (nextEvForSim.type === 'punt' ? 'punt' as const : nextEvForSim.type === 'field_goal_good' || nextEvForSim.type === 'field_goal_miss' ? 'fg' as const : null) : null;
  // While a try lines up, the 3D scorebug shows the touchdown's points but not the try's: anchored on the try event, because the
  // touchdown event's own score can be the pre-TD score (the precomputed engine adds the 6 after logging it)
  const simLineupScore = !engineSnapshot && nextEvForSim?.type === 'extra_point' && !sim3dActive
    ? scoreBeforeTry(nextEvForSim) : { homeScore: liveHomeScore, awayScore: liveAwayScore };
  const kickTeam: 'home' | 'away' = engineSnapshot?.awaitingKickoffChoice ? engineSnapshot.possession : (nextEvForSim?.possession ?? livePoss);
  const liveHomeTimeouts = engineSnapshot?.homeTimeouts ?? liveEngineState?.homeTimeouts ?? currentEvent?.homeTimeouts ?? 3;
  const liveAwayTimeouts = engineSnapshot?.awayTimeouts ?? liveEngineState?.awayTimeouts ?? currentEvent?.awayTimeouts ?? 3;

  const tabs: { id: TabId; label: string }[] = [
    { id: 'gamecast', label: 'Gamecast' },
    { id: 'play-by-play', label: 'Play-by-Play' },
    { id: 'drives', label: 'Drives' },
    { id: 'stats', label: 'Stats' },
  ];

  return (
    <GameShell>
      {/* Mid-game game plan adjustment modal */}
      {showMidGamePlan && userTeamSide && (() => {
        const opp = userTeamSide === 'home' ? awayTeam : homeTeam;
        const oppName = opp ? `${opp.city} ${opp.name}` : 'Opponent';
        return (
          <GamePlanModal
            opponentName={oppName}
            onConfirm={(plan) => {
              const newPlan: LiveGamePlan = { ...plan, userTeamSide };
              setLivePlan(newPlan);
              // Persist for the next game too
              useGameStore.getState().setNextGamePlan(plan);
              setShowMidGamePlan(false);
            }}
            onCancel={() => setShowMidGamePlan(false)}
          />
        );
      })()}

      {/* Live Coach play call menu — rendered inline in the main column on
          mobile (between controls and tabs) and in the sticky sidebar on
          desktop. See renderPlayCallPanel below. */}

      <div className={`${sim3dOn && !pregameOpen ? 'max-w-7xl' : 'max-w-6xl'} mx-auto flex flex-col lg:flex-row items-start gap-4`}>
      {/* Main game content */}
      <div className="flex-1 min-w-0 space-y-3">

        {/* Injured depth-chart QB1: who is out and who starts instead */}
        {!isFinished && qbOutNotices.map(({ team, out, starter }) => (
          <div
            key={team.id}
            role="status"
            className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200"
          >
            <span className="font-black">OUT</span>
            <span>
              <span className="font-semibold">{team.abbreviation} QB {out.firstName} {out.lastName}</span> (injured
              {out.injury?.type ? `: ${out.injury.type}` : ''}).{' '}
              {starter
                ? `${starter.firstName} ${starter.lastName} starts at quarterback.`
                : 'No healthy quarterback is on the roster.'}
            </span>
          </div>
        ))}

        {/* ================================================================
            GAME OVER BANNER — pinned to top when finished
        ================================================================ */}
        {isFinished && liveResult && (() => {
          // Use live engine scores (from events) — NOT the pre-computed sim scores.
          // liveHomeScore/liveAwayScore track the actual played game score.
          const finalHome = liveHomeScore;
          const finalAway = liveAwayScore;
          const userIsHome = game.homeTeamId === userTeamId;
          const userScore = userIsHome ? finalHome : finalAway;
          const oppScore = userIsHome ? finalAway : finalHome;
          const won = isUserGame && userScore > oppScore;
          const tied = userScore === oppScore;
          return (
            <>
              {won && <Confetti duration={5000} />}
              <div className="bg-[var(--surface)] border-2 border-green-300 rounded-xl p-6 text-center space-y-4">
                <div className="text-sm font-bold uppercase tracking-wider text-green-600">Game Over</div>
                <div className="flex items-center justify-center gap-6">
                  <div className="text-center">
                    <div className="text-xs text-[var(--text-sec)]">{awayAbbr}</div>
                    <div className="text-3xl font-black team-color-text" style={{ color: awayColor }}>{finalAway}</div>
                  </div>
                  <div className="text-[var(--text-sec)] text-xl">–</div>
                  <div className="text-center">
                    <div className="text-xs text-[var(--text-sec)]">{homeAbbr}</div>
                    <div className="text-3xl font-black team-color-text" style={{ color: homeColor }}>{finalHome}</div>
                  </div>
                </div>
                {isUserGame && (
                  <Badge variant={won ? 'green' : tied ? 'default' : 'red'} size="md">
                    {won ? 'Victory!' : tied ? 'Tie' : 'Defeat'}
                  </Badge>
                )}
                {isExhibition ? (
                  <ExhibitionNextSteps gameId={id} />
                ) : (
                <div>
                  <Button
                    variant="primary"
                    size="md"
                    busy={leaving}
                    onClick={handleContinue}
                  >
                    Continue →
                  </Button>
                  <p className="text-[10px] text-green-600 mt-2">
                    Game result saved automatically.
                  </p>
                </div>
                )}
              </div>
            </>
          );
        })()}

        {/* ================================================================
            SCORE BUG + ANIMATED FIELD
        ================================================================ */}
        <ScoreBug
          homeAbbr={homeAbbr}
          awayAbbr={awayAbbr}
          homeColor={homeColor}
          awayColor={awayColor}
          homeScore={liveHomeScore}
          awayScore={liveAwayScore}
          quarter={liveQuarter}
          timeStr={tickingTime}
          possession={livePoss}
          down={liveDown}
          yardsToGo={liveYtg}
          fieldPos={liveFieldPos}
          isFinished={isFinished}
          isPlaying={isPlaying}
          drivePlays={currentDrive.plays}
          driveYards={currentDrive.yards}
          homeTimeouts={liveHomeTimeouts}
          awayTimeouts={liveAwayTimeouts}
          lastPlayDescription={(() => {
            // Show the most recent non-separator play description.
            // Check currentEvent first, then fall back to the last engine event.
            if (currentEvent && !isSeparator(currentEvent.type) && currentEvent.id !== simHoldId) return addPlayTypeIcon(currentEvent);
            // When paused for Live Coach, currentEvent might be a separator/old event.
            // Search backwards through revealed events for the most recent play.
            for (let i = revealedCount - 1; i >= 0; i--) {
              const ev = allEvents[i];
              if (ev && !isSeparator(ev.type) && ev.id !== simHoldId) return addPlayTypeIcon(ev);
            }
            return null;
          })()}
        />

        {/* Pre-game league-rank card — shown before kickoff (read-only). */}
        {revealedCount === 0 && !isFinished && homeTeam && awayTeam && (
          <MatchupRankings homeTeam={homeTeam} awayTeam={awayTeam} teams={teams} players={players} />
        )}

        {/* Big-play alert banner removed — the overlay chip on the field is
            enough. Having a second banner above the field was pushing the
            Call the Play panel down each play. */}

        {/* Animated field + outcome chip overlay. While the 3D sim is on (desktop) the box is 16:9 so the
            sim gets a real broadcast frame instead of the field's wide, short box. */}
        {/* Phones get a square frame (the field's short box left the 3D sim a
            letterbox strip), dropping to widescreen while the game waits for
            your call so the field and the whole call menu fit on one screen.
            The 3D page refits its camera when the frame resizes. */}
        <div className={`relative ${sim3dOn && !pregameOpen ? `${liveCoachPaused ? 'aspect-video' : 'aspect-square'} sm:aspect-[4/3] md:aspect-video` : ''}`}>
          <AnimatedField
            event={engineSnapshot ? {
              id: -1,
              type: 'run' as const,
              description: '',
              quarter: engineSnapshot.quarter,
              timeStr: liveTime,
              possession: engineSnapshot.possession,
              fieldPos: engineSnapshot.fieldPos,
              down: engineSnapshot.down,
              yardsToGo: engineSnapshot.yardsToGo,
              yardsGained: 0,
              homeScore: engineSnapshot.homeScore,
              awayScore: engineSnapshot.awayScore,
              isScoring: false,
            } : currentEvent}
            prevEvent={previousEvent}
            look={engineSnapshot ? (engineSnapshot.defLook ?? null) : (currentEvent?.defLook ?? currentEvent?.userDefCall ?? null)}
            homeColor={homeColor}
            awayColor={awayColor}
            homeAbbr={homeAbbr}
            awayAbbr={awayAbbr}
            isPlaying={isPlaying}
            animationSpeed={SPEED_MS[speed]}
            onAnimationComplete={handleAnimationComplete}
            driveYards={currentDrive.yards}
            drivePossession={engineSnapshot?.possession ?? currentEvent?.possession}
            userSide={userTeamSide ?? 'home'}
          />

          {/* 3D live sim over the field (every scrimmage / special-teams play while it is on) */}
          <LiveSim3D
            enabled={sim3dOn && !pregameOpen}
            event={currentEvent}
            nextEvent={engineSnapshot ? null : (allEvents[revealedCount] ?? null)}
            disabled={speed === 'max'}
            homeTeam={homeTeam}
            awayTeam={awayTeam}
            homePlayers={homePlayers}
            awayPlayers={awayPlayers}
            clock={{ secs: clockSeconds(tickingTime), quarter: liveQuarter }}
            state={{ possession: kickoffPending ? kickTeam : livePoss, fieldPos: xpPending ? 85 : kickoffPending ? 35 : liveFieldPos, down: xpPending || kickoffPending ? 1 : liveDown, toGo: xpPending ? 15 : kickoffPending ? 10 : liveYtg, quarter: liveQuarter,
              clock: engineSnapshot ? engineSnapshot.timeSecs : clockSeconds(currentEvent?.timeStr ?? ''), ...simLineupScore,
              ...(xpPending ? { form: 'xp' as const } : kickoffPending ? { form: 'kickoff' as const } : kickNext ? { form: kickNext } : {}),
              // the look the CPU defense is showing while the user picks a play: the 3D defense lines up in it
              ...(engineSnapshot?.defLook && !xpPending && !kickoffPending ? { look: engineSnapshot.defLook } : {}),
              // the set the CPU offense shows while the user calls the defense ("Heavy", "Spread"…): the 3D offense lines up in it
              ...(engineSnapshot?.offSet && !xpPending && !kickoffPending && !kickNext ? { formation: formationForSet(engineSnapshot.offSet) } : {}) }}
            onActiveChange={setSim3dActive}
            onPlayDead={setSim3dDeadId}
            onPlayResult={setSim3dResultId}
          />

          {/* Post-play outcome chip */}
          {outcomeChip && !(sim3dOn && !pregameOpen) && (   /* the 3D sim calls the result itself, after the play — the chip would announce it at the snap */
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 animate-bounce-in">
              <div className={`${outcomeChip.color} text-white font-black text-sm px-4 py-1.5 rounded-full shadow-lg`}>
                {outcomeChip.text}
              </div>
            </div>
          )}
        </div>
        {/* The 3D player model's CC BY 4.0 credit ("American Football Player"
            by Stuffed Dog Digital) lives in the Credits section of /about. */}

        {/* ================================================================
            CALL THE PLAY — mobile only, directly under the field / 3D sim so
            the call and its result are on one screen (no scroll between them).
            Desktop shows it in the sticky sidebar on the right (below).
        ================================================================ */}
        {liveEngineRef.current && liveCoachPaused && (() => {
          const es = liveEngineRef.current!.getState();
          const homeAbbr2 = homeTeam?.abbreviation || 'HOME';
          const awayAbbr2 = awayTeam?.abbreviation || 'AWAY';
          const fp = es.fieldPos;
          const fieldDescription = fp === 50 ? '50' : fp < 50 ? `OWN ${fp}` : `OPP ${100 - fp}`;
          // FullscreenOverlay: in the 3D view's fullscreen these menus would sit
          // outside the fullscreen box and be hidden, so they overlay it instead.
          if (defenseCallPending(es)) return <div data-play-call-slot className="lg:hidden"><FullscreenOverlay>{renderDefenseMenu(es, true)}</FullscreenOverlay></div>;
          return (
            <div data-play-call-slot className="lg:hidden">
              <FullscreenOverlay>
              <PlayCallMenu
                compact
                state={{
                  quarter: es.overtime && es.quarter < 5 ? 5 : es.quarter,
                  timeStr: `${Math.floor(es.timeSecs / 60)}:${String(es.timeSecs % 60).padStart(2, '0')}`,
                  homeScore: es.homeScore,
                  awayScore: es.awayScore,
                  homeAbbr: homeAbbr2,
                  awayAbbr: awayAbbr2,
                  down: es.down,
                  yardsToGo: es.yardsToGo,
                  fieldPos: es.fieldPos,
                  fieldDescription,
                }}
                isFourthDown={es.down === 4}
                awaitingXpChoice={es.awaitingXpChoice}
                awaitingTwoPointCall={!!es.awaitingTwoPointCall}
                awaitingKickoffChoice={es.awaitingKickoffChoice}
                timeoutsRemaining={userTeamSide === "home" ? es.homeTimeouts : es.awayTimeouts}
                pendingRunoff={es.pendingRunoff ?? 0}
                defLook={es.defLook ?? null}
                lastRead={lastLookRead}
                booth={boothFor(es, 'offense')}
                onPlayCall={(playCall) => {
                  trackPlayCall(playCall);
                  setOutcomeChip(null);
                  if (liveEngineRef.current) {
                    const newEvents = liveEngineRef.current.runOnePlay(playCall);
                    if (newEvents.length > 0) {
                      setLiveExtraEvents(prev => [...prev, ...newEvents]);
                      setRevealedCount(prev => prev + 1);
                      setAnimationComplete(false);
                      const lastEv = newEvents[newEvents.length - 1];
                      const isBig = lastEv && (
                        lastEv.type === 'interception' || lastEv.type === 'fumble' ||
                        lastEv.type === 'punt' || lastEv.type === 'touchdown' ||
                        lastEv.isScoring || lastEv.type === 'field_goal_good' ||
                        lastEv.type === 'field_goal_miss'
                      );
                      if (isBig && !broadcastDriving) {
                        pendingAutoPlayRef.current = true;
                        const extraMs = speed === '1x' ? 6000 : speed === '2x' ? 4000 : speed === '5x' ? 2500 : 1000;
                        setTimeout(() => {
                          pendingAutoPlayRef.current = false;
                          setAutoRunTick(t => t + 1);
                        }, extraMs);
                      }
                    }
                  }
                  setLiveCoachPaused(false);
                  setIsPlaying(true);
                }}
                onSimQuarter={() => simQuarter('playcall')}
                onAutoSimRest={() => {
                  lcTelemetryRef.current.endedBy = 'auto_sim';
                  trackLiveCoach('live_coach_auto_sim');
                  if (liveEngineRef.current) {
                    const allRest: PlayEvent[] = [];
                    let safety = 0;
                    while (!liveEngineRef.current.isFinished() && safety < 500) {
                      const evs = liveEngineRef.current.runOnePlay();
                      allRest.push(...evs);
                      safety++;
                    }
                    if (allRest.length > 0) {
                      setLiveExtraEvents(prev => [...prev, ...allRest]);
                    }
                  }
                  setLiveCoachOn(false);
                  setLiveCoachPaused(false);
                  // The Live Coach pause also paused playback: resume it, or the game sat frozen with ▶ Play below the fold (QA 11/8)
                  setIsPlaying(true);
                }}
                onToggleOff={() => {
                  lcTelemetryRef.current.endedBy = 'off';
                  trackLiveCoach('live_coach_off', { source: 'menu' });
                  setLiveCoachOn(false);
                  setLiveCoachPaused(false);
                }}
              />
              </FullscreenOverlay>
            </div>
          );
        })()}

        {/* Drive summary ribbon — uses the same live* vars as the scorebug
            so it always matches (including engine state during Live Coach) */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-4 py-1.5 text-xs text-[var(--text-sec)] flex items-center justify-between">
          <span>
            <span className="font-bold text-[var(--text)]">Drive:</span>{' '}
            {currentDrive.plays} play{currentDrive.plays !== 1 ? 's' : ''}, {currentDrive.yards >= 0 ? '+' : ''}{currentDrive.yards} yds
          </span>
          <span className="tabular-nums">
            {liveDown >= 1 && liveDown <= 4 && (
              <span className="font-medium text-[var(--text)]">
                {['1st', '2nd', '3rd', '4th'][liveDown - 1]} & {liveYtg <= 0 ? 'Goal' : liveYtg}
              </span>
            )}
            {' '}at{' '}
            {(() => {
              // Use team abbreviations for the ribbon (not OWN/OPP)
              const possAbbr = livePoss === 'home' ? homeAbbr : awayAbbr;
              const oppAbbr2 = livePoss === 'home' ? awayAbbr : homeAbbr;
              return liveFieldPos <= 50 ? `${possAbbr} ${liveFieldPos}` : `${oppAbbr2} ${100 - liveFieldPos}`;
            })()}
          </span>
        </div>

        {/* Quarter score table — desktop only. Mobile version renders below
            the tabs so the field/controls stay above the fold on small screens. */}
        <div className="hidden sm:block bg-[var(--surface)] border border-[var(--border)] rounded-xl px-6 py-2">
          <QuarterScoreTable
            events={revealedEvents}
            homeAbbr={homeAbbr}
            awayAbbr={awayAbbr}
            homeColor={homeColor}
            awayColor={awayColor}
            homeTotal={liveHomeScore}
            awayTotal={liveAwayScore}
          />
        </div>

        {/* One-time hint: after a few plays, point at sim-to-end-of-quarter (most players never knew it existed) */}
        {!simHintDone && !isFinished && revealedCount >= 8 && speed !== 'max' && liveQuarter <= 4 && (
          <SimQuarterHint
            quarter={liveQuarter}
            gameId={id}
            onSim={() => simQuarter('hint')}
            onSimToEnd={() => { trackEvent('sim_to_end_clicked', { game_id: id, quarter: liveQuarter, source: 'hint' }); retireSimHint(); skipToEnd(); }}
            onDismiss={retireSimHint}
          />
        )}

        {/* ================================================================
            CONTROLS BAR (speed + play/pause)
        ================================================================ */}
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl px-2 sm:px-4 py-2 sm:py-2.5 space-y-2">
          {/* Row 1: transport (play / skip / end) on the left, speed on the right.
              Uniform h-8 buttons on desktop; 44px touch target for Play on phones. */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              onClick={() => { if (!isFinished) setIsPlaying(p => !p); }}
              disabled={isFinished}
              aria-label={isFinished ? 'Game complete' : isPlaying ? 'Pause' : 'Play'}
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-0 sm:h-8 sm:min-w-[5.5rem] px-2 sm:px-4 rounded-md text-xs font-bold bg-[var(--text)] text-[var(--surface)] hover:opacity-90 disabled:opacity-40 transition-all"
            >
              {isFinished ? '● Complete' : isPlaying ? '⏸' : '▶'}
              <span className="hidden sm:inline ml-1">{isFinished ? '' : isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            {/* Sim to end of quarter — jump to the start of the next quarter (works in both spectate and Live Coach modes).
                Labelled and coloured on every screen size: as an icon-only grey button almost nobody found it. */}
            <button
              onClick={() => simQuarter('controls')}
              disabled={isFinished}
              title="Sim the rest of this quarter and pick it up at the start of the next one"
              className="inline-flex items-center min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-md text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 transition-all"
            >
              ⏩<span className="ml-1 sm:hidden">{simQuarterLabel(liveQuarter, true)}</span><span className="hidden sm:inline ml-1">{simQuarterLabel(liveQuarter)}</span>
            </button>
            {/* Sim to End — finishes the game now with the result saved. Was an
                unlabelled grey ⏭ on phones ("End Game" on desktop, which also
                reads like quitting): of new real-season players who opened a
                live game, most left mid-game after calling ~40 plays rather
                than finishing it (Tyler 11/21). Labelled on every screen. */}
            <button
              onClick={() => { trackEvent('sim_to_end_clicked', { game_id: id, quarter: liveQuarter, source: 'controls' }); skipToEnd(); }}
              disabled={isFinished}
              title="Sim the rest of the game and go straight to the final score"
              className="inline-flex items-center min-h-[44px] sm:min-h-0 sm:h-8 px-2 sm:px-3 rounded-md text-xs font-semibold bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--border)] disabled:opacity-40 transition-all"
            >
              ⏭<span className="ml-1">Sim to End</span>
            </button>

            {/* Speed — one segmented control, pushed right. */}
            <div className="flex items-center gap-1.5 ml-auto">
              <span className="hidden sm:inline text-[10px] font-semibold text-[var(--text-sec)] uppercase">Speed</span>
              <div className="inline-flex items-center rounded-lg bg-[var(--surface-2)] p-0.5">
                {(['0.5x', '1x', '2x', '5x', 'max'] as Speed[]).map(s => (
                  <button
                    key={s}
                    onClick={() => setSpeed(s)}
                    aria-pressed={speed === s}
                    className={`h-7 px-2 sm:px-2.5 rounded-md text-xs font-semibold transition-all ${
                      speed === s
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-[var(--text-sec)] hover:text-[var(--text)]'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Row 2: game toggles, left-aligned under a divider. On phones each
              button keeps its label on one line and the row wraps, with the
              buttons stretching to fill each line (the defensive Timeout makes
              five, which didn't fit one row and clipped the labels); natural
              width on desktop. Hidden when empty. */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)] empty:hidden">
          {/* 3D live sim toggle — plays every snap in the three.js chase-cam sim */}
          {!isFinished && quotaBlocked && (
            <button
              onClick={() => { trackEvent('sim3d_quota_locked_click', { game_id: id, cap_arm: 'cap' }); setUpsell('cap_out'); }}
              className="flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold transition-all bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)]"
              title={`You've used this week's ${SIM3D_WEEKLY_FREE_GAMES} free 3D games. They reset Monday; Premium is unlimited.`}
            >
              🎥 3D Sim <span className="ml-1 rounded bg-amber-400 px-1 text-[10px] font-bold text-black">0 left · ✨ Premium</span>
            </button>
          )}
          {!isFinished && !sim3dAllowed && !quotaBlocked && (
            <Link
              href={pricingHref('sim3d_locked')}
              className="flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold transition-all bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)]"
              title="Watch every play in 3D — a Premium feature"
            >
              🎥 3D Sim <span className="ml-1 rounded bg-amber-400 px-1 text-[10px] font-bold text-black">✨ Premium</span>
            </Link>
          )}
          {!isFinished && sim3dAllowed && (
            <button
              onClick={() => { trackEvent('sim3d_toggled', { game_id: id, on: !sim3dOn, premium: isPremium, arm: sim3dTestArm(), exhibition: isExhibition }); if (!sim3dOn) noteSim3dTurnedOn(); toggleSim3d(!sim3dOn); }}
              className={`flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold transition-all ${
                sim3dOn
                  ? 'bg-blue-600 text-white hover:bg-blue-700'
                  : 'bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)]'
              }`}
              title={quota?.capped
                ? `Free players get ${SIM3D_WEEKLY_FREE_GAMES} live 3D games a week (a game counts once you've watched a quarter in 3D). Premium is unlimited.`
                : 'Watch every play in the 3D sim (loads a 10 MB player model once)'}
            >
              🎥 3D Sim {sim3dOn ? 'ON' : 'OFF'}
              {quota?.capped && (
                <span className={`ml-1.5 rounded px-1 text-[10px] font-bold ${sim3dOn ? 'bg-white/20 text-white' : 'bg-[var(--surface-3,var(--border))] text-[var(--text-sec)]'}`}>
                  {quota.thisGameCounted ? `${quota.left} left` : `${quota.left} of ${SIM3D_WEEKLY_FREE_GAMES} left`}
                </span>
              )}
            </button>
          )}
          {/* Game Plan — only when user is in this game and game isn't done */}
          {userInGame && !isFinished && (
            <button
              onClick={() => { setIsPlaying(false); setShowMidGamePlan(true); }}
              className="flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold bg-purple-600 text-white hover:bg-purple-700 transition-all"
              title="Adjust your game plan (pauses the game)"
            >
              📋 Game Plan
            </button>
          )}
          {/* Live Coach toggle — only when user is in this game */}
          {userInGame && !isFinished && (
            <button
              onClick={() => {
                const turningOn = !liveCoachOn;
                setLiveCoachOn(turningOn);
                setLiveCoachPaused(false);
                if (turningOn && liveEngineRef.current) {
                  lcTelemetryRef.current.endedBy = null;
                  trackLiveCoach('live_coach_on', { source: 'toolbar' });
                } else if (turningOn) {
                  activateLiveEngine('toggle');
                } else if (liveEngineRef.current) {
                  lcTelemetryRef.current.endedBy = 'off';
                  trackLiveCoach('live_coach_off', { source: 'toolbar' });
                }
              }}
              className={`flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold transition-all ${
                liveCoachOn
                  ? 'bg-green-600 text-white hover:bg-green-700'
                  : 'bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)]'
              }`}
              title="Take control of every user offensive snap"
            >
              🎯 Live Coach {liveCoachOn ? 'ON' : 'OFF'}
            </button>
          )}
          {/* Call Defense — with Live Coach on, also call a look before each opponent snap. Off by default. */}
          {userInGame && !isFinished && liveCoachOn && (
            <button
              onClick={() => { setCallDefenseOn(!callDefenseOn, 'toolbar'); resumeIfNoDefenseCall(); }}
              className={`flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold transition-all ${
                callDefenseOn
                  ? 'bg-slate-700 text-white hover:bg-slate-800'
                  : 'bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)]'
              }`}
              title="Also call the defense: read the offense's formation and pick a look before every opponent snap"
            >
              🛡️ Call Defense {callDefenseOn ? 'ON' : 'OFF'}
            </button>
          )}
          {/* Defensive timeout — Live Coach on, opponent has the ball. */}
          {userOnDefense && (
            <button
              onClick={callDefensiveTimeout}
              disabled={userTimeoutsLeft <= 0}
              className="flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 transition-all"
              title={userTimeoutsLeft <= 0 ? 'No timeouts left this half'
                : defensiveTimeoutSaves > 0 ? `Stop the clock — saves ${defensiveTimeoutSaves}s of runoff`
                : 'Clock is already stopped — a timeout won\'t save time right now'}
            >
              ⏱️ Timeout ({userTimeoutsLeft})
            </button>
          )}
          {/* Auto-subs (fatigue) toggle — display-only mid-game rotation. Shown
              for watchers and coaches alike; default ON. */}
          {!isFinished && (
            <button
              onClick={() => setAutoSubsOn(v => !v)}
              className={`flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold transition-all ${
                autoSubsOn
                  ? 'bg-teal-600 text-white hover:bg-teal-700'
                  : 'bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)]'
              }`}
              title="Automatically rotate in fresh backups as skill-position starters tire (display only)"
            >
              🔄 Auto-subs {autoSubsOn ? 'ON' : 'OFF'}
            </button>
          )}
          {/* Halftime Report — appears once the game passes the half. Available
              to spectators too (not gated on userInGame). */}
          {halftimeReached && (
            <button
              onClick={() => { resumeAfterHalftimeRef.current = isPlaying; setIsPlaying(false); setShowHalftimeReport(true); }}
              className="flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold bg-amber-500 text-white hover:bg-amber-600 transition-all"
              title="First-half leaders + the Gridiron Debate take (pauses the game)"
            >
              📻 Halftime Report
            </button>
          )}
          {/* Audio Broadcast — Premium; free signed-in players get one drive a day (the teaser), then a Premium link. */}
          {!isFinished && !canBroadcast && !canTeaser && !broadcastOn && !subLoading && (
            <button
              onClick={() => { trackEvent('broadcast_premium_link_clicked', { game_id: id, signed_in: !!subUser }); openUpgradeOffer('broadcast'); }}
              className="flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold transition-all bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)]"
              title="Marcus & Tony call every play live — a Premium feature"
            >
              🔊 Broadcast <span className="ml-1 rounded bg-amber-400 px-1 text-[10px] font-bold text-black">✨ Premium</span>
            </button>
          )}
          {(canBroadcast || canTeaser || broadcastOn) && (
            <button
              onClick={toggleBroadcast}
              className={`flex-auto sm:flex-none inline-flex items-center justify-center whitespace-nowrap h-8 px-3 rounded-md text-xs font-semibold transition-all ${
                broadcastOn ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'bg-[var(--surface-2)] text-[var(--text-sec)] hover:text-[var(--text)]'
              }`}
              title={canBroadcast ? 'Live audio play-by-play with Marcus Cole and Tony Blaze' : 'Hear Marcus & Tony call one drive free (once a day)'}
            >
              {broadcastOn
                ? (broadcast.status === 'buffering' ? '🔊 Buffering…'
                  : broadcast.status === 'blocked' ? '🔊 Tap to Start'
                  : broadcast.status === 'paused' ? '🔊 Paused'
                  : broadcast.status === 'error' ? '🔊 Retry'
                  : broadcast.status === 'done' ? '🔊 Broadcast ✓'
                  : '🔊 On')
                : canBroadcast ? '🔊 Broadcast' : '🔊 Broadcast · free drive'}
            </button>
          )}
          </div>
        </div>
        {broadcastOn && broadcast.status === 'blocked' && (
          <button
            onClick={broadcast.resume}
            className="w-full py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-all"
          >
            ▶ Tap to start the audio broadcast
          </button>
        )}
        {broadcastOn && broadcast.status === 'error' && (
          <div className="text-xs text-red-500 px-1">{broadcastErrorText(broadcast.errorCode)}</div>
        )}
        {adBreak && !isPremium && homeTeam && awayTeam && (
          <AdBreakOverlay
            slot={adBreak}
            provider={adProvider}
            homeAbbr={homeTeam.abbreviation}
            awayAbbr={awayTeam.abbreviation}
            homeScore={liveHomeScore}
            awayScore={liveAwayScore}
            onDone={endAdBreak}
            onPremiumClick={() => trackEvent('ad_break_premium_clicked', { game_id: id, slot: adBreak, provider: adProvider })}
          />
        )}
        {upsell && !isPremium && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-400/60 bg-[var(--surface-2)] p-3" role="status">
            <div className="flex-1 min-w-0 text-sm">
              <div className="font-semibold text-[var(--text)]">{UPSELL_COPY[upsell].title}</div>
              <div className="text-xs text-[var(--text-sec)]">{UPSELL_COPY[upsell].body}</div>
            </div>
            <Link
              href={pricingHref(`sim3d_${upsell}`)}
              onClick={() => trackEvent('sim3d_upsell_clicked', { game_id: id, reason: upsell, arm: sim3dTestArm(), cap_arm: isPremium ? null : sim3dCapArm() })}
              className="shrink-0 inline-flex items-center h-8 px-3 rounded-md text-xs font-bold bg-amber-400 text-black hover:bg-amber-300"
            >
              ✨ Go Premium
            </Link>
            <button
              onClick={() => { trackEvent('sim3d_upsell_dismissed', { game_id: id, reason: upsell }); setUpsell(null); }}
              className="shrink-0 h-8 w-8 rounded-md text-[var(--text-sec)] hover:text-[var(--text)]"
              aria-label="Dismiss"
            >
              ✕
            </button>
          </div>
        )}


        {/* ================================================================
            WIN PROBABILITY — desktop only. Mobile copy lives after tabs.
        ================================================================ */}
        <div className="hidden sm:block">
          <WinProbabilityChart
            events={revealedEvents}
            totalEvents={totalEvents}
            homeColor={homeColor}
            awayColor={awayColor}
            homeAbbr={homeAbbr}
            awayAbbr={awayAbbr}
            userIsHome={game?.homeTeamId === userTeamId}
          />
        </div>

        {/* ================================================================
            TABS
        ================================================================ */}
        <div className="flex gap-0 border-b border-[var(--border)]">
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-5 py-2.5 text-sm font-semibold transition-all border-b-2 ${
                activeTab === tab.id
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-[var(--text-sec)] hover:text-[var(--text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* ================================================================
            TAB CONTENT
        ================================================================ */}
        <div className="min-h-[400px]">

          {/* GAMECAST TAB */}
          {activeTab === 'gamecast' && (
            <div className="space-y-3">

              {/* On the Field — skill-position stamina + fatigue auto-subs.
                  Display-only overlay derived from the revealed play stream. */}
              {!isFinished && fatigueLineup.length > 0 && (
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
                  <div className="px-4 py-2 border-b border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-sec)] uppercase tracking-wider">
                      On the Field · {livePoss === 'home' ? homeAbbr : awayAbbr} Offense
                    </span>
                    <span className="text-[10px] text-[var(--text-sec)]">
                      {autoSubsOn ? 'Auto-subs ON' : 'Auto-subs OFF'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-px bg-[var(--border)]">
                    {fatigueLineup.map((slot, idx) => {
                      const barColor = slot.energy >= 66 ? 'bg-green-500' : slot.energy >= 40 ? 'bg-amber-500' : 'bg-red-500';
                      return (
                        <div key={`${slot.pos}-${idx}`} className="bg-[var(--surface)] px-3 py-2">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-sec)]">{slot.pos}</span>
                            {slot.subbed && (
                              <span className="text-[9px] font-bold uppercase text-teal-600">🔄 Sub</span>
                            )}
                          </div>
                          <div className="text-xs font-semibold text-[var(--text)] truncate" title={`${slot.active.firstName} ${slot.active.lastName}`}>
                            {slot.active.firstName?.[0] ?? ''}. {slot.active.lastName}
                          </div>
                          <div className="mt-1 h-1.5 w-full rounded-full bg-[var(--surface-2)] overflow-hidden">
                            <div className={`h-full ${barColor} transition-all`} style={{ width: `${slot.energy}%` }} />
                          </div>
                          <div className="mt-0.5 flex items-center justify-between">
                            <span className="text-[9px] text-[var(--text-sec)] tabular-nums">{slot.energy}%</span>
                            {slot.resting && (
                              <span className="text-[9px] text-[var(--text-sec)] truncate" title={`${slot.resting.firstName} ${slot.resting.lastName} resting`}>
                                {slot.resting.lastName} 💤
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Turnover alert banner */}
              {currentEvent && isTurnover(currentEvent.type) && currentEvent.id !== simHoldId && (
                <div className="bg-red-600 text-white rounded-lg px-5 py-3 flex items-center gap-3 animate-pulse shadow-lg shadow-red-200">
                  <span className="text-2xl">🚨</span>
                  <div className="flex-1">
                    <div className="text-xs font-bold uppercase tracking-wider opacity-80">
                      {currentEvent.type === 'interception' ? 'Interception' : 'Fumble'} — Turnover!
                    </div>
                    <p className="text-sm font-semibold mt-0.5">{currentEvent.description}</p>
                  </div>
                  <span className="text-2xl">🚨</span>
                </div>
              )}

              {/* All plays — scrollable */}
              {displayEvents.length > 0 && (
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
                  <div className="px-4 py-2 border-b border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-sec)] uppercase tracking-wider">All Plays</span>
                    <span className="text-[10px] text-[var(--text-sec)]">{displayEvents.length} plays</span>
                  </div>
                  <div className="divide-y divide-[var(--border)] max-h-[320px] overflow-y-auto">
                    {displayEvents.map(ev => (
                      <div
                        key={ev.id}
                        className={`px-4 py-2 ${playBg(ev.type)} ${isSeparator(ev.type) ? 'text-center' : ''} ${isTurnover(ev.type) ? 'py-3' : ''}`}
                      >
                        {isSeparator(ev.type) ? (
                          <p className={`text-xs ${playTextColor(ev.type)}`}>{ev.description}</p>
                        ) : isTurnover(ev.type) ? (
                          /* Big turnover row */
                          <div className="flex items-center gap-3">
                            <span className="text-lg">🚨</span>
                            <span className="text-[10px] text-[var(--text-sec)] font-mono w-14 shrink-0">
                              Q{ev.quarter} {ev.timeStr}
                            </span>
                            <div className="flex-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-red-600 block mb-0.5">
                                {ev.type === 'interception' ? 'INTERCEPTION' : 'FUMBLE'}
                              </span>
                              <p className="text-xs leading-snug text-red-700 font-bold">{ev.description}</p>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-3">
                            <span className="text-[10px] text-[var(--text-sec)] font-mono w-14 shrink-0">
                              Q{ev.quarter} {ev.timeStr}
                            </span>
                            <p className={`text-xs leading-snug flex-1 ${playTextColor(ev.type)}`}>
                              {ev.description}
                            </p>
                            {ev.yardsGained !== 0 && ev.type !== 'punt' && !isSeparator(ev.type) && (
                              <span className={`text-[10px] shrink-0 font-semibold ${ev.yardsGained > 0 ? 'text-green-600' : 'text-red-500'}`}>
                                {ev.yardsGained > 0 ? `+${ev.yardsGained}` : ev.yardsGained}
                              </span>
                            )}
                            {ev.isScoring && (
                              <span className="text-[10px] font-mono font-bold shrink-0">
                                <span className="team-color-text" style={{ color: awayColor }}>{ev.awayScore}</span>
                                <span className="text-[var(--text-sec)] mx-0.5">-</span>
                                <span className="team-color-text" style={{ color: homeColor }}>{ev.homeScore}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PLAY-BY-PLAY TAB */}
          {activeTab === 'play-by-play' && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
              {displayEvents.length === 0 ? (
                <div className="text-[var(--text-sec)] text-sm italic py-12 text-center">
                  Waiting for plays...
                </div>
              ) : (
                <div className="divide-y divide-[var(--border)] max-h-[500px] overflow-y-auto">
                  {displayEvents.map(ev => (
                    <div
                      key={ev.id}
                      className={`px-4 py-2.5 ${playBg(ev.type)} ${isSeparator(ev.type) ? 'text-center bg-[var(--surface-2)]' : ''} ${isTurnover(ev.type) ? 'py-4' : ''}`}
                    >
                      {isSeparator(ev.type) ? (
                        <p className={`text-sm ${playTextColor(ev.type)}`}>{ev.description}</p>
                      ) : isTurnover(ev.type) ? (
                        <div className="flex items-start gap-3">
                          <span className="text-xl mt-0.5">🚨</span>
                          <div className="w-14 shrink-0">
                            <div className="text-[10px] text-[var(--text-sec)] font-mono">Q{ev.quarter}</div>
                            <div className="text-xs text-[var(--text-sec)] font-mono">{ev.timeStr}</div>
                          </div>
                          <div className="flex-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-red-600 block mb-1">
                              {ev.type === 'interception' ? 'INTERCEPTION' : 'FUMBLE'} — TURNOVER
                            </span>
                            <p className="text-sm leading-snug text-red-700 font-bold">{ev.description}</p>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start gap-3">
                          <div className="w-14 shrink-0">
                            <div className="text-[10px] text-[var(--text-sec)] font-mono">Q{ev.quarter}</div>
                            <div className="text-xs text-[var(--text-sec)] font-mono">{ev.timeStr}</div>
                          </div>
                          {ev.down >= 1 && ev.down <= 4 && (
                            <div className="w-[68px] shrink-0 flex flex-col items-center gap-0.5">
                              <Badge
                                variant={ev.down === 4 ? 'red' : ev.down === 3 ? 'amber' : 'default'}
                                size="sm"
                              >
                                {downLabel(ev.down, ev.yardsToGo)}
                              </Badge>
                              {ballOnLabel(ev.fieldPos, ev.possession, homeAbbr, awayAbbr) && (
                                <span
                                  className="text-[10px] font-mono text-[var(--text-sec)] whitespace-nowrap"
                                  title="Line of scrimmage"
                                >
                                  {ballOnLabel(ev.fieldPos, ev.possession, homeAbbr, awayAbbr)}
                                </span>
                              )}
                            </div>
                          )}
                          <div className="flex-1">
                            <p className={`text-sm leading-snug ${playTextColor(ev.type)}`}>
                              {ev.description}
                            </p>
                            {ev.yardsGained !== 0 && ev.type !== 'punt' && (
                              <span className={`text-[10px] ${ev.yardsGained > 0 ? 'text-green-600' : 'text-red-500'}`}>
                                {ev.yardsGained > 0 ? `+${ev.yardsGained}` : ev.yardsGained} yds
                              </span>
                            )}
                          </div>
                          {ev.isScoring && (
                            <div className="shrink-0 text-right">
                              <div className="text-xs font-mono font-bold">
                                <span className="team-color-text" style={{ color: awayColor }}>{ev.awayScore}</span>
                                <span className="text-[var(--text-sec)] mx-1">–</span>
                                <span className="team-color-text" style={{ color: homeColor }}>{ev.homeScore}</span>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* DRIVES TAB */}
          {activeTab === 'drives' && (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4">
              <DriveChart
                drives={drives}
                homeColor={homeColor}
                awayColor={awayColor}
                homeAbbr={homeAbbr}
                awayAbbr={awayAbbr}
              />
            </div>
          )}

          {/* STATS TAB */}
          {activeTab === 'stats' && (() => {
            // tofftanaut + woahitsholly 4/27: stats should refresh as plays
            // tick in. While the game is still revealing, derive running
            // stats from the snapshot on the most recently revealed event.
            // Once revealed all the way through, fall back to the
            // simulator's final playerStats (which includes the randomized
            // tackle distribution that the per-event snapshots can't
            // deterministically produce).
            // Once Live Coach has taken over (liveEnginePivotIdx set), the
            // pre-sim's final playerStats reflects a discarded hypothetical
            // AI continuation of the game, not what the user actually
            // coached — this is exactly the "QB shows 3 TDs / 2 INTs he
            // never threw" bug report. Only trust the pre-sim's final bucket
            // wholesale for pure watch-live games (buildFinalGameResult above
            // already applies this same guard for the committed box score).
            const isGameFinishedReveal = liveEnginePivotIdx === null && revealedCount >= totalEvents && totalEvents > 0;
            // Read the running box score from the most-recently-revealed event
            // that carries a bucket snapshot, walking the COMBINED stream
            // (allEvents) — NOT the raw pre-sim array. During a live-coached
            // game the revealed stream is pre-sim[0..pivot] + engine events;
            // engine events carry no bucket snapshot (liveCoachEngine), and
            // indexing liveResult.events by the combined revealedCount surfaced
            // stale pre-sim plays from PAST the pivot — phantom TDs/yards that
            // never happened in the user's game (this is why passing vs
            // receiving TDs failed to reconcile mid-game). Walking allEvents
            // back to the last snapshot keeps the panel consistent with what
            // was actually played and with the final committed box score, which
            // derives from the same pre-pivot bucket. In pure watch-live mode
            // (pivot === null) allEvents === liveResult.events and every event
            // has a snapshot, so this is identical to the old behavior.
            // (tofftanaut 6/2: passing TDs ≠ receiving TDs in the live-coach
            //  in-progress stats panel at ~1:30 game time.)
            let lastRevealedEvent: PlayEvent | undefined;
            for (let i = Math.min(revealedCount, allEvents.length) - 1; i >= 0; i--) {
              const ev = allEvents[i];
              if (ev?.homeBucketSnap && ev?.awayBucketSnap) { lastRevealedEvent = ev; break; }
            }
            const preStats = livePlayerStatsAtEvent(lastRevealedEvent, homePlayers, awayPlayers);
            // Once Live Coach is active, merge in the plays it generated —
            // those carry no bucket snapshot so preStats alone would miss
            // every coached play (same merge buildFinalGameResult uses).
            const stats = isGameFinishedReveal
              ? liveResult.playerStats
              : liveEngineRef.current
                ? mergePlayerStats(preStats, liveEngineRef.current.getPlayerStats())
                : preStats;
            if (!stats || Object.keys(stats).length === 0) {
              return (
                <div className="text-center py-12 text-[var(--text-sec)]">
                  <p className="font-semibold">Stats will appear as plays tick in.</p>
                </div>
              );
            }

            // Build stat leaders for each category
            const buildLeaders = (teamPlayers: Player[], teamAbbr: string, teamColor: string) => {
              const getS = (id: string) => stats[id] ?? {};

              // Find key players
              // Show the starting QB's passing line from kickoff (0/0 before the
              // first attempt) instead of hiding it until a pass resolves. Prefer
              // the QB the engine is tracking (has a stats entry), else the healthy
              // starter. (yo46363, 9/20)
              const qb = teamPlayers.find(p => p.position === 'QB' && getS(p.id).gamesPlayed)
                ?? teamPlayers.find(p => p.position === 'QB' && playerAvailable(p))
                ?? teamPlayers.find(p => p.position === 'QB');
              const rushers = teamPlayers
                .filter(p => (getS(p.id).rushAttempts ?? 0) > 0)
                .sort((a, b) => (getS(b.id).rushYards ?? 0) - (getS(a.id).rushYards ?? 0));
              const receivers = teamPlayers
                .filter(p => (getS(p.id).receptions ?? 0) > 0)
                .sort((a, b) => (getS(b.id).receivingYards ?? 0) - (getS(a.id).receivingYards ?? 0));
              const defenders = teamPlayers
                .filter(p => (getS(p.id).tackles ?? 0) > 0)
                .sort((a, b) => (getS(b.id).tackles ?? 0) - (getS(a.id).tackles ?? 0));
              const kicker = teamPlayers.find(p => p.position === 'K' && (getS(p.id).fieldGoalAttempts ?? 0) > 0);

              return (
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-3 pb-2 border-b border-[var(--border)]">
                    <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: teamColor }} />
                    <span className="font-bold text-sm">{teamAbbr}</span>
                  </div>

                  {/* Passing */}
                  {qb && (() => {
                    const s = getS(qb.id);
                    return (
                      <div className="mb-3">
                        <div className="text-[10px] font-bold text-[var(--text-sec)] uppercase mb-1">Passing</div>
                        <div className="text-sm font-medium">{qb.firstName[0]}. {qb.lastName}</div>
                        <div className="text-xs text-[var(--text-sec)]">
                          {s.passCompletions ?? 0}/{s.passAttempts ?? 0}, {s.passYards ?? 0} YDS, {s.passTDs ?? 0} TD, {s.interceptions ?? 0} INT
                        </div>
                      </div>
                    );
                  })()}

                  {/* Rushing */}
                  {rushers.length > 0 && (
                    <div className="mb-3">
                      <div className="text-[10px] font-bold text-[var(--text-sec)] uppercase mb-1">Rushing</div>
                      {rushers.slice(0, 2).map(p => {
                        const s = getS(p.id);
                        return (
                          <div key={p.id} className="mb-1">
                            <div className="text-sm font-medium">{p.firstName[0]}. {p.lastName}</div>
                            <div className="text-xs text-[var(--text-sec)]">
                              {s.rushAttempts} CAR, {s.rushYards} YDS, {s.rushTDs} TD
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Receiving */}
                  {receivers.length > 0 && (
                    <div className="mb-3">
                      <div className="text-[10px] font-bold text-[var(--text-sec)] uppercase mb-1">Receiving</div>
                      {receivers.slice(0, 3).map(p => {
                        const s = getS(p.id);
                        return (
                          <div key={p.id} className="mb-1">
                            <div className="text-sm font-medium">{p.firstName[0]}. {p.lastName}</div>
                            <div className="text-xs text-[var(--text-sec)]">
                              {s.receptions} REC, {s.receivingYards} YDS, {s.receivingTDs} TD
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Defense */}
                  {defenders.length > 0 && (
                    <div className="mb-3">
                      <div className="text-[10px] font-bold text-[var(--text-sec)] uppercase mb-1">Defense</div>
                      {defenders.slice(0, 3).map(p => {
                        const s = getS(p.id);
                        return (
                          <div key={p.id} className="mb-1">
                            <div className="text-sm font-medium">{p.firstName[0]}. {p.lastName}</div>
                            <div className="text-xs text-[var(--text-sec)]">
                              {s.tackles} TKL{(s.sacks ?? 0) > 0 ? `, ${s.sacks} SCK` : ''}{(s.defensiveINTs ?? 0) > 0 ? `, ${s.defensiveINTs} INT` : ''}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Kicking */}
                  {kicker && (() => {
                    const s = getS(kicker.id);
                    return (
                      <div className="mb-3">
                        <div className="text-[10px] font-bold text-[var(--text-sec)] uppercase mb-1">Kicking</div>
                        <div className="text-sm font-medium">{kicker.firstName[0]}. {kicker.lastName}</div>
                        <div className="text-xs text-[var(--text-sec)]">
                          {s.fieldGoalsMade}/{s.fieldGoalAttempts} FG, {s.extraPointsMade}/{s.extraPointAttempts} XP
                        </div>
                      </div>
                    );
                  })()}
                </div>
              );
            };

            return (
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4">
                <div className="flex gap-6">
                  {buildLeaders(awayPlayers, awayAbbr, awayColor)}
                  <div className="w-px bg-[var(--border)]" />
                  {buildLeaders(homePlayers, homeAbbr, homeColor)}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Mobile: QxQ score + win probability rendered below the tab
            content (desktop shows them above the tabs). Keeps the scorebug,
            field, and controls above the fold on small screens. */}
        <div className="sm:hidden bg-[var(--surface)] border border-[var(--border)] rounded-xl px-4 py-2">
          <QuarterScoreTable
            events={revealedEvents}
            homeAbbr={homeAbbr}
            awayAbbr={awayAbbr}
            homeColor={homeColor}
            awayColor={awayColor}
            homeTotal={liveHomeScore}
            awayTotal={liveAwayScore}
          />
        </div>
        <div className="sm:hidden">
          <WinProbabilityChart
            events={revealedEvents}
            totalEvents={totalEvents}
            homeColor={homeColor}
            awayColor={awayColor}
            homeAbbr={homeAbbr}
            awayAbbr={awayAbbr}
            userIsHome={game?.homeTeamId === userTeamId}
          />
        </div>

        {/* ================================================================
            FINAL RESULT + COMMIT
        ================================================================ */}
        {/* Game Over banner is now pinned to the top of this column */}
      </div>

      {/* Right sidebar — play call menu (desktop) + live feed + around the
          league. On mobile, the play call menu renders inline in the main
          column above; this sidebar still shows the feed + around-the-league. */}
      <div className="w-full lg:w-72 shrink-0 space-y-2">
        <div className="lg:sticky lg:top-20 space-y-3">
          {/* Desktop-only Live Coach play call. It shares one fixed-height
              slot with the Live Feed below: the menu shows on the user's snap,
              the feed fills the slot otherwise — no layout shift between
              plays and no empty reserved gap while the opponent has the ball. */}
          <div data-play-call-slot className="hidden lg:block">
          {liveEngineRef.current && liveCoachPaused && (() => {
            const es = liveEngineRef.current!.getState();
            const homeAbbr2 = homeTeam?.abbreviation || 'HOME';
            const awayAbbr2 = awayTeam?.abbreviation || 'AWAY';
            const fp = es.fieldPos;
            const fieldDescription = fp === 50 ? '50' : fp < 50 ? `OWN ${fp}` : `OPP ${100 - fp}`;
            if (defenseCallPending(es)) return <div className="min-h-[22rem]">{renderDefenseMenu(es)}</div>;
            return (
              <div className="min-h-[22rem]">
              <PlayCallMenu
                state={{
                  quarter: es.overtime && es.quarter < 5 ? 5 : es.quarter,
                  timeStr: `${Math.floor(es.timeSecs / 60)}:${String(es.timeSecs % 60).padStart(2, '0')}`,
                  homeScore: es.homeScore,
                  awayScore: es.awayScore,
                  homeAbbr: homeAbbr2,
                  awayAbbr: awayAbbr2,
                  down: es.down,
                  yardsToGo: es.yardsToGo,
                  fieldPos: es.fieldPos,
                  fieldDescription,
                }}
                isFourthDown={es.down === 4}
                awaitingXpChoice={es.awaitingXpChoice}
                awaitingTwoPointCall={!!es.awaitingTwoPointCall}
                awaitingKickoffChoice={es.awaitingKickoffChoice}
                timeoutsRemaining={userTeamSide === "home" ? es.homeTimeouts : es.awayTimeouts}
                pendingRunoff={es.pendingRunoff ?? 0}
                defLook={es.defLook ?? null}
                lastRead={lastLookRead}
                booth={boothFor(es, 'offense')}
                onPlayCall={(playCall) => {
                  trackPlayCall(playCall);
                  setOutcomeChip(null);
                  if (liveEngineRef.current) {
                    const newEvents = liveEngineRef.current.runOnePlay(playCall);
                    if (newEvents.length > 0) {
                      setLiveExtraEvents(prev => [...prev, ...newEvents]);
                      setRevealedCount(prev => prev + 1);
                      setAnimationComplete(false);
                      const lastEv = newEvents[newEvents.length - 1];
                      const isBig = lastEv && (
                        lastEv.type === 'interception' || lastEv.type === 'fumble' ||
                        lastEv.type === 'punt' || lastEv.type === 'touchdown' ||
                        lastEv.isScoring || lastEv.type === 'field_goal_good' ||
                        lastEv.type === 'field_goal_miss'
                      );
                      if (isBig && !broadcastDriving) {
                        pendingAutoPlayRef.current = true;
                        const extraMs = speed === '1x' ? 6000 : speed === '2x' ? 4000 : speed === '5x' ? 2500 : 1000;
                        setTimeout(() => {
                          pendingAutoPlayRef.current = false;
                          setAutoRunTick(t => t + 1);
                        }, extraMs);
                      }
                    }
                  }
                  setLiveCoachPaused(false);
                  setIsPlaying(true);
                }}
                onSimQuarter={() => simQuarter('playcall')}
                onAutoSimRest={() => {
                  lcTelemetryRef.current.endedBy = 'auto_sim';
                  trackLiveCoach('live_coach_auto_sim');
                  if (liveEngineRef.current) {
                    const allRest: PlayEvent[] = [];
                    let safety = 0;
                    while (!liveEngineRef.current.isFinished() && safety < 500) {
                      const evs = liveEngineRef.current.runOnePlay();
                      allRest.push(...evs);
                      safety++;
                    }
                    if (allRest.length > 0) {
                      setLiveExtraEvents(prev => [...prev, ...allRest]);
                    }
                  }
                  setLiveCoachOn(false);
                  setLiveCoachPaused(false);
                  // The Live Coach pause also paused playback: resume it, or the game sat frozen with ▶ Play below the fold (QA 11/8)
                  setIsPlaying(true);
                }}
                onToggleOff={() => {
                  lcTelemetryRef.current.endedBy = 'off';
                  trackLiveCoach('live_coach_off', { source: 'menu' });
                  setLiveCoachOn(false);
                  setLiveCoachPaused(false);
                }}
              />
              </div>
            );
          })()}
          </div>
          {/* Live play-by-play feed — visible alongside the field. On desktop
              with Live Coach active it occupies the play-call slot (same
              height) and yields it to the menu on the user's snap. */}
          {displayEvents.length > 0 && (
            <div className={`mb-3 ${liveEngineRef.current ? (liveCoachPaused ? 'lg:hidden' : 'lg:min-h-[22rem]') : ''}`}>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)] mb-2">Live Feed</h3>
              <div className={`space-y-1 max-h-64 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] ${liveEngineRef.current ? 'lg:max-h-[20rem]' : ''}`}>
                {displayEvents.slice(0, 15).map(ev => (
                  !isSeparator(ev.type) ? (
                    <div key={ev.id} className={`px-2.5 py-1.5 text-[10px] border-b border-[var(--border)] last:border-0 ${ev.isScoring ? 'bg-amber-50' : isTurnover(ev.type) ? 'bg-red-50' : ''}`}>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[var(--text-sec)] font-mono shrink-0">Q{ev.quarter}</span>
                        <span className="flex-1 min-w-0 leading-snug line-clamp-2">{ev.description}</span>
                        {ev.yardsGained !== 0 && !isSeparator(ev.type) && ev.type !== 'punt' && (
                          <span className={`shrink-0 font-bold ${ev.yardsGained > 0 ? 'text-green-600' : 'text-red-500'}`}>
                            {ev.yardsGained > 0 ? `+${ev.yardsGained}` : ev.yardsGained}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div key={ev.id} className="px-2.5 py-1 text-[9px] text-center text-[var(--text-sec)] bg-[var(--surface-2)] border-b border-[var(--border)]">
                      {ev.description}
                    </div>
                  )
                ))}
              </div>
            </div>
          )}

          {/* An exhibition has no league week around it (see exhibition.ts). */}
          {!isExhibition && (<>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)] mb-2">Around the League</h3>
          <div className="space-y-1.5 max-h-[calc(100vh-6rem)] overflow-y-auto">
            {(() => {
              // Reveal the other games' scores in step with the user's game clock:
              // by the user's current quarter (or FINAL once their game ends).
              const sb = liveScoreboard && liveScoreboard.week === game.week ? liveScoreboard : null;
              const userQ = isFinished ? 4 : Math.min(Math.max(currentEvent?.quarter ?? 1, 1), 4);
              const qLabel = isFinished ? 'FINAL' : userQ >= 4 ? '4TH QTR' : userQ === 3 ? '3RD QTR' : userQ === 2 ? '2ND QTR' : '1ST QTR';
              return schedule
              .filter(g => g.week === game.week && g.id !== game.id)
              .map(g => {
                const ht = teams.find(t => t.id === g.homeTeamId);
                const at = teams.find(t => t.id === g.awayTeamId);
                if (!ht || !at) return null;
                const isDiv = ht.conference === teams.find(t => t.id === userTeamId)?.conference
                  && ht.division === teams.find(t => t.id === userTeamId)?.division
                  || at.conference === teams.find(t => t.id === userTeamId)?.conference
                  && at.division === teams.find(t => t.id === userTeamId)?.division;
                const sp = sb?.splits[g.id];
                // A stashed game is shown "live" until the real weekly sim marks it played.
                const showLive = !!sp && !g.played;
                const awayShown = g.played ? g.awayScore : showLive ? sp!.away[userQ - 1] : null;
                const homeShown = g.played ? g.homeScore : showLive ? sp!.home[userQ - 1] : null;
                return (
                  <div key={g.id} className={`rounded-lg border px-3 py-2 text-xs ${
                    isDiv ? 'border-blue-300 bg-blue-50/50' : 'border-[var(--border)] bg-[var(--surface)]'
                  }`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: at.primaryColor }} />
                        <span className="font-medium">{at.abbreviation}</span>
                      </div>
                      <span className="font-mono font-bold">{awayShown ?? ''}</span>
                    </div>
                    <div className="flex items-center justify-between mt-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: ht.primaryColor }} />
                        <span className="font-medium">{ht.abbreviation}</span>
                      </div>
                      <span className="font-mono font-bold">{homeShown ?? ''}</span>
                    </div>
                    {g.played ? (
                      <div className="text-[10px] text-[var(--text-sec)] mt-0.5 text-center">FINAL</div>
                    ) : showLive ? (
                      <div className="text-[10px] mt-0.5 text-center flex items-center justify-center gap-1">
                        {!isFinished && <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />}
                        <span className={isFinished ? 'text-[var(--text-sec)]' : 'text-red-500 font-bold'}>{qLabel}</span>
                      </div>
                    ) : (
                      <div className="text-[10px] text-[var(--text-sec)] mt-0.5 text-center">
                        {g.bettingLine ? `${g.bettingLine.spread > 0 ? at.abbreviation : ht.abbreviation} ${Math.abs(g.bettingLine.spread).toFixed(1)}` : '—'}
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>
          </>)}
        </div>
      </div>
      </div>

      {/* Pregame Show modal — Marcus + Tony preview the matchup before kickoff.
          Wide layout (ranks + picks side by side) with Kick Off pinned in the
          footer so it's reachable without scrolling the whole show. On phones
          it is a full-width sheet docked to the bottom edge: a centred card
          there loses 32px of width to its own margins and floats Kick Off
          away from the thumb. dvh, not vh, so the browser toolbar can't cover
          the footer. */}
      {pregameOpen && pregameShow && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 sm:p-4">
          <div className="bg-[var(--surface)] border-t sm:border border-[var(--border)] rounded-t-2xl sm:rounded-2xl max-w-4xl w-full max-h-[92dvh] sm:max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between pl-4 pr-2 sm:px-5 py-2.5 sm:py-3 border-b border-[var(--border)] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xl">🎙️</span>
                <div className="min-w-0">
                  <h2 className="text-lg font-black leading-tight">Pregame Show</h2>
                  <div className="text-xs text-[var(--text-sec)] truncate">{pregameShow.headline}</div>
                </div>
              </div>
              <button
                onClick={closePregame}
                aria-label="Skip pregame show"
                className="shrink-0 w-11 h-11 sm:w-auto sm:h-auto flex items-center justify-center text-[var(--text-sec)] hover:text-[var(--text)] text-xl leading-none"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3 sm:space-y-4">
              <div className="grid gap-2 sm:gap-3 md:grid-cols-2">
                {homeTeam && awayTeam && (
                  <MatchupRankings homeTeam={homeTeam} awayTeam={awayTeam} teams={teams} players={players} />
                )}
                <div className="grid grid-cols-2 gap-2 content-start">
                  {(['stats', 'hottake'] as const).map(k => {
                    const c = COMMENTATORS[k];
                    const p = pregameShow.picks[k];
                    return (
                      <div key={k} className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
                        <div className={`text-[10px] font-bold uppercase tracking-wider ${k === 'stats' ? 'text-blue-500' : 'text-red-500'}`}>
                          {c.avatar} {c.name.split(' ')[0]}&apos;s Pick
                        </div>
                        <div className="text-sm font-black mt-0.5">{p.abbr}</div>
                        <div className="text-xs text-[var(--text-sec)] tabular-nums">{p.score}</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {!isPremium && (
                <button
                  onClick={() => openUpgradeOffer('pregame_show')}
                  className="w-full text-left flex items-center justify-between gap-3 rounded-lg border border-purple-500/40 bg-purple-500/10 px-3 sm:px-4 py-2.5 hover:bg-purple-500/20 transition-colors"
                >
                  <span className="text-xs sm:text-sm text-[var(--text)]">
                    ✨ <span className="font-bold">Go Premium</span>
                    <span className="sm:hidden"> for live audio of every game.</span>
                    <span className="hidden sm:inline"> for the live audio broadcast — Marcus &amp; Tony on every play of every game.</span>
                  </span>
                  <span className="shrink-0 text-xs font-bold text-purple-500 whitespace-nowrap">Upgrade →</span>
                </button>
              )}

              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">In the Booth</div>
                </div>
                {pregameShow.exchanges.map((ex, i) => {
                  const c = ex.speakerId === 'stats' ? COMMENTATORS.stats : COMMENTATORS.hottake;
                  // A second line from the same speaker reads as one turn: no
                  // repeated avatar and name, and it sits closer to the first.
                  const sameSpeaker = i > 0 && pregameShow.exchanges[i - 1].speakerId === ex.speakerId;
                  return (
                    <div key={`${pregameShow.source}-${i}`} className={`flex gap-2.5 ${i === 0 ? '' : sameSpeaker ? 'mt-1.5' : 'mt-3'}`}>
                      <span className={`text-lg shrink-0 leading-none mt-0.5 ${sameSpeaker ? 'invisible' : ''}`} aria-hidden={sameSpeaker || undefined}>{c.avatar}</span>
                      <div className="min-w-0">
                        {!sameSpeaker && (
                          <div className={`text-xs font-bold ${c.id === 'stats' ? 'text-blue-500' : 'text-red-500'}`}>{c.name}</div>
                        )}
                        <div className="text-sm leading-snug">{ex.text}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="shrink-0 border-t border-[var(--border)] px-4 sm:px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 bg-[var(--surface)]">
              <label className="flex items-center justify-center sm:justify-start gap-2 py-1 sm:py-0 text-xs text-[var(--text-sec)] cursor-pointer order-2 sm:order-1">
                <input type="checkbox" checked={pregameAutoOff} onChange={togglePregameAutoOff} />
                Don&apos;t show automatically
              </label>
              <button
                onClick={closePregame}
                className="order-1 sm:order-2 sm:ml-auto w-full sm:w-auto sm:px-10 py-3 sm:py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 transition-all"
              >
                🏈 Kick Off
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Halftime Report modal (feature #9) — first-half leaders + Cole/Blaze
          take. Text now; the disabled audio button marks the ElevenLabs hook. */}
      {showHalftimeReport && halftimeBreakdown && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 sm:p-4"
          onClick={closeHalftimeReport}
        >
          {/* Phones: a bottom sheet capped at the visible screen (svh, not vh:
              on iPhone vh counts the space under Safari's toolbars, which
              pushed the header off the top). sm and up: the centred dialog. */}
          <div
            className="bg-[var(--surface)] border border-[var(--border)] rounded-t-2xl sm:rounded-2xl max-w-4xl w-full max-h-[90svh] sm:max-h-[85vh] overflow-y-auto shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 bg-[var(--surface)] border-b border-[var(--border)]">
              <div className="flex items-center justify-between px-4 sm:px-5 py-3 sm:py-4">
                <div className="flex items-center gap-2">
                  <span className="text-xl">📻</span>
                  <h2 className="text-lg font-black">Halftime Report</h2>
                </div>
                <button
                  onClick={closeHalftimeReport}
                  aria-label="Close"
                  className="text-[var(--text-sec)] hover:text-[var(--text)] text-xl leading-none"
                >
                  ✕
                </button>
              </div>
              {/* Premium breakdown CTA / audio button pinned under the title so it is visible without scrolling */}
              <div className="px-4 sm:px-5 pb-3 sm:pb-4">
                {isPremium ? (
                  <button
                    onClick={playHalftimeAudio}
                    disabled={htAudio === 'loading'}
                    className="w-full py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60 transition-all"
                    title="Marcus & Tony break down both teams and the second-half adjustments"
                  >
                    {htAudio === 'loading' ? '🔊 Marcus & Tony are recording it…'
                      : htAudio === 'playing' ? '⏸ Stop breakdown'
                      : htAudio === 'error' ? '🔊 Retry audio breakdown'
                      : '🔊 Listen — in-depth breakdown'}
                  </button>
                ) : (
                  <button
                    onClick={() => openUpgradeOffer('halftime_report')}
                    className="w-full text-left flex items-center justify-between gap-3 rounded-lg border border-purple-500/40 bg-purple-500/10 px-4 py-2.5 hover:bg-purple-500/20 transition-colors"
                  >
                    <span className="text-xs sm:text-sm text-[var(--text)]">
                      🔊 <span className="font-bold">Go Premium</span> to hear Marcus &amp; Tony break down both teams and the second-half adjustments — plus the live audio broadcast.
                    </span>
                    <span className="shrink-0 text-xs font-bold text-purple-500 whitespace-nowrap">Upgrade →</span>
                  </button>
                )}
              </div>
            </div>
            <div className="p-4 sm:p-5 space-y-5">
              <div className="text-center">
                <div className="text-2xl font-black tabular-nums">
                  {halftimeBreakdown.awayAbbr} {halftimeBreakdown.awayScore} — {halftimeBreakdown.homeScore} {halftimeBreakdown.homeAbbr}
                </div>
                <div className="text-sm text-[var(--text-sec)] mt-1">{halftimeBreakdown.summary}</div>
              </div>

              {liveScoreboard && liveScoreboard.week === game.week && (() => {
                const others = schedule.filter(g => g.week === game.week && g.id !== game.id && liveScoreboard.splits[g.id]);
                if (others.length === 0) return null;
                return (
                  <div className="space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Around the League — At the Half</div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-x-2 gap-y-1">
                      {others.map(g => {
                        const at = teams.find(t => t.id === g.awayTeamId);
                        const ht = teams.find(t => t.id === g.homeTeamId);
                        if (!at || !ht) return null;
                        const sp = liveScoreboard.splits[g.id];
                        const a = sp.away[1], h = sp.home[1];
                        return (
                          <div key={g.id} className="flex items-center justify-between gap-1 rounded-md bg-[var(--surface-2)] px-2.5 py-1.5 text-xs tabular-nums">
                            <span className={a > h ? 'font-bold' : 'text-[var(--text-sec)]'}>{at.abbreviation} {a}</span>
                            <span className="text-[10px] text-[var(--text-sec)]">@</span>
                            <span className={h > a ? 'font-bold' : 'text-[var(--text-sec)]'}>{ht.abbreviation} {h}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {halftimeBreakdown.leaders.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">First-Half Leaders</div>
                  {halftimeBreakdown.leaders.map(l => (
                    <div key={l.category} className="flex items-center justify-between gap-3 bg-[var(--surface-2)] rounded-lg px-3 py-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">
                          {l.name} <span className="text-[var(--text-sec)] font-normal">{l.teamAbbr}</span>
                        </div>
                        <div className="text-xs text-[var(--text-sec)]">{l.category}</div>
                      </div>
                      <div className="text-xs font-mono text-right shrink-0">{l.statLine}</div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">In the Booth</div>
                {halftimeBreakdown.exchanges.map((ex, i) => {
                  const c = ex.speakerId === 'stats' ? COMMENTATORS.stats : COMMENTATORS.hottake;
                  return (
                    <div key={i} className="flex gap-2.5">
                      <span className="text-lg shrink-0 leading-none mt-0.5">{c.avatar}</span>
                      <div>
                        <div className={`text-xs font-bold ${c.id === 'stats' ? 'text-blue-500' : 'text-red-500'}`}>{c.name}</div>
                        <div className="text-sm">{ex.text}</div>
                      </div>
                    </div>
                  );
                })}
              </div>

            </div>
            <div className="sticky bottom-0 border-t border-[var(--border)] bg-[var(--surface)] px-4 sm:px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                onClick={closeHalftimeReport}
                className="w-full h-11 rounded-lg bg-blue-600 text-white text-sm font-bold hover:bg-blue-700 active:bg-blue-700"
              >
                Back to the game
              </button>
            </div>
          </div>
        </div>
      )}
    </GameShell>
  );
}

/** One-time "moving too slow?" hint pointing at sim-to-end-of-quarter (shown once per device; logs when it is first seen). */
function SimQuarterHint({ quarter, gameId, onSim, onSimToEnd, onDismiss }: { quarter: number; gameId: string; onSim: () => void; onSimToEnd: () => void; onDismiss: () => void }) {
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
