// GM call engine (spec §5.2): persona, context packet, prompt, and scripted
// tool-call sequences against the session reducer. No model, no network.
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useGameStore } from '@/lib/engine/store';
import { evaluateTradeOffer, suggestCounter, type TradeOffer } from '@/lib/engine/tradeEvaluator';
import { buildGmPersona, leagueCoachNames, type GmPersona } from '@/lib/gmCall/persona';
import { buildCallContext, type CallContext } from '@/lib/gmCall/context';
import { buildGmInstructions } from '@/lib/gmCall/prompt';
import { GM_CALL_TOOLS } from '@/lib/gmCall/tools';
import { GM_VOICES, GM_VOICE_SPEED, OFF_TOPIC_STRIKE_LIMIT, spokenPosition } from '@/lib/gmCall/constants';
import {
  createCallSession, handleToolCall, confirmableOffer, recordTradeResult, endCallByClient, noteCallerTurn,
  offerKey, isOnTopic, seedOffer, counterAsk, type CallSession, type CounterAsk,
} from '@/lib/gmCall/session';
import type { Team } from '@/types';

const root = path.resolve(__dirname, '../../public');
const st = () => useGameStore.getState();
type GameState = ReturnType<typeof st>;

function seeded(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}

let base: GameState;
let ai: Team;
let ctx: CallContext;
let persona: GmPersona;

const offerArgs = (o: Partial<TradeOffer>) => JSON.stringify({
  send_player_ids: o.sendPlayerIds ?? [], send_pick_ids: o.sendPickIds ?? [],
  receive_player_ids: o.receivePlayerIds ?? [], receive_pick_ids: o.receivePickIds ?? [],
});

/** Runs a tool against the current store state and returns the new session and output. */
function call(session: CallSession, name: string, args: unknown = '{}', c: CallContext = ctx) {
  return handleToolCall(session, name, args, st(), c);
}

/** A player from the AI team the caller can get, and a package the AI accepts for him. */
function acceptedDeal(): TradeOffer {
  const target = ctx.ai.players[3];
  const pkg = suggestCounter(st(), { counterpartTeamId: ai.id, receivePlayerIds: [target.id], receivePickIds: [] })!;
  return { counterpartTeamId: ai.id, receivePlayerIds: [target.id], receivePickIds: [], ...pkg };
}

describe('GM call engine', () => {
  beforeAll(async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const file = path.join(root, String(url).replace(/^https?:\/\/[^/]+/, '').split('?')[0]);
      return new Response(fs.readFileSync(file, 'utf8'), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    vi.spyOn(Math, 'random').mockImplementation(seeded(20261206));
    await st().newLeague('', '/rosters/FBGM_NFL_Roster_2026_Updated.json', 'regular', true);
    vi.restoreAllMocks();
    // The roster file opens at the real current week, which can be past the trade deadline.
    useGameStore.setState({ userTeamId: st().teams[0].id, week: 1 });
    base = st();
    ai = base.teams[5];
    ctx = buildCallContext(base, ai.id)!;
    persona = buildGmPersona(ai, 'league-seed', { reservedNames: leagueCoachNames(base.teams) });
  }, 300_000);

  beforeEach(() => useGameStore.setState(base, true));

  describe('persona', () => {
    it('is the same GM every time for a team and league, and a different one elsewhere', () => {
      expect(buildGmPersona(ai, 'league-seed', { reservedNames: leagueCoachNames(base.teams) })).toEqual(persona);
      const names = new Set(base.teams.map(t => buildGmPersona(t, 'league-seed').name));
      expect(names.size).toBeGreaterThan(20);
    });

    it('is fictional: never a coach in the league, even when the first pick of name is one', () => {
      const coaches = new Set(leagueCoachNames(base.teams).map(n => n.toLowerCase()));
      for (const t of base.teams) expect(coaches.has(buildGmPersona(t, 's', { reservedNames: [...coaches] }).name.toLowerCase())).toBe(false);
      const first = buildGmPersona(ai, 'x').name;
      expect(buildGmPersona(ai, 'x', { reservedNames: [first] }).name).not.toBe(first);
    });

    it('takes its style from the team, with a voice the API offers', () => {
      const losing = { ...ai, record: { ...ai.record, wins: 1, losses: 9 } };
      expect(buildGmPersona(losing, 'k').archetype).toBe('rebuilding_realist');
      const winNowOwner = { ...ai, record: { ...ai.record, wins: 5, losses: 5 }, ownerPersonality: 'win-now' as const };
      expect(buildGmPersona(winNowOwner, 'k').archetype).toBe('impatient');
      for (const t of base.teams) expect(GM_VOICES).toContain(buildGmPersona(t, 'k').voice);
    });

    it('gives each GM a voice that goes with their first name, from the four natural ones', () => {
      const men = ['Walt', 'Dale', 'Marv', 'Glen', 'Russ', 'Hank', 'Lyle', 'Curt', 'Norm', 'Vern', 'Wade', 'Boyd'];
      const seen = new Set<string>();
      for (const seed of ['a', 'b', 'c']) {
        for (const t of base.teams) {
          const p = buildGmPersona(t, seed);
          seen.add(p.voice);
          expect(men.includes(p.name.split(' ')[0]) ? ['cedar', 'ash'] : ['marin', 'coral']).toContain(p.voice);
        }
      }
      expect([...seen].sort()).toEqual(['ash', 'cedar', 'coral', 'marin']);
    });
  });

  describe('context packet and prompt', () => {
    it('holds both teams\' players and unused picks, with no trade values', () => {
      expect(ctx.user.players.length).toBeGreaterThan(40);
      expect(ctx.ai.players.every(p => base.players.find(x => x.id === p.id)?.teamId === ai.id)).toBe(true);
      expect(ctx.ai.picks.length).toBeGreaterThan(0);
      expect(JSON.stringify(ctx)).not.toMatch(/"(value|points|tradeValue|offeredValue|ratio)"/i);
      expect(ctx.tradeWindow.open).toBe(true);
    });

    it('says when trades are closed', () => {
      const late = { ...base, week: (base.leagueSettings?.tradeDeadlineWeek ?? 9) + 2 };
      const closed = buildCallContext(late, ai.id)!;
      expect(closed.tradeWindow).toEqual({ open: false, reason: 'Trade deadline has passed' });
      expect(buildGmInstructions(persona, closed)).toContain('TRADES ARE CLOSED RIGHT NOW');
    });

    it('builds a prompt with the GM, the packet and the rules, and offers the four tools', () => {
      const deal = acceptedDeal();
      const prompt = buildGmInstructions(persona, ctx, deal);
      expect(prompt).toContain(persona.name);
      expect(prompt).toContain(ctx.ai.players[0].name);
      expect(prompt).toContain(`(id: ${ctx.user.players[0].id})`);
      expect(prompt).toContain('THE OFFER ON THE TABLE WHEN THE CALL STARTS');
      expect(prompt).toContain('end_call with reason off_topic');
      expect(prompt).toMatch(/never claim to be, imitate or sound like any real person/);
      expect(GM_CALL_TOOLS.map(t => t.name)).toEqual(['set_offer', 'get_counter', 'request_confirmation', 'end_call']);
    });

    it('tells the GM how to sound, and hands it no stock line to repeat', () => {
      const spoken = buildGmInstructions(persona, ctx, acceptedDeal());
      expect(spoken).toContain('HOW YOU TALK:');
      expect(spoken).toContain(`WHO YOU ARE: ${persona.style}`);
      expect(spoken).toContain('never use the same opener, acknowledgment or phrasing twice');
      // The old prompt's sample lines came back word for word on every offer.
      expect(spoken).not.toMatch(/Hang on\.|Let me look\.|Jake Ferguson/);
      // A long "let me look" line delays the verdict (measured 2026-12-28: 5-6 s against 3.7-4.7 s).
      expect(spoken).toContain('two to five words and NO MORE');
    });

    it('gives the GM nothing abbreviated to read aloud, and asks for a quick pace', () => {
      const spoken = buildGmInstructions(persona, ctx, acceptedDeal());
      const notes = spoken.slice(spoken.indexOf('YOUR TEAM:'), spoken.indexOf('HOW THIS CALL WORKS')).replace(/\(id: [^)]*\)/g, '');
      // Tyler heard "R B" on a call: positions, ratings, money and contract years are all written as said.
      expect(notes).not.toMatch(/\b(QB|RB|WR|TE|OL|DL|LB|CB|OVR|yrs?)\b/);
      expect(notes).not.toMatch(/\$|\d-\d/);
      expect(notes).toMatch(/, (quarterback|running back|wide receiver|tight end|offensive lineman), age \d+, \d+ overall, [\d.]+ million dollars a year/);
      expect(spoken).toContain('NEVER say an abbreviation');
      expect(spoken).toContain('PACE: talk fast');
      expect(GM_VOICE_SPEED).toBeGreaterThan(1);
      const typed = buildGmInstructions(persona, ctx, acceptedDeal(), 'outgoing', 'text');
      expect(typed).toContain('HOW YOU WRITE:');
      expect(typed).not.toContain('HOW YOU TALK:');
      expect(typed).toContain('trading messages with another GM');
    });
  });

  describe('tool calls', () => {
    it('an accepted offer can be confirmed, and the confirmed trade goes through executeTrade', () => {
      const deal = acceptedDeal();
      let s = createCallSession(persona, ai.id);
      let r = call(s, 'set_offer', offerArgs(deal));
      expect(r.output.verdict).toBe('accept');
      s = r.session;
      expect(confirmableOffer(s)).toBeNull(); // nothing on screen until the GM asks
      r = call(s, 'request_confirmation');
      expect(r.output).toEqual({ result: 'shown' });
      s = r.session;
      const toRun = confirmableOffer(s)!;
      expect(offerKey(toRun)).toBe(offerKey(deal));
      const result = st().executeTrade(toRun.sendPlayerIds, toRun.sendPickIds, toRun.receivePlayerIds, toRun.receivePickIds, toRun.counterpartTeamId);
      expect(result).toEqual({ success: true });
      s = recordTradeResult(s, true);
      r = call(s, 'end_call', { reason: 'deal_done' });
      expect(r.session.outcome).toBe('deal');
    });

    it('incoming call: the GM\'s own offer is on the table from the start, and "yes, as is" goes to Confirm', () => {
      const deal = acceptedDeal();
      const fresh = createCallSession(persona, ai.id);
      const s = seedOffer(fresh, deal, st());
      expect(s.currentOffer).toEqual(deal);
      expect(s.lastVerdict).toBe('accept');
      expect(s.offersMade).toBe(0);
      expect(s.patience).toBe(fresh.patience);
      const r = call(s, 'request_confirmation');
      expect(r.output).toEqual({ result: 'shown' });
      expect(offerKey(confirmableOffer(r.session)!)).toBe(offerKey(deal));
      // A lowball seeded offer is on the table but not confirmable.
      const low = seedOffer(fresh, { ...deal, sendPlayerIds: [], sendPickIds: [] }, st());
      expect(low.acceptedOfferKey).toBeNull();
      expect(call(low, 'request_confirmation').output).toEqual({ result: 'not_agreed' });
    });

    it('incoming call: the GM stands by their own offer even where it overpays', () => {
      // An offer 10-25% in the caller's favor: the engine would turn it down from the caller.
      const value = (o: TradeOffer) => evaluateTradeOffer(st(), o);
      const send = ctx.user.picks.map(p => p.id);
      let own: TradeOffer | null = null;
      for (const s1 of send) for (const r1 of ctx.ai.picks.map(p => p.id)) {
        const o = { counterpartTeamId: ai.id, sendPlayerIds: [], sendPickIds: [s1], receivePlayerIds: [], receivePickIds: [r1] };
        const ev = value(o);
        if (ev.blocker === 'value' && ev.ratio >= 0.8 && ev.ratio < 0.94) own ??= o;
      }
      expect(own).not.toBeNull();
      const seeded = seedOffer(createCallSession(persona, ai.id), own!, st());
      expect(seeded.lastVerdict).toBe('accept');
      expect(call(seeded, 'request_confirmation').output).toEqual({ result: 'shown' });
      // Saying it back through set_offer changes nothing.
      const args = { send_pick_ids: own!.sendPickIds, receive_pick_ids: own!.receivePickIds };
      expect(call(seeded, 'set_offer', args).output.verdict).toBe('accept');
      // The same terms proposed by the caller on an ordinary call are still refused.
      expect(call(createCallSession(persona, ai.id), 'set_offer', args).output.verdict).not.toBe('accept');
    });

    it('incoming call: the prompt has the GM pitch their proposal instead of answering a call', () => {
      const deal = acceptedDeal();
      const text = buildGmInstructions(persona, ctx, deal, 'incoming');
      expect(text).toContain('You called the general manager of the');
      expect(text).toContain('YOUR PROPOSAL, ALREADY ON THE TABLE');
      expect(text).toContain('pitch your proposal');
      expect(text).not.toContain('They called to talk about a trade with you.');
      const outgoing = buildGmInstructions(persona, ctx, deal);
      expect(outgoing).toContain('They called to talk about a trade with you.');
      expect(outgoing).toContain('THE OFFER ON THE TABLE WHEN THE CALL STARTS');
    });

    /** A GM who will not hang up over one bad offer, whichever GM the roster file deals us. */
    const patientSession = () => ({ ...createCallSession(persona, ai.id), patience: 1000 });

    it('a changed offer withdraws the acceptance and the Confirm card', () => {
      const deal = acceptedDeal();
      let s = call(patientSession(), 'set_offer', offerArgs(deal)).session;
      s = call(s, 'request_confirmation').session;
      expect(confirmableOffer(s)).not.toBeNull();
      // The caller asks for one more player: a new offer, judged afresh.
      const more = { ...deal, receivePlayerIds: [...deal.receivePlayerIds, ctx.ai.players[0].id] };
      const r = call(s, 'set_offer', offerArgs(more));
      expect(r.output.verdict).not.toBe('accept');
      expect(confirmableOffer(r.session)).toBeNull();
      expect(call(r.session, 'request_confirmation').output).toEqual({ result: 'not_agreed' });
    });

    it('request_confirmation without an accept returns not_agreed', () => {
      const s = patientSession();
      expect(call(s, 'request_confirmation').output).toEqual({ result: 'not_agreed' });
      const lowball = call(s, 'set_offer', offerArgs({ receivePlayerIds: [ctx.ai.players[0].id] })).session;
      expect(call(lowball, 'request_confirmation').output).toEqual({ result: 'not_agreed' });
    });

    it('rejects unknown and wrong-side ids by name and leaves the offer alone', () => {
      const s = createCallSession(persona, ai.id);
      const theirs = ctx.ai.players[0];
      const r = call(s, 'set_offer', offerArgs({ sendPlayerIds: [theirs.id, 'made-up'], receivePlayerIds: [ctx.ai.players[1].id] }));
      expect(r.output.error).toBe('unknown_ids');
      expect(r.output.rejected).toEqual([
        { id: theirs.id, problem: `${theirs.name} belongs to your team, not the caller` },
        { id: 'made-up', problem: 'not a player or pick on either team' },
      ]);
      expect(r.session).toBe(s);
      expect(call(s, 'set_offer', '{"send_player_ids": "oops"}').output.error).toBe('bad_arguments');
      expect(call(s, 'set_offer', offerArgs({ sendPlayerIds: [ctx.user.players[0].id] })).output.error).toBe('empty_ask');
    });

    it('patience runs out on bad offers and ends the call', () => {
      let s = createCallSession(persona, ai.id);
      const star = ctx.ai.players[0];
      const scrub = ctx.user.players[ctx.user.players.length - 1];
      let last: Record<string, unknown> = {};
      for (let i = 0; i < 10 && !s.outcome; i++) {
        const r = call(s, 'set_offer', offerArgs({ sendPlayerIds: [scrub.id], receivePlayerIds: [star.id] }));
        s = r.session;
        last = r.output;
      }
      expect(last.verdict).toBe('insulting');
      expect(last.patience_left).toBe('gone');
      expect(s.outcome).toBe('gm_hung_up');
      expect(s.endReason).toBe('out_of_patience');
      expect(call(s, 'set_offer', offerArgs({ receivePlayerIds: [star.id] })).output).toEqual({ error: 'call_over' });
    });

    it('a close offer comes back with a specific add-on that closes it, keeping what was offered', () => {
      // Find a single player of the caller's the AI values at 85-95% of the ask.
      let found: { offer: TradeOffer; output: Record<string, unknown> } | null = null;
      for (const target of ctx.ai.players.slice(0, 15)) {
        for (const mine of ctx.user.players) {
          const offer: TradeOffer = { counterpartTeamId: ai.id, sendPlayerIds: [mine.id], sendPickIds: [], receivePlayerIds: [target.id], receivePickIds: [] };
          const r = call(createCallSession(persona, ai.id), 'set_offer', offerArgs(offer));
          if (r.output.verdict === 'close') { found = { offer, output: r.output }; break; }
        }
        if (found) break;
      }
      expect(found).not.toBeNull();
      const { offer, output } = found!;
      expect(output.patience_left).toBe('plenty');
      const counter = output.counter as CounterAsk;
      const added = [...counter.add_players.map(p => p.id), ...counter.add_picks.map(p => p.id)];
      expect(added.length).toBeGreaterThan(0);
      // Specific, named, and never something already in the offer.
      expect(counter.add_players.every(p => p.name && ctx.user.players.some(u => u.id === p.id))).toBe(true);
      expect(added.some(id => offer.sendPlayerIds.includes(id))).toBe(false);
      // Taking the counter as stated gets the deal done.
      const withCounter = { ...offer, sendPlayerIds: [...offer.sendPlayerIds, ...counter.add_players.map(p => p.id)], sendPickIds: counter.add_picks.map(p => p.id) };
      expect(call(createCallSession(persona, ai.id), 'set_offer', offerArgs(withCounter)).output.verdict).toBe('accept');
      // A near-miss never asks for a whole new package (the "two firsts" bug).
      expect(added.length).toBeLessThanOrEqual(2);
    });

    it('the counter prefers a player at a position the GM needs', () => {
      const need = ctx.ai.needs[0];
      const mine = ctx.user.players.find(p => p.position === need);
      if (!need || !mine) return;
      // Ask for an AI player worth a bit more than one of the caller's players at that position.
      for (const target of ctx.ai.players) {
        const offer: TradeOffer = { counterpartTeamId: ai.id, sendPlayerIds: [], sendPickIds: [], receivePlayerIds: [target.id], receivePickIds: [] };
        const c = counterAsk(st(), ctx, offer);
        if (c && c.add_players.length === 1 && c.add_picks.length === 0 && c.add_players[0].position === spokenPosition(need)) return;
      }
      throw new Error(`no counter ever asked for a ${need}`);
    });

    it('a blocked trade reports the blocker: cap, then deadline', () => {
      useGameStore.setState({ teams: base.teams.map(t => (t.id === base.userTeamId ? { ...t, totalPayroll: t.salaryCap + 10 } : t)) });
      const pricey = [...ctx.ai.players].sort((a, b) => b.salary - a.salary)[0];
      const picks = ctx.user.picks.slice(0, 6).map(p => p.id);
      let r = call(createCallSession(persona, ai.id), 'set_offer', offerArgs({ sendPickIds: picks, receivePlayerIds: [pricey.id] }));
      expect(r.output.verdict).toBe('blocked');
      expect(r.output.blocker).toBe('cap');
      expect(String(r.output.plain_reason)).toMatch(/salary/);

      useGameStore.setState(base, true);
      useGameStore.setState({ week: (base.leagueSettings?.tradeDeadlineWeek ?? 9) + 2 });
      r = call(createCallSession(persona, ai.id), 'set_offer', offerArgs(acceptedDeal()));
      expect(r.output).toMatchObject({ verdict: 'blocked', blocker: 'deadline', plain_reason: 'Trade deadline has passed' });
    });

    it('get_counter names an add-on that set_offer then accepts', () => {
      const target = ctx.ai.players[2];
      let s = call(patientSession(), 'set_offer', offerArgs({ receivePlayerIds: [target.id] })).session;
      const r = call(s, 'get_counter');
      expect(r.output.result).toBe('add_to_offer');
      const sendPlayers = (r.output.add_players as { id: string; name: string }[]);
      const sendPicks = (r.output.add_picks as { id: string; label: string }[]);
      expect(sendPlayers.every(p => ctx.user.players.some(u => u.id === p.id && u.name === p.name))).toBe(true);
      s = r.session;
      const accepted = call(s, 'set_offer', offerArgs({ receivePlayerIds: [target.id], sendPlayerIds: sendPlayers.map(p => p.id), sendPickIds: sendPicks.map(p => p.id) }));
      expect(accepted.output.verdict).toBe('accept');
      expect(call(createCallSession(persona, ai.id), 'get_counter').output.result).toBe('none_possible');
    });

    it('end_call and client hang-ups set the outcome the events use', () => {
      const s = createCallSession(persona, ai.id);
      expect(call(s, 'end_call', { reason: 'off_topic' }).session.outcome).toBe('gm_hung_up');
      expect(call(s, 'end_call', { reason: 'goodbye' }).session.outcome).toBe('no_deal');
      expect(call(s, 'end_call', { reason: 'nonsense' }).session.outcome).toBe('no_deal');
      expect(endCallByClient(s, 'user').outcome).toBe('user_hung_up');
      expect(endCallByClient(s, 'time_limit').outcome).toBe('time_limit');
      expect(call(s, 'not_a_tool').output).toEqual({ error: 'unknown_tool' });
    });
  });

  describe('off-topic hang-up', () => {
    // The off-topic lines Tyler tried on the spike call.
    const food = 'Hey, what is your favorite food?';
    const owner = 'How is your owner doing these days? I heard he has been unwell.';

    it('reads trade talk as on topic and small talk as off topic', () => {
      expect(isOnTopic(`I want ${ctx.ai.players[0].name}, I'll give you my second`, ctx)).toBe(true);
      expect(isOnTopic('What would it take to get your quarterback?', ctx)).toBe(true);
      expect(isOnTopic(food, ctx)).toBe(false);
      expect(isOnTopic(owner, ctx)).toBe(false);
    });

    it('warns on the first off-topic turn and hangs up on the second, whatever the model does', () => {
      let s = createCallSession(persona, ai.id);
      let t = noteCallerTurn(s, { transcript: 'Hi there, how are you doing today my friend?', usedTradeTool: false }, ctx);
      expect(t.action).toBe('none'); // the hello never counts
      t = noteCallerTurn(t.session, { transcript: food, usedTradeTool: false }, ctx);
      expect(t.action).toBe('warned');
      t = noteCallerTurn(t.session, { transcript: `Okay, what would you want for ${ctx.ai.players[1].name}?`, usedTradeTool: true }, ctx);
      expect(t.action).toBe('none');
      t = noteCallerTurn(t.session, { transcript: 'hmm okay', usedTradeTool: false }, ctx);
      expect(t.action).toBe('none'); // too short to judge
      t = noteCallerTurn(t.session, { transcript: owner, usedTradeTool: false }, ctx);
      expect(t.action).toBe('hang_up');
      s = t.session;
      expect(s.offTopicStrikes).toBe(OFF_TOPIC_STRIKE_LIMIT);
      expect(s.outcome).toBe('gm_hung_up');
      expect(s.endReason).toBe('off_topic');
      expect(call(s, 'set_offer', offerArgs({ receivePlayerIds: [ctx.ai.players[0].id] })).output).toEqual({ error: 'call_over' });
    });
  });
});
