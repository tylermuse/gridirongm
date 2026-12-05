import { NextResponse } from 'next/server';
import { getTradeMachineData } from '@/lib/tradeMachine/serverData';

/**
 * The trade machine's rosters, contracts and picks as one JSON file. Built
 * once at deploy (the roster files only change with a deploy), so the browser
 * fetches a static file and the 36 MB roster export is never read per request.
 */
export const dynamic = 'force-static';

export function GET() {
  return NextResponse.json(getTradeMachineData(), {
    headers: { 'Cache-Control': 'public, max-age=300, s-maxage=86400' },
  });
}
