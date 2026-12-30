import type { Metadata } from 'next';
import { getPickerTeams } from '@/lib/data/referenceRosters';
import { PlayCollegeDraft } from './PlayCollegeDraft';

export const metadata: Metadata = {
  title: 'Play your college draft class | BS Football',
  // A hand-off step from BS College Football, not a destination.
  robots: { index: false, follow: false },
};

export default function CollegeDraftPlayPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      {/* Read from the roster file on the server, like the home page's picker. */}
      <PlayCollegeDraft teams={getPickerTeams('2026')} />
    </div>
  );
}
