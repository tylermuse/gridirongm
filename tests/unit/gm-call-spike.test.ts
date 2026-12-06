import { describe, expect, it } from 'vitest';
import {
  GM_ASSETS,
  OPENING_OFFER,
  SET_OFFER_TOOL,
  STARTING_PATIENCE,
  USER_ASSETS,
  buildSpikeInstructions,
  median,
  stubSetOffer,
} from '@/lib/gmCall/spike';

const split = (ids: string[]) => ({
  players: ids.filter(id => !/_20\d\d_r\d$/.test(id)),
  picks: ids.filter(id => /_20\d\d_r\d$/.test(id)),
});

function args(send: string[], receive: string[]) {
  const s = split(send);
  const r = split(receive);
  return { send_player_ids: s.players, send_pick_ids: s.picks, receive_player_ids: r.players, receive_pick_ids: r.picks };
}

describe('GM call spike stub', () => {
  it('the opening offer is well short (far)', () => {
    const out = stubSetOffer(args(OPENING_OFFER.send, OPENING_OFFER.receive), STARTING_PATIENCE);
    expect(out.result.verdict).toBe('far');
    expect(out.offer).toEqual(OPENING_OFFER);
  });

  it('a fair package is accepted and costs no patience', () => {
    const out = stubSetOffer(args(['hbm_rb_castellano', 'hbm_2027_r2', 'hbm_2027_r4'], ['cct_wr_oyelaran']), STARTING_PATIENCE);
    expect(out.result.verdict).toBe('accept');
    expect(out.patience).toBe(STARTING_PATIENCE);
    expect(out.result.gm_wants).toBeUndefined();
  });

  it('just short of fair is close', () => {
    const out = stubSetOffer(args(['hbm_rb_castellano', 'hbm_2027_r2'], ['cct_wr_oyelaran']), STARTING_PATIENCE);
    expect(out.result.verdict).toBe('close');
  });

  it('a lowball is insulting and patience runs out', () => {
    const lowball = args(['hbm_2027_r4'], ['cct_wr_oyelaran']);
    const first = stubSetOffer(lowball, STARTING_PATIENCE);
    expect(first.result.verdict).toBe('insulting');
    expect(first.result.patience_left).toBe('thin');
    const second = stubSetOffer(lowball, first.patience);
    expect(second.result.patience_left).toBe('gone');
  });

  it('rejects unknown ids and ids from the wrong side, by id', () => {
    const out = stubSetOffer(args(['cct_wr_oyelaran'], ['made_up_player']), STARTING_PATIENCE);
    expect(out.result.verdict).toBe('blocked');
    expect(out.result.rejected_ids).toEqual(['cct_wr_oyelaran', 'made_up_player']);
    expect(out.offer).toBeNull();
  });

  it('blocks an offer that asks for nothing', () => {
    const out = stubSetOffer(args(['hbm_rb_castellano'], []), STARTING_PATIENCE);
    expect(out.result.verdict).toBe('blocked');
  });

  it('tolerates junk arguments from the model', () => {
    const out = stubSetOffer({ send_player_ids: 'hbm_rb_castellano', receive_player_ids: [42, 'cct_cb_whitlock'] }, STARTING_PATIENCE);
    expect(out.offer).toEqual({ send: [], receive: ['cct_cb_whitlock'] });
    expect(out.result.verdict).toBe('insulting');
  });

  it('never leaks point values into the prompt or tool schema', () => {
    const text = buildSpikeInstructions() + JSON.stringify(SET_OFFER_TOOL);
    for (const a of [...GM_ASSETS, ...USER_ASSETS]) {
      expect(text).toContain(a.id);
      expect(text).not.toMatch(new RegExp(`points?\\W*${a.points}\\b`));
    }
  });
});

describe('median', () => {
  it('handles empty, odd and even lists', () => {
    expect(median([])).toBeNull();
    expect(median([900, 300, 600])).toBe(600);
    expect(median([400, 800, 200, 1000])).toBe(600);
  });
});
