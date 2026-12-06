'use client';

import { useEffect } from 'react';
import Link from 'next/link';

/** Small bottom-centre confirmation ("Saved to My Mocks"), gone after a few seconds. */
export function SavedMockToast({ message, onDone, tone = 'ok' }: { message: string; onDone: () => void; tone?: 'ok' | 'error' }) {
  useEffect(() => {
    const t = setTimeout(onDone, 4500);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div
      role="status"
      className={`fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full px-4 py-2.5 text-sm font-semibold shadow-lg ${
        tone === 'ok' ? 'bg-gray-900 text-white' : 'bg-red-600 text-white'
      }`}
    >
      <span>{message}</span>
      {tone === 'ok' && (
        <Link href="/mock-draft/mine" className="text-blue-300 underline-offset-2 hover:underline">
          View
        </Link>
      )}
    </div>
  );
}
