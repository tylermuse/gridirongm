import { NextResponse, type NextRequest } from 'next/server';
import { OPEN_TO_SEARCH, siteUrl } from '@/lib/config';
import { INDEXNOW_KEY, recentlyChangedUrls } from '@/lib/content/indexNow';
import { isAuthorizedCron } from '@/lib/cronAuth';

/**
 * IndexNow ping (Bing, plus Yandex, Seznam and Naver through the shared
 * endpoint), as in BS Football and BS Hoops. Bing's index also feeds ChatGPT
 * search, so new pages are picked up in hours instead of waiting for a crawl.
 *
 * Runs daily from Vercel Cron (vercel.json). It does nothing while the site is
 * closed to search (OPEN_TO_SEARCH in lib/config.ts).
 */
export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!OPEN_TO_SEARCH) return NextResponse.json({ submitted: 0, closed: true });

  const urlList = recentlyChangedUrls(new Date());
  if (urlList.length === 0) return NextResponse.json({ submitted: 0, urls: [] });

  const host = new URL(siteUrl('/')).host;
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host, key: INDEXNOW_KEY, keyLocation: siteUrl(`/${INDEXNOW_KEY}.txt`), urlList }),
  });
  // 200 is accepted and 202 is accepted pending the key check; anything else is logged.
  if (res.status !== 200 && res.status !== 202) {
    console.error('[indexnow] submit failed', res.status, await res.text().catch(() => ''));
    return NextResponse.json({ submitted: 0, status: res.status, urls: urlList }, { status: 502 });
  }
  return NextResponse.json({ submitted: urlList.length, status: res.status, urls: urlList });
}
