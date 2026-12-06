import type { Metadata } from 'next';
import { StartLeague } from './StartLeague';

export const metadata: Metadata = {
  title: 'Starting your league | BS Football',
  // A hand-off step, not a destination: every URL here is someone's trade.
  robots: { index: false, follow: false },
};

export default function TradeMachinePlayPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12">
      <StartLeague />
    </div>
  );
}
