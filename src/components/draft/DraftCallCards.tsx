'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { trackEvent } from '@bs/core/analytics/track';
import { pricingHref } from '@bs/core/analytics/paywall';
import { useSubscription } from '@/components/providers/SubscriptionProvider';
import { GmCallPanel, gmPersonaFor } from '@/components/game/GmCallPanel';
import { TradePickModal } from '@/components/draft/TradePickModal';
import { TradeValueBar } from '@/components/trades/TradeValueBar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { draftCallOffer, generateDraftDayCalls, type DraftCall } from '@/lib/engine/draftCalls';
import { playSting } from '@/lib/engine/momentSounds';
import { pickTradeValue, useGameStore } from '@/lib/engine/store';
import type { TradeOffer } from '@/lib/engine/tradeEvaluator';
import { gameWeekKey, isTeamCoolingOff } from '@/lib/gmCall/callLocal';
import type { DraftPick } from '@/types';

/**
 * Draft-Day Calls: teams that want to trade up into the user's pick.
 *
 * Everyone sees the call ring and can take the written offer under it.
 * Answering the phone is Premium, so for a free player Answer opens the
 * upgrade prompt. The call strip only shows while GM calls are switched on
 * (the server says so), so nobody is sold a call that can't connect.
 */

const FIRST_RING_MS = 500;
const NEXT_RING_MS = 1600;

/** Calls that already rang in this tab, so coming back to the page doesn't ring again. */
const rang = new Set<string>();

type CallGate = 'premium' | 'daily_limit' | 'phones_busy' | 'cooloff' | 'unavailable';
const GATE_TEXT: Record<Exclude<CallGate, 'premium'>, string> = {
  daily_limit: "You've made today's GM calls. The written offer below still stands.",
  phones_busy: 'The phones are busy. The written offer below still stands.',
  cooloff: "This GM hung up on you and won't talk again during this draft.",
  unavailable: "The call can't connect right now. The written offer below still stands.",
};

interface Props {
  /** 1-based place on the user's draft board, 0 if not on it. */
  boardRankOf: (playerId: string) => number;
  onPlayerClick: (playerId: string) => void;
  onSimToMyPick: () => void;
  simBusy: boolean;
}

export function DraftCallCards({ boardRankOf, onPlayerClick, onSimToMyPick, simBusy }: Props) {
  const {
    teams, players, userTeamId, season, phase, week, freeAgents, draftOrder, draftPickOrder,
    currentDraftYear, draftResults, champions, draftCallLog, logDraftCalls, declineDraftCall, acceptDraftCall,
  } = useGameStore();
  const soundOn = useGameStore(s => s.leagueSettings?.celebrationSound !== false);
  const { hasFeature } = useSubscription();
  const tier: 'free' | 'premium' = hasFeature('ai_commentary') ? 'premium' : 'free';

  const allCalls = useMemo(
    () => generateDraftDayCalls({
      teams, players, userTeamId, season, phase, freeAgents, draftOrder, draftPickOrder, currentDraftYear, draftResults, champions,
    }),
    [teams, players, userTeamId, season, phase, freeAgents, draftOrder, draftPickOrder, currentDraftYear, draftResults, champions],
  );
  const calls = allCalls.filter(c => !draftCallLog?.some(e => e.id === c.id && e.declined));
  const round = draftPickOrder && teams.length ? Math.ceil((draftPickOrder.length - draftOrder.length + 1) / teams.length) : 1;

  const [access, setAccess] = useState<{ enabled: boolean; eligible: boolean; reason?: string } | null>(null);
  const [, setRings] = useState(0); // re-render when the next call rings
  const [gate, setGate] = useState<{ callId: string; code: CallGate } | null>(null);
  const [error, setError] = useState<{ callId: string; reason: string } | null>(null);
  const [countering, setCountering] = useState<DraftCall | null>(null);
  const [onPhone, setOnPhone] = useState<DraftCall | null>(null);
  const [done, setDone] = useState<{ call: DraftCall; slot: number; picksLeft: number } | null>(null);

  const hasCalls = allCalls.length > 0;
  useEffect(() => {
    if (!hasCalls) return;
    let cancelled = false;
    fetch('/api/gm-call/session')
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (!cancelled && j && typeof j.enabled === 'boolean') setAccess(j); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [hasCalls, onPhone]);

  // Ring the calls in one at a time.
  const nextToRing = calls.find(c => !rang.has(c.id));
  const ringKey = nextToRing?.id;
  const anyRang = calls.some(c => rang.has(c.id));
  useEffect(() => {
    if (!nextToRing) return;
    const t = setTimeout(() => {
      rang.add(nextToRing.id);
      logDraftCalls([nextToRing]);
      if (soundOn) playSting('ring');
      trackEvent('draft_call_shown', { tier, round, reason: nextToRing.reason, valueRatio: Math.round(nextToRing.valueRatio * 100) / 100 });
      setRings(n => n + 1);
    }, anyRang ? NEXT_RING_MS : FIRST_RING_MS);
    return () => clearTimeout(t);
    // Keyed by call id: the call object is rebuilt whenever the league changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ringKey]);

  const team = (id: string) => teams.find(t => t.id === id);
  const prospect = (id: string) => players.find(p => p.id === id);
  const picksById = new Map(teams.flatMap(t => t.draftPicks.map(pk => [pk.id, pk] as const)));
  const slotOf = (pickId: string) => (draftPickOrder?.indexOf(pickId) ?? -1) + 1;
  const pickLabel = (pk: DraftPick) => (slotOf(pk.id) ? `Round ${pk.round}, #${slotOf(pk.id)}` : `${pk.year} Round ${pk.round}`);
  const weekKey = gameWeekKey(season, phase, week);

  /** Runs the deal and, when it goes through, reports what the caller did with the pick. */
  function deal(call: DraftCall, terms?: TradeOffer) {
    const slot = slotOf(call.take.pickIds[0]);
    const result = acceptDraftCall(call, terms);
    if (result.success) setDone({ call, slot, picksLeft: useGameStore.getState().draftOrder.length });
    return result;
  }

  function accept(call: DraftCall) {
    const result = deal(call);
    if (result.success) trackEvent('draft_call_accepted', { tier, round, reason: call.reason });
    else setError({ callId: call.id, reason: result.reason ?? 'The trade could not be made.' });
  }

  function answer(call: DraftCall) {
    const block = (code: CallGate) => {
      setGate({ callId: call.id, code });
      trackEvent(code === 'premium' ? 'draft_call_upsell_shown' : 'draft_call_gate', { tier, round, reason: code });
    };
    const reason = access?.eligible ? null : access?.reason;
    if (reason === 'premium_required' || reason === 'sign_in') return block('premium');
    if (reason === 'daily_limit' || reason === 'phones_busy') return block(reason);
    if (reason || !access) return block('unavailable');
    if (isTeamCoolingOff(call.fromTeamId, weekKey)) return block('cooloff');
    setGate(null);
    trackEvent('draft_call_voice_started', { tier, round, reason: call.reason });
    setOnPhone(call);
  }

  const visible = calls.filter(c => rang.has(c.id));
  const doneTeam = done && team(done.call.fromTeamId);
  const doneTarget = done && prospect(done.call.targetProspectId);
  const tookTarget = !!doneTarget && doneTarget.teamId === done?.call.fromTeamId;
  const nextUserPick = draftOrder.indexOf(userTeamId);
  const showDone = !!done && !!doneTeam && draftOrder.length >= done.picksLeft;

  return (
    <>
      {showDone && (
        <div role="status" className="mt-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 sm:mt-0 sm:rounded-none sm:border-y-0 sm:border-[var(--border)] sm:px-5 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
          <p className="min-w-0 flex-1 text-sm text-green-800">
            <span className="font-bold">Trade done.</span>{' '}
            {tookTarget
              ? `${doneTeam.city} moved up to #${done.slot} and took ${doneTarget.position} ${doneTarget.firstName} ${doneTarget.lastName}.`
              : `${doneTeam.city} and you have a deal.`}
            {nextUserPick >= 0 && draftPickOrder && ` You pick next at #${draftPickOrder.length - draftOrder.length + nextUserPick + 1}.`}
          </p>
          {nextUserPick > 0 && (
            <Button size="sm" onClick={onSimToMyPick} disabled={simBusy} className="min-h-10 shrink-0">Sim to My Pick</Button>
          )}
        </div>
      )}

      {visible.length > 0 && (
        <div className="border-x border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
          <div className={`grid gap-3 ${visible.length > 1 ? 'lg:grid-cols-2' : ''}`}>
            {visible.map((call, i) => {
              const from = team(call.fromTeamId);
              const target = prospect(call.targetProspectId);
              const gm = gmPersonaFor(useGameStore.getState(), call.fromTeamId);
              const give = call.give.pickIds.map(id => picksById.get(id)).filter((pk): pk is DraftPick => !!pk);
              const take = call.take.pickIds.map(id => picksById.get(id)).filter((pk): pk is DraftPick => !!pk);
              if (!from || !target) return null;
              const worth = (pks: DraftPick[]) => pks.reduce((s, pk) => s + pickTradeValue(pk, teams, draftPickOrder), 0);
              const rank = boardRankOf(target.id);
              return (
                <section
                  key={call.id}
                  aria-label={`Trade offer from ${from.city} ${from.name}`}
                  className="call-card-in rounded-xl border border-green-600 bg-[var(--surface)] p-3 sm:p-4"
                >
                  {access?.enabled && gm && (
                    <div className="mb-3">
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-600 text-white" aria-hidden>
                            {i === 0 && <span className="absolute inset-0 rounded-full bg-green-500 opacity-60 animate-ping motion-reduce:hidden" />}
                            <svg viewBox="0 0 24 24" className="relative h-4 w-4 fill-current"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-bold leading-tight text-green-800">Incoming call</div>
                            <div className="text-xs text-green-800/80">{gm.name}, {from.abbreviation} GM, wants your pick</div>
                          </div>
                        </div>
                        <button
                          onClick={() => answer(call)}
                          className="min-h-11 shrink-0 rounded-lg bg-green-600 px-4 text-sm font-bold text-white hover:bg-green-700"
                        >
                          Answer
                        </button>
                      </div>
                      {gate?.callId === call.id && (gate.code === 'premium' ? (
                        <div role="status" className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3">
                          <div className="text-xs text-blue-800">
                            <div className="text-sm font-bold">Upgrade to take the call</div>
                            With Premium you talk to the GM out loud and haggle for a better deal.
                          </div>
                          <Link
                            href={pricingHref('draft_gm_call')}
                            onClick={() => trackEvent('draft_call_upsell_click', { tier, round })}
                            className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700"
                          >
                            See Premium
                          </Link>
                        </div>
                      ) : (
                        <p role="status" className="mt-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">{GATE_TEXT[gate.code]}</p>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2.5">
                    <TeamLogo abbreviation={from.abbreviation} primaryColor={from.primaryColor} secondaryColor={from.secondaryColor} logoUrl={from.logoUrl} size="sm" />
                    <div className="min-w-0">
                      <div className="font-bold leading-tight">{from.city} {from.name}</div>
                      <div className="text-xs text-[var(--text-sec)]">Trade offer for #{slotOf(call.take.pickIds[0])}</div>
                    </div>
                  </div>

                  <button
                    onClick={() => onPlayerClick(target.id)}
                    className="mt-3 flex min-h-11 w-full items-center gap-2.5 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-left hover:bg-[var(--border)]"
                  >
                    <Badge size="sm">{target.position}</Badge>
                    <span className="min-w-0">
                      <span className="block text-sm font-bold leading-tight">{target.firstName} {target.lastName}</span>
                      <span className="block text-xs text-[var(--text-sec)]">The player they want{rank > 0 && `, #${rank} on your board`}</span>
                    </span>
                  </button>

                  <p className="mt-3 text-sm italic text-[var(--text-sec)]">“{call.pitch}”</p>

                  <div className="mt-3 grid grid-cols-2 gap-4">
                    {([['You Receive', 'text-green-600', give], ['You Send', 'text-red-600', take]] as const).map(([title, color, picks]) => (
                      <div key={title}>
                        <div className={`mb-1.5 text-xs font-bold ${color}`}>{title}</div>
                        {picks.map(pk => (
                          <div key={pk.id} className="mb-1 flex items-center gap-2 text-sm">
                            <Badge size="sm" variant="default">Pick</Badge>
                            <span>{pickLabel(pk)}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                  <TradeValueBar userReceiveValue={worth(give)} userSendValue={worth(take)} />

                  {error?.callId === call.id && <p role="alert" className="mt-2 text-sm text-red-600">{error.reason}</p>}
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" className="min-h-11 sm:min-h-9" onClick={() => accept(call)}>Accept Trade</Button>
                    <Button size="sm" className="min-h-11 sm:min-h-9" variant="secondary" onClick={() => { setCountering(call); trackEvent('draft_call_countered', { tier, round, reason: call.reason }); }}>Counter</Button>
                    <Button size="sm" className="min-h-11 sm:min-h-9" variant="ghost" onClick={() => { declineDraftCall(call.id); trackEvent('draft_call_declined', { tier, round, reason: call.reason }); }}>Decline</Button>
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {countering && (
        <TradePickModal
          draftCall={countering}
          onCallTraded={() => setDone({
            call: countering, slot: slotOf(countering.take.pickIds[0]), picksLeft: useGameStore.getState().draftOrder.length,
          })}
          onClose={() => setCountering(null)}
          currentPickTeamId={draftOrder[0]}
          currentOverallPick={slotOf(countering.take.pickIds[0])}
          currentRound={Math.ceil(slotOf(countering.take.pickIds[0]) / Math.max(1, teams.length))}
          currentPickInRound={((slotOf(countering.take.pickIds[0]) - 1) % Math.max(1, teams.length)) + 1}
        />
      )}

      {onPhone && (
        <GmCallPanel
          key={onPhone.id}
          counterpartTeamId={onPhone.fromTeamId}
          openingOffer={draftCallOffer(onPhone)}
          direction="incoming"
          tier={tier}
          weekKey={weekKey}
          onConfirmTrade={(offer) => deal(onPhone, offer)}
          onClose={() => setOnPhone(null)}
        />
      )}
    </>
  );
}
