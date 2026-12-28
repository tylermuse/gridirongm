/** Offline fallback shown by the service worker when a page has no saved copy
 *  AND there's no network. Game screens are saved to the device for offline
 *  play (src/lib/offline/shellRoutes.ts), so this is mostly reached from pages
 *  outside the game, or on a device that has not finished saving them yet.
 *  The league itself lives in IndexedDB and is not affected. */
export default function OfflinePage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg)] text-[var(--text)]">
      <div className="max-w-md text-center space-y-4">
        <div className="text-6xl">🏈</div>
        <h1 className="text-2xl font-bold">You&rsquo;re offline</h1>
        <p className="text-sm text-[var(--text-sec)] leading-relaxed">
          This page needs a connection. Your league is saved on this device
          and the game itself keeps working offline — head back to the
          dashboard to keep playing.
        </p>
        {/* A full page load on purpose: it re-checks the network and loads the
            saved dashboard, where a client-side <Link> would need the server. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/"
          className="inline-block mt-4 px-4 py-2 rounded-lg bg-[var(--accent)] text-white font-semibold hover:opacity-90"
        >
          Back to dashboard
        </a>
      </div>
    </div>
  );
}
