import type { ReactNode } from 'react';
import { LeagueShell } from '@/components/shell/LeagueShell';

export default function LeagueLayout({ children }: { children: ReactNode }) {
  return <LeagueShell>{children}</LeagueShell>;
}
