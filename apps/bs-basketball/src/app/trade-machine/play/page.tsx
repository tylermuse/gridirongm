import type { Metadata } from 'next';
import { ROSTER_FILE } from '@/lib/content/rosters2026';
import { StartTrade } from './StartTrade';

export const metadata: Metadata = {
  title: 'Starting your league',
  robots: { index: false, follow: false },
};

export default function TradeMachinePlayPage() {
  return <StartTrade rosterUrl={`/rosters/${ROSTER_FILE}`} />;
}
