/**
 * The grade reveal that plays after the user makes a trade.
 *
 * Not part of the save: it is a one-off moment for the trade that just
 * happened. The league store shows it from every path a user trade can take
 * (a proposal, a Trade Finder deal, an accepted or countered offer, a draft-day
 * swap); `components/trade/TradeGradeReveal` renders it from the app shell.
 */

import { create } from 'zustand';
import type { TradeGradeReveal } from '../trade/gradeReveal';

interface TradeRevealState {
  /** One at a time; a new trade replaces it. `id` restarts the card for each trade. */
  reveal: (TradeGradeReveal & { id: number }) | null;
  show: (reveal: TradeGradeReveal) => void;
  clear: () => void;
}

let nextId = 1;

export const useTradeReveal = create<TradeRevealState>(set => ({
  reveal: null,
  show: reveal => set({ reveal: { ...reveal, id: nextId++ } }),
  clear: () => set({ reveal: null }),
}));
