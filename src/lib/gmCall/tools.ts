/**
 * The tools the GM's voice model may call (spec §5.2). Each handler runs in the
 * browser, in ./session.ts. The model never decides anything: these tools are
 * how it asks the game.
 */

export const END_CALL_REASONS = ['deal_done', 'goodbye', 'off_topic', 'out_of_patience'] as const;
export type EndCallReason = (typeof END_CALL_REASONS)[number];

const idList = (description: string) => ({ type: 'array', items: { type: 'string' }, description });

export const GM_CALL_TOOLS = [
  {
    type: 'function' as const,
    name: 'set_offer',
    description:
      'Record the trade the caller is proposing and get your front office\'s verdict. Call it every time the caller states or changes terms, before you react. Use only ids from your notes.',
    parameters: {
      type: 'object',
      properties: {
        send_player_ids: idList('Ids of the caller\'s players they would give up.'),
        send_pick_ids: idList('Ids of the caller\'s draft picks they would give up.'),
        receive_player_ids: idList('Ids of your players the caller would get.'),
        receive_pick_ids: idList('Ids of your draft picks the caller would get.'),
      },
      required: ['send_player_ids', 'send_pick_ids', 'receive_player_ids', 'receive_pick_ids'],
      additionalProperties: false,
    },
  },
  {
    type: 'function' as const,
    name: 'get_counter',
    description:
      'Ask your front office what the caller would need to add to the current offer to get it done. Returns only the additions; what the caller already offers stays in. Use it when the caller asks what it would take.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    type: 'function' as const,
    name: 'request_confirmation',
    description:
      'Put the agreed trade on the caller\'s screen for them to confirm. Only works right after set_offer returned "accept" for the terms on the table.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    type: 'function' as const,
    name: 'end_call',
    description:
      'Hang up after your goodbye. deal_done: the trade is confirmed. goodbye: the caller is done or no deal. off_topic: the caller kept talking about things other than this trade after you steered them back once. out_of_patience: your patience is gone.',
    parameters: {
      type: 'object',
      properties: { reason: { type: 'string', enum: [...END_CALL_REASONS] } },
      required: ['reason'],
      additionalProperties: false,
    },
  },
];

export type GmToolName = 'set_offer' | 'get_counter' | 'request_confirmation' | 'end_call';
