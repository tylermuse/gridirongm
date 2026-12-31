import type { Metadata } from 'next';
import GameApp from '@/components/home/GameApp';
import HomeIntro from '@/components/home/HomeIntro';
import { getPickerTeams } from '@/lib/data/referenceRosters';
import { SHARE_IMAGE } from '@/lib/content/shareImage';

// "NFL GM simulator" is the head term the homepage already ranks for
// (page 1, ~#7 in Dec 2026) — lead the title with it.
const TITLE = 'NFL GM Simulator — Free Football GM Game | BS Football';
const DESCRIPTION =
  'Play a free NFL GM simulator in your browser. Take over a real 2026 NFL team, draft rookies, manage the salary cap, make trades, watch games in live 3D and build a dynasty — no download required.';
const HOME_URL = 'https://bs-football.com/';

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: HOME_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: HOME_URL, siteName: 'BS Football', type: 'website', images: [SHARE_IMAGE] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [SHARE_IMAGE] },
};

export default function Page() {
  return (
    <>
      {/* Interactive game (client). Renders first as the primary experience. */}
      {/* Real 2026 teams for the picker's default "real season" choice; read
          from the roster file on the server so the client never downloads
          the 36 MB file just to show 32 team tiles. */}
      <GameApp realTeams={getPickerTeams('2026')} />
      {/* Server-rendered content — real, crawlable HTML describing the game. */}
      <HomeIntro />
    </>
  );
}
