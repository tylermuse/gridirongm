'use client';

import { ScheduleList } from '@/components/league/parts';
import { useLeague } from '@/lib/store/leagueStore';

export default function SchedulePage() {
  const index = useLeague();
  if (!index) return null;
  return (
    <>
      <h1 className="mb-1 text-2xl font-black font-display tracking-tight leading-tight">Schedule</h1>
      <p className="mb-4 text-sm text-[var(--text-sec)]">12 games in 14 weeks: 6 at home, 6 away, and two open weeks. Click a result for the box score.</p>
      <ScheduleList index={index} programId={index.user.id} />
    </>
  );
}
