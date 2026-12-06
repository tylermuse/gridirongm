import type { Metadata } from 'next';
import { StartMockLeague } from './StartMockLeague';

export const metadata: Metadata = {
  title: 'Starting your league | BS Football',
  // A hand-off step, not a destination: every URL here is someone's mock.
  robots: { index: false, follow: false },
};

export default function MockDraftPlayPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12">
      <StartMockLeague />
    </div>
  );
}
