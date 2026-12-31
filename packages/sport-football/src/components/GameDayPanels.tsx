'use client';

// The panels of the live game page that BS Football and BS College Football both show: the drive ribbon, the
// tabs and what is under each one, the live feed, the scores around the league, the league ranks card and the
// pregame show. Each takes plain values, so neither game's store reaches in here.

import { Fragment, type ReactNode } from 'react';
import { teamColorStyle, teamDotStyle } from './teamColorStyle';
import type { PlayEvent } from '../sim/playByPlay';
import { PREGAME_HOSTS, type PregameShow } from '../sim/pregameShow';
import { playerAvailable } from '../sim/simulate';
import type { PlayerStats, SimPlayer } from '../types';
import {
  ballOnLabel, downLabel, isSeparator, isTurnover, playBg, playTextColor,
  type FatiguePlayer, type FieldSlot, type TabId,
} from './GameDayParts';

// ---------------------------------------------------------------------------
// Drive ribbon
// ---------------------------------------------------------------------------

/** One line under the field: the drive so far, and the down, distance and spot. */
export function DriveRibbon({ plays, yards, down, yardsToGo, fieldPos, possession, homeAbbr, awayAbbr }: {
  plays: number;
  yards: number;
  down: number;
  yardsToGo: number;
  /** Yards from the offense's own end zone */
  fieldPos: number;
  possession: 'home' | 'away';
  homeAbbr: string;
  awayAbbr: string;
}) {
  // Team abbreviations for the spot (not OWN/OPP)
  const possAbbr = possession === 'home' ? homeAbbr : awayAbbr;
  const oppAbbr = possession === 'home' ? awayAbbr : homeAbbr;
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-4 py-1.5 text-xs text-[var(--text-sec)] flex items-center justify-between">
      <span>
        <span className="font-bold text-[var(--text)]">Drive:</span>{' '}
        {plays} play{plays !== 1 ? 's' : ''}, {yards >= 0 ? '+' : ''}{yards} yds
      </span>
      <span className="tabular-nums">
        {down >= 1 && down <= 4 && (
          <span className="font-medium text-[var(--text)]">
            {['1st', '2nd', '3rd', '4th'][down - 1]} & {yardsToGo <= 0 ? 'Goal' : yardsToGo}
          </span>
        )}
        {' '}at{' '}
        {fieldPos <= 50 ? `${possAbbr} ${fieldPos}` : `${oppAbbr} ${100 - fieldPos}`}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

export const GAME_TABS: { id: TabId; label: string }[] = [
  { id: 'gamecast', label: 'Gamecast' },
  { id: 'play-by-play', label: 'Play-by-Play' },
  { id: 'drives', label: 'Drives' },
  { id: 'stats', label: 'Stats' },
];

export function GameTabBar({ tabs = GAME_TABS, active, onChange }: {
  tabs?: { id: TabId; label: string }[];
  active: TabId;
  onChange: (tab: TabId) => void;
}) {
  return (
    <div className="flex gap-0 border-b border-[var(--border)]">
      {tabs.map(tab => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={`px-5 py-2.5 text-sm font-semibold transition-all border-b-2 ${
            active === tab.id
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-[var(--text-sec)] hover:text-[var(--text)]'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Gamecast tab
// ---------------------------------------------------------------------------

type NamedFatiguePlayer = FatiguePlayer & { firstName: string; lastName: string };

/** On the Field: the offense's skill players, how much each has left, and who came off for a rest. */
export function OnTheFieldCard({ slots, offenseAbbr, autoSubsOn }: {
  slots: FieldSlot<NamedFatiguePlayer>[];
  offenseAbbr: string;
  autoSubsOn: boolean;
}) {
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
      <div className="px-4 py-2 border-b border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--text-sec)] uppercase tracking-wider">
          On the Field · {offenseAbbr} Offense
        </span>
        <span className="text-[10px] text-[var(--text-sec)]">
          {autoSubsOn ? 'Auto-subs ON' : 'Auto-subs OFF'}
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-px bg-[var(--border)]">
        {slots.map((slot, idx) => {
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
  );
}

/** The red banner over the play list while an interception or fumble is the play on screen. */
export function TurnoverAlert({ event }: { event: PlayEvent }) {
  return (
    <div className="bg-red-600 text-white rounded-lg px-5 py-3 flex items-center gap-3 animate-pulse shadow-lg shadow-red-200">
      <span className="text-2xl">🚨</span>
      <div className="flex-1">
        <div className="text-xs font-bold uppercase tracking-wider opacity-80">
          {event.type === 'interception' ? 'Interception' : 'Fumble'} — Turnover!
        </div>
        <p className="text-sm font-semibold mt-0.5">{event.description}</p>
      </div>
      <span className="text-2xl">🚨</span>
    </div>
  );
}

/** All Plays: every play so far, newest first, in the short Gamecast form. */
export function AllPlaysCard({ events, homeColor, awayColor }: {
  /** Newest first */
  events: PlayEvent[];
  homeColor: string;
  awayColor: string;
}) {
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
      <div className="px-4 py-2 border-b border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--text-sec)] uppercase tracking-wider">All Plays</span>
        <span className="text-[10px] text-[var(--text-sec)]">{events.length} plays</span>
      </div>
      <div className="divide-y divide-[var(--border)] max-h-[320px] overflow-y-auto">
        {events.map(ev => (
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
                    <span className="team-color-text" style={teamColorStyle(awayColor)}>{ev.awayScore}</span>
                    <span className="text-[var(--text-sec)] mx-0.5">-</span>
                    <span className="team-color-text" style={teamColorStyle(homeColor)}>{ev.homeScore}</span>
                  </span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Play-by-Play tab
// ---------------------------------------------------------------------------

const DOWN_BADGE = { default: 'bg-[var(--surface-2)] text-[var(--text-sec)]', red: 'bg-red-100 text-red-600', amber: 'bg-amber-100 text-amber-600' };

/** Play-by-Play: every play so far, newest first, with the down, distance and spot beside each. */
export function PlayByPlayCard({ events, homeAbbr, awayAbbr, homeColor, awayColor }: {
  /** Newest first */
  events: PlayEvent[];
  homeAbbr: string;
  awayAbbr: string;
  homeColor: string;
  awayColor: string;
}) {
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg overflow-hidden">
      {events.length === 0 ? (
        <div className="text-[var(--text-sec)] text-sm italic py-12 text-center">
          Waiting for plays...
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)] max-h-[500px] overflow-y-auto">
          {events.map(ev => (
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
                      <span className={`inline-flex items-center font-semibold rounded-full px-2 py-0.5 text-xs ${DOWN_BADGE[ev.down === 4 ? 'red' : ev.down === 3 ? 'amber' : 'default']}`}>
                        {downLabel(ev.down, ev.yardsToGo)}
                      </span>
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
                        <span className="team-color-text" style={teamColorStyle(awayColor)}>{ev.awayScore}</span>
                        <span className="text-[var(--text-sec)] mx-1">–</span>
                        <span className="team-color-text" style={teamColorStyle(homeColor)}>{ev.homeScore}</span>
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
  );
}

// ---------------------------------------------------------------------------
// Stats tab
// ---------------------------------------------------------------------------

function TeamLeaders<P extends SimPlayer>({ stats, players, abbr, color }: {
  stats: Record<string, Partial<PlayerStats>>;
  players: P[];
  abbr: string;
  color: string;
}) {
  const getS = (id: string) => stats[id] ?? {};

  // Show the starting QB's passing line from kickoff (0/0 before the first attempt) instead of hiding it until a
  // pass resolves. Prefer the QB the engine is tracking (has a stats entry), else the healthy starter.
  const qb = players.find(p => p.position === 'QB' && getS(p.id).gamesPlayed)
    ?? players.find(p => p.position === 'QB' && playerAvailable(p))
    ?? players.find(p => p.position === 'QB');
  const rushers = players
    .filter(p => (getS(p.id).rushAttempts ?? 0) > 0)
    .sort((a, b) => (getS(b.id).rushYards ?? 0) - (getS(a.id).rushYards ?? 0));
  const receivers = players
    .filter(p => (getS(p.id).receptions ?? 0) > 0)
    .sort((a, b) => (getS(b.id).receivingYards ?? 0) - (getS(a.id).receivingYards ?? 0));
  const defenders = players
    .filter(p => (getS(p.id).tackles ?? 0) > 0)
    .sort((a, b) => (getS(b.id).tackles ?? 0) - (getS(a.id).tackles ?? 0));
  const kicker = players.find(p => p.position === 'K' && (getS(p.id).fieldGoalAttempts ?? 0) > 0);

  return (
    <div className="flex-1">
      <div className="flex items-center gap-2 mb-3 pb-2 border-b border-[var(--border)]">
        <div className="w-3 h-3 rounded-sm team-color-dot" style={teamDotStyle(color)} />
        <span className="font-bold text-sm">{abbr}</span>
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
}

/** Stats: each side's leaders in passing, rushing, receiving, defense and kicking, from the plays so far. */
export function StatLeadersCard<P extends SimPlayer>({ stats, homePlayers, awayPlayers, homeAbbr, awayAbbr, homeColor, awayColor }: {
  /** Every player's line so far, by player id; empty before the first play */
  stats: Record<string, Partial<PlayerStats>> | null | undefined;
  homePlayers: P[];
  awayPlayers: P[];
  homeAbbr: string;
  awayAbbr: string;
  homeColor: string;
  awayColor: string;
}) {
  if (!stats || Object.keys(stats).length === 0) {
    return (
      <div className="text-center py-12 text-[var(--text-sec)]">
        <p className="font-semibold">Stats will appear as plays tick in.</p>
      </div>
    );
  }
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-4">
      <div className="flex gap-6">
        <TeamLeaders stats={stats} players={awayPlayers} abbr={awayAbbr} color={awayColor} />
        <div className="w-px bg-[var(--border)]" />
        <TeamLeaders stats={stats} players={homePlayers} abbr={homeAbbr} color={homeColor} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sidebar: live feed and the scores around the league
// ---------------------------------------------------------------------------

/** Live Feed: the last 15 plays, newest first, beside the field. */
export function LiveFeed({ events, className = '', listClassName = '' }: {
  /** Newest first */
  events: PlayEvent[];
  className?: string;
  listClassName?: string;
}) {
  return (
    <div className={`mb-3 ${className}`}>
      <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)] mb-2">Live Feed</h3>
      <div className={`space-y-1 max-h-64 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] ${listClassName}`}>
        {events.slice(0, 15).map(ev => (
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
  );
}

/** One other game of the week, as the sidebar shows it. */
export interface LeagueScoreRow {
  id: string;
  away: { abbr: string; color: string; score: number | null };
  home: { abbr: string; color: string; score: number | null };
  /** A game the user cares about more than the rest (his division, his conference) */
  highlight?: boolean;
  /** final: played and in the books. live: being played in step with the user's game. upcoming: not started. */
  status: 'final' | 'live' | 'upcoming';
  /** Shown under an upcoming game (the line, a kickoff note) */
  note?: string;
}

/** The quarter the other games are shown at: the user's own, capped at the fourth. */
export function liveScoreQuarter(finished: boolean, quarter: number | undefined): 1 | 2 | 3 | 4 {
  return (finished ? 4 : Math.min(Math.max(quarter ?? 1, 1), 4)) as 1 | 2 | 3 | 4;
}

/** Around the League: the week's other games, their scores moving in step with the user's game clock. */
export function AroundTheLeague({ games, quarter, finished, title = 'Around the League' }: {
  games: LeagueScoreRow[];
  /** From liveScoreQuarter */
  quarter: 1 | 2 | 3 | 4;
  /** The user's game is over */
  finished: boolean;
  title?: string;
}) {
  const qLabel = finished ? 'FINAL' : quarter >= 4 ? '4TH QTR' : quarter === 3 ? '3RD QTR' : quarter === 2 ? '2ND QTR' : '1ST QTR';
  return (
    <>
      <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)] mb-2">{title}</h3>
      <div className="space-y-1.5 max-h-[calc(100vh-6rem)] overflow-y-auto">
        {games.map(g => (
          <div key={g.id} className={`rounded-lg border px-3 py-2 text-xs ${
            g.highlight ? 'border-blue-300 bg-blue-50/50 dark:border-blue-400/50 dark:bg-blue-500/10' : 'border-[var(--border)] bg-[var(--surface)]'
          }`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm shrink-0 team-color-dot" style={teamDotStyle(g.away.color)} />
                <span className="font-medium">{g.away.abbr}</span>
              </div>
              <span className="font-mono font-bold">{g.away.score ?? ''}</span>
            </div>
            <div className="flex items-center justify-between mt-0.5">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm shrink-0 team-color-dot" style={teamDotStyle(g.home.color)} />
                <span className="font-medium">{g.home.abbr}</span>
              </div>
              <span className="font-mono font-bold">{g.home.score ?? ''}</span>
            </div>
            {g.status === 'final' ? (
              <div className="text-[10px] text-[var(--text-sec)] mt-0.5 text-center">FINAL</div>
            ) : g.status === 'live' ? (
              <div className="text-[10px] mt-0.5 text-center flex items-center justify-center gap-1">
                {!finished && <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />}
                <span className={finished ? 'text-[var(--text-sec)]' : 'text-red-500 font-bold'}>{qLabel}</span>
              </div>
            ) : (
              <div className="text-[10px] text-[var(--text-sec)] mt-0.5 text-center">{g.note ?? '—'}</div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// League ranks card and the pregame show
// ---------------------------------------------------------------------------

export function ordinalRank(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

/** One category of the ranks card: where each side stands (1 = best) and the number behind it. */
export interface MatchupRankRow {
  key: string;
  label: string;
  away: { rank: number; text: string };
  home: { rank: number; text: string };
}

/**
 * Compact pre-game card showing where both teams rank in a few key categories (points a game, passing and
 * rushing yards a game, points allowed). Each game works the ranks out from its own standings and stats.
 */
export function MatchupRanksCard({ awayAbbr, homeAbbr, rows, teamCount, title = 'League Ranks' }: {
  awayAbbr: string;
  homeAbbr: string;
  rows: MatchupRankRow[];
  /** How many teams are ranked: the top third reads green, the bottom third red */
  teamCount: number;
  title?: string;
}) {
  const rankColor = (rank: number) => {
    const third = teamCount / 3;
    if (rank <= third) return 'text-green-600';
    if (rank > teamCount - third) return 'text-red-500';
    return 'text-[var(--text)]';
  };
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3">
      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-sec)] text-center mb-2">
        {title}
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-3 gap-y-1">
        <div className="text-xs font-bold text-[var(--text)] text-left truncate">{awayAbbr}</div>
        <div />
        <div className="text-xs font-bold text-[var(--text)] text-right truncate">{homeAbbr}</div>
        {rows.map(m => (
          <Fragment key={m.key}>
            <div className="flex items-baseline justify-start gap-1.5 text-xs">
              <span className={`tabular-nums font-bold ${rankColor(m.away.rank)}`}>{ordinalRank(m.away.rank)}</span>
              <span className="tabular-nums text-[var(--text-sec)]">{m.away.text}</span>
            </div>
            <div className="text-[10px] text-[var(--text-sec)] whitespace-nowrap text-center px-1">{m.label}</div>
            <div className="flex items-baseline justify-end gap-1.5 text-xs">
              <span className="tabular-nums text-[var(--text-sec)]">{m.home.text}</span>
              <span className={`tabular-nums font-bold ${rankColor(m.home.rank)}`}>{ordinalRank(m.home.rank)}</span>
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/**
 * Pregame Show: Marcus and Tony preview the matchup before kickoff. Wide layout (ranks and picks side by side)
 * with Kick Off pinned in the footer so it is reachable without scrolling the whole show. On phones it is a
 * full-width sheet docked to the bottom edge: a centred card there loses 32px of width to its own margins and
 * floats Kick Off away from the thumb. dvh, not vh, so the browser toolbar can't cover the footer.
 */
export function PregameShowModal({ show, ranks, upsell, autoOff, onToggleAutoOff, onClose }: {
  show: PregameShow;
  /** The ranks card, when there are games to rank by */
  ranks?: ReactNode;
  /** A strip between the picks and the booth (BS Football's Premium note) */
  upsell?: ReactNode;
  /** "Don't show automatically" is ticked */
  autoOff: boolean;
  onToggleAutoOff: () => void;
  /** Kick Off, or the ✕ */
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 sm:p-4">
      <div className="bg-[var(--surface)] border-t sm:border border-[var(--border)] rounded-t-2xl sm:rounded-2xl max-w-4xl w-full max-h-[92dvh] sm:max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between pl-4 pr-2 sm:px-5 py-2.5 sm:py-3 border-b border-[var(--border)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xl">🎙️</span>
            <div className="min-w-0">
              <h2 className="text-lg font-black leading-tight">Pregame Show</h2>
              <div className="text-xs text-[var(--text-sec)] truncate">{show.headline}</div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Skip pregame show"
            className="shrink-0 w-11 h-11 sm:w-auto sm:h-auto flex items-center justify-center text-[var(--text-sec)] hover:text-[var(--text)] text-xl leading-none"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3 sm:space-y-4">
          <div className="grid gap-2 sm:gap-3 md:grid-cols-2">
            {ranks}
            <div className="grid grid-cols-2 gap-2 content-start">
              {(['stats', 'hottake'] as const).map(k => {
                const c = PREGAME_HOSTS[k];
                const p = show.picks[k];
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

          {upsell}

          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">In the Booth</div>
            </div>
            {show.exchanges.map((ex, i) => {
              const c = PREGAME_HOSTS[ex.speakerId];
              // A second line from the same speaker reads as one turn: no
              // repeated avatar and name, and it sits closer to the first.
              const sameSpeaker = i > 0 && show.exchanges[i - 1].speakerId === ex.speakerId;
              return (
                <div key={`${show.source}-${i}`} className={`flex gap-2.5 ${i === 0 ? '' : sameSpeaker ? 'mt-1.5' : 'mt-3'}`}>
                  <span className={`text-lg shrink-0 leading-none mt-0.5 ${sameSpeaker ? 'invisible' : ''}`} aria-hidden={sameSpeaker || undefined}>{c.avatar}</span>
                  <div className="min-w-0">
                    {!sameSpeaker && (
                      <div className={`text-xs font-bold ${ex.speakerId === 'stats' ? 'text-blue-500' : 'text-red-500'}`}>{c.name}</div>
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
            <input type="checkbox" checked={autoOff} onChange={onToggleAutoOff} />
            Don&apos;t show automatically
          </label>
          <button
            onClick={onClose}
            className="order-1 sm:order-2 sm:ml-auto w-full sm:w-auto sm:px-10 py-3 sm:py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 transition-all"
          >
            🏈 Kick Off
          </button>
        </div>
      </div>
    </div>
  );
}
