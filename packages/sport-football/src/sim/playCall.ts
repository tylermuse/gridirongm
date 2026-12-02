/** The calls a user can make in a Live Coach game. Moved here unchanged from PlayCallMenu.tsx, which re-exports it. */
export type PlayCallType =
  | 'run'
  | 'pass_short'
  | 'pass_deep'
  | 'qb_run'
  | 'screen'
  | 'play_action'
  | 'punt'
  | 'extra_point'
  | 'two_point'
  | 'timeout'
  | 'field_goal'
  | 'go_for_it'
  | 'kneel'
  | 'onside_kick'
  | 'regular_kick';
