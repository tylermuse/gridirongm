'use client';

import { Fragment, useState } from 'react';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { PlayerName, usePlayerModal } from '@/components/modals/PlayerModalProvider';
import { Chip } from '@/components/ui/Chip';
import { Button } from '@/components/ui/Button';
import { ratingChipClass } from '@/lib/ui/ratingColor';
import { acceptanceProbability, bestCompetingOffer, rosterCount, getMaxRoster, type FreeAgentInfo } from '@/lib/freeAgency';
import type { BasketballLeagueState } from '@/lib/persistence/db';
import type { BasketballPosition, BasketballTeam } from '@bs/sport-basketball';
import { careerPerGameLine } from '@/lib/stats/statLine';
import { SuitorIntel } from './SuitorIntel';
import { avatarPhoto } from '@/lib/portraits/portraitPool';

/**
 * Sortable free-agent table with an expandable intel panel (parity with
 * football's FA table + FAEvaluationPanel). All intel is derived from existing
 * engine calls — acceptance %, competing interest, Bird rights, market vs ask.
 * Row click expands the intel; the name/avatar open the shared player card
 * (stats + ratings), same as every other Hoops player list.
 *
 * The expand chevron lives inside the name cell, so the sticky first column
 * (phones/tablets) pins the player's name, not a bare chevron. The table owns
 * its scroll box (both axes) so the header row stays pinned while scrolling.
 */

type SortKey = 'name' | 'pos' | 'ovr' | 'pot' | 'age' | 'ppg' | 'ask';

const POS_ORDER: Record<BasketballPosition, number> = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };

function money(n: number): string {
  const s = n < 0 ? '-' : '';
  const a = Math.abs(n);
  return a >= 1_000_000 ? `${s}$${(a / 1_000_000).toFixed(1)}M` : `${s}$${Math.round(a / 1000)}K`;
}
function lastLine(f: FreeAgentInfo): { ppg: number; text: string } {
  const log = f.player.sportData.seasonLog;
  const last = log && log.length ? log[log.length - 1] : null;
  // BUG-34: append a games-played suffix so the user can read whether a
  // line is off a real workload or a tiny sample (the FA pool routinely
  // mixes both — vet starters and one-game cup-of-coffee deals).
  if (last && last.gamesPlayed) return { ppg: last.ppg, text: `${last.ppg}/${last.rpg}/${last.apg} · ${last.gamesPlayed} GP` };
  // Fallback: career per-game (BUG-27). Free agents who sat unsigned all year —
  // or imported vets with no in-sim logged season — still show real production
  // from their career totals instead of a bare "—".
  const career = careerPerGameLine(f.player);
  if (career) {
    const cs = f.player.careerStats;
    return { ppg: career.ppg, text: `${career.text} · ${cs?.gamesPlayed ?? 0} GP` };
  }
  return { ppg: 0, text: '—' };
}

type FaRec = 'Priority Target' | 'Solid Add' | 'Depth Option' | 'Stretch';
const REC_EMOJI: Record<FaRec, string> = { 'Priority Target': '🎯', 'Solid Add': '✅', 'Depth Option': '📋', 'Stretch': '🤔' };
/** Front-office read on a free agent — the Fit column and the intel panel's
 *  badge share this, so they always agree. */
function faRec(info: FreeAgentInfo, budget: number): FaRec {
  const ovr = info.player.ratings.overall;
  return ovr >= 78 ? 'Priority Target' : ovr >= 70 ? 'Solid Add' : info.marketSalary <= budget ? 'Depth Option' : 'Stretch';
}

export function FreeAgentTable({
  league, pool, room, budget, appeal, selectedId, onSelect, showActions = true, priceDecay = 1,
}: {
  league: BasketballLeagueState;
  pool: FreeAgentInfo[];
  room: number;
  /** Max the team can spend on one signing (cap room or an exception). */
  budget: number;
  /** Team appeal 0..1 (drives acceptance odds). */
  appeal: number;
  selectedId: string | null;
  onSelect: (f: FreeAgentInfo) => void;
  /** False for spectators (no user team) — hides the Offer column. */
  showActions?: boolean;
  /** Current FA price multiplier (1 = full market). Below 1 the Ask column
   *  flags the discount with an amber ↓. */
  priceDecay?: number;
}) {
  const [sortKey, setSortKey] = useState<SortKey>('ovr');
  const [dir, setDir] = useState<1 | -1>(-1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const openPlayer = usePlayerModal();
  const teamById = new Map((league.teams as BasketballTeam[]).map(t => [t.id as string, t]));
  const decayed = priceDecay < 1;
  const colCount = showActions ? 9 : 7;

  const rows = [...pool].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'name':
        cmp = a.player.lastName.localeCompare(b.player.lastName) || a.player.firstName.localeCompare(b.player.firstName);
        break;
      case 'pos':
        cmp = (POS_ORDER[a.player.sportData.position] ?? 9) - (POS_ORDER[b.player.sportData.position] ?? 9);
        break;
      case 'ovr': cmp = a.player.ratings.overall - b.player.ratings.overall; break;
      case 'pot': cmp = a.player.development.potential - b.player.development.potential; break;
      case 'age': cmp = a.player.age - b.player.age; break;
      case 'ppg': cmp = lastLine(a).ppg - lastLine(b).ppg; break;
      default: cmp = a.marketSalary * a.desiredYears - b.marketSalary * b.desiredYears;
    }
    // Ties (same position, same age, …) fall back to best-first.
    return cmp * dir || b.player.ratings.overall - a.player.ratings.overall;
  });

  function sort(k: SortKey) {
    if (k === sortKey) setDir(d => (d === 1 ? -1 : 1));
    // Name, position and age read best ascending first.
    else { setSortKey(k); setDir(k === 'age' || k === 'name' || k === 'pos' ? 1 : -1); }
  }
  const th = (k: SortKey, label: string, cls = '') => (
    <th
      onClick={() => sort(k)}
      aria-sort={k === sortKey ? (dir === 1 ? 'ascending' : 'descending') : undefined}
      className={`py-2 cursor-pointer hover:text-[var(--text)] select-none transition-colors ${cls}`}
    >
      {label}{k === sortKey ? (dir === 1 ? ' ↑' : ' ↓') : ''}
    </th>
  );

  return (
    <div className="overflow-auto max-h-[70vh]">
      <table className={`w-full text-sm sticky-col ${showActions ? 'sticky-action' : ''}`}>
        <thead className="sticky top-0 z-[2] bg-[var(--surface)] text-[var(--text-sec)] text-[10px] uppercase tracking-wider shadow-[0_1px_0_var(--border)]">
          <tr>
            {th('name', 'Player', 'text-left pl-3')}
            {th('pos', 'Pos', 'text-center')}
            {/* MOBILE-1c: hide Age / POT / Last on phone (drop the densest
                columns to keep OVR + Ask + Action readable at 390px). Above the
                phone breakpoint (sm+) the stat line shows inline; on phone it's
                surfaced in the expanded intel panel instead. */}
            {th('age', 'Age', 'text-center hidden sm:table-cell')}
            {th('ovr', 'OVR', 'text-center')}
            {th('pot', 'POT', 'text-center hidden sm:table-cell')}
            {th('ppg', 'Last Season', 'text-left hidden md:table-cell')}
            {showActions && (
              <th className="text-center hidden sm:table-cell" title="Your front office's read: 🎯 Priority Target, ✅ Solid Add, 📋 Depth Option, 🤔 Stretch (over your signing budget). Expand a row for the full intel.">Fit <span className="inline-block w-3 h-3 text-[10px] rounded-full bg-[var(--surface-2)] text-[var(--text-sec)]">?</span></th>
            )}
            {th('ask', 'Market', `text-right ${showActions ? '' : 'pr-3'}`)}
            {showActions && <th className="text-right pr-3">Action</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(f => {
            const p = f.player;
            const last = f.lastTeamId ? teamById.get(f.lastTeamId) : null;
            const isSel = selectedId === p.id;
            const isOpen = expanded === p.id;
            const ll = lastLine(f);
            return (
              <Fragment key={p.id}>
                <tr
                  onClick={() => setExpanded(isOpen ? null : p.id)}
                  aria-expanded={isOpen}
                  className="border-t cursor-pointer hover:bg-[var(--surface-2)] transition-colors"
                  style={{ borderColor: 'var(--border)', background: isSel ? 'color-mix(in srgb, var(--accent) 10%, transparent)' : undefined }}
                >
                  <td className="py-2 pl-2 pr-2">
                    {/* Width cap lives on the div — table cells ignore max-width. */}
                    <div className="flex items-center gap-2 min-w-0 max-w-[12rem] sm:max-w-none">
                      <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden className={`shrink-0 ${isOpen ? 'rotate-90' : ''}`} style={{ transition: 'transform .15s', opacity: 0.5 }}><path d="M3 1l4 4-4 4" stroke="currentColor" fill="none" strokeWidth="1.5" /></svg>
                      <button type="button" onClick={e => { e.stopPropagation(); openPlayer(p.id); }} className="shrink-0" aria-label={`View ${p.firstName} ${p.lastName}`}>
                        <PlayerAvatar firstName={p.firstName} lastName={p.lastName} primaryColor={last?.primaryColor ?? '#555'} secondaryColor={last?.secondaryColor ?? '#fff'} photoUrl={avatarPhoto(p)} size="sm" />
                      </button>
                      {/* PlayerName stops propagation, so opening the card
                          doesn't also toggle the row. */}
                      <PlayerName
                        playerId={p.id}
                        firstName={p.firstName}
                        lastName={p.lastName}
                        className="font-semibold truncate min-w-0 hover:text-[var(--accent)] transition-colors"
                      />
                      <BirdChip tier={f.birdRights} />
                    </div>
                  </td>
                  <td className="text-center"><Chip>{p.sportData.position}</Chip></td>
                  <td className="text-center tabular-nums text-[var(--text-sec)] hidden sm:table-cell">{p.age}</td>
                  <td className="text-center">
                    <span className={`font-black text-sm px-1.5 py-0.5 rounded tabular-nums ${ratingChipClass(p.ratings.overall)}`}>{p.ratings.overall}</span>
                  </td>
                  <td className="text-center tabular-nums text-[var(--text-sec)] hidden sm:table-cell">{p.development.potential}</td>
                  <td className="text-left text-xs tabular-nums text-[var(--text-sec)] hidden md:table-cell whitespace-nowrap">{ll.text}</td>
                  {showActions && (
                    <td className="text-center hidden sm:table-cell">
                      <span role="img" className="cursor-help" aria-label={`Fit: ${faRec(f, budget)}`} title={faRec(f, budget)}>{REC_EMOJI[faRec(f, budget)]}</span>
                    </td>
                  )}
                  <td className={`text-right tabular-nums whitespace-nowrap ${showActions ? '' : 'pr-3'}`}>
                    {money(f.marketSalary)}<span className="hidden sm:inline">/yr</span>
                    {decayed && (
                      <span className="text-[10px] text-amber-600 ml-1" title={`Prices at ${Math.round(priceDecay * 100)}% of market`}>↓</span>
                    )}
                  </td>
                  {showActions && (
                    <td className="text-right pr-3">
                      {/* Only the button is shielded from the row's expand
                          click; the rest of the cell still toggles the row.
                          MOBILE-5: bs-touch-target bumps to 44px on touch. */}
                      <span className="inline-flex" onClick={e => e.stopPropagation()}>
                        <Button size="sm" className="bs-touch-target" onClick={() => onSelect(f)}>
                          Negotiate
                        </Button>
                      </span>
                    </td>
                  )}
                </tr>
                {isOpen && (
                  <tr style={{ background: 'color-mix(in srgb, var(--surface-2) 50%, transparent)' }}>
                    <td colSpan={colCount} className="px-4 py-3">
                      <FaIntel league={league} info={f} room={room} budget={budget} appeal={appeal} teamById={teamById} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FaIntel({ league, info, room, budget, appeal, teamById }: { league: BasketballLeagueState; info: FreeAgentInfo; room: number; budget: number; appeal: number; teamById: Map<string, BasketballTeam> }) {
  const ll = lastLine(info);
  const offer = { years: info.desiredYears, salaryPerYear: info.marketSalary };
  const competing = bestCompetingOffer(league, info);
  const accept = Math.round(acceptanceProbability(info, offer, competing?.total ?? 0, appeal) * 100);
  const total = info.marketSalary * info.desiredYears;
  // Signable if the ask fits cap room OR an exception/minimum (over-cap teams can
  // always add minimum deals with an open spot — BUG-17).
  const affordable = info.marketSalary <= budget;
  // Over the cap, but signable to a vet minimum because a roster spot is open and
  // nobody else is bidding — regardless of his market value (BUG-30).
  const openSpot = league.userTeamId ? rosterCount(league, league.userTeamId) < getMaxRoster(league) : false;
  const minDeal = room <= 0 && openSpot && !competing;
  const compTeam = competing ? teamById.get(competing.teamId) : null;
  const rec = faRec(info, budget);
  const recColor = rec === 'Priority Target' ? '#10b981' : rec === 'Stretch' ? '#d97706' : 'var(--accent-alt)';
  const openPlayer = usePlayerModal();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-black px-2 py-0.5 rounded" style={{ background: `color-mix(in srgb, ${recColor} 16%, transparent)`, color: recColor }}>{REC_EMOJI[rec]} {rec}</span>
        {minDeal && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ background: 'color-mix(in srgb, #10b981 16%, transparent)', color: '#059669' }} title="Over the cap, but a roster spot is open — you can still sign him to a minimum deal.">available at vet minimum</span>}
        <span className="text-xs text-[var(--text-sec)]">{info.player.sportData.position} · {info.player.ratings.overall} OVR · {info.player.development.potential} POT · age {info.player.age}</span>
      </div>
      {/* Last-season production — always shown here, so phone users (who don't
          get the inline "Last" column) still see the box line. */}
      <div className="text-xs">
        <L>Last season</L>
        <span className="font-bold tabular-nums">{ll.text}</span>
        <span className="text-[var(--text-sec)]"> · pts / reb / ast</span>
        <button type="button" onClick={() => openPlayer(info.player.id)} className="ml-3 font-bold hover:underline" style={{ color: 'var(--accent)' }}>Full stats &amp; ratings →</button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div><L>Accepts at market</L><div className="font-bold tabular-nums" style={{ color: accept >= 60 ? '#10b981' : accept >= 35 ? '#d97706' : '#dc2626' }}>{accept}%</div></div>
        <div><L>Market ask</L><div className="font-bold tabular-nums">{money(info.marketSalary)}/yr · {info.desiredYears}y</div><div className="opacity-60">{money(total)} total</div></div>
        <div><L>Competition</L><div className="font-semibold">{compTeam ? `${compTeam.city} ~${money(competing!.total)}` : 'No competing interest'}</div></div>
        <div>
          <L>Bird rights</L>
          <div
            className="font-semibold capitalize"
            title={
              info.birdRights === 'none'
                ? 'No Bird rights: his former team has no cap exception to re-sign him, so he signs like any free agent.'
                : 'Bird rights let his former team exceed the salary cap to re-sign him (earned by 2-3 seasons on a roster). That team competes hard to keep him even when capped out.'
            }
          >
            {info.birdRights}{info.birdRights !== 'none' ? ' — former team can exceed cap to keep him' : ''}
          </div>
        </div>
      </div>
      <div className="text-xs italic text-[var(--text-sec)]">
        GM take: {accept >= 60 ? 'Should sign at market.' : accept >= 35 ? 'May need to beat the market or his ask.' : 'Will likely take a better offer elsewhere.'}{!affordable ? ' Over your cap room — clear space first.' : ''}
      </div>
      <SuitorIntel league={league} playerId={info.player.id} teamById={teamById} />
    </div>
  );
}

function L({ children }: { children: React.ReactNode }) {
  return <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-sec)]">{children}</div>;
}

function BirdChip({ tier }: { tier: FreeAgentInfo['birdRights'] }) {
  if (tier === 'none') return null;
  return <span className="text-[9px] font-bold px-1 rounded shrink-0" style={{ background: 'color-mix(in srgb, var(--accent-alt) 16%, transparent)', color: 'var(--accent-alt)' }}>🐦 {tier}</span>;
}
