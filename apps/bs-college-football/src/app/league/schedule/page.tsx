'use client';

import { QuickNav, STANDINGS_TABS, ScheduleList, SegLinks } from '@/components/league/parts';
import { useLeague } from '@/lib/store/leagueStore';

/** Your season's games: the Schedule side of BS Football's "Standings & Schedule" page. */
export default function SchedulePage() {
  const index = useLeague();
  if (!index) return null;
  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 max-w-full">
          <QuickNav current="/league/schedule" />
          <h1 className="text-2xl font-black font-display tracking-tight leading-tight">Standings &amp; Schedule</h1>
        </div>
        <SegLinks items={STANDINGS_TABS} current="/league/schedule" />
      </div>
      <p className="mb-4 text-sm text-[var(--text-sec)]">12 games in 14 weeks: 6 at home, 6 away, and two open weeks. Click a result for the box score.</p>
      <ScheduleList index={index} programId={index.user.id} />
    </div>
  );
}
