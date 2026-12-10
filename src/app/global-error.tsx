'use client';

import { useEffect } from 'react';
import { recordLastError } from '@bs/core/feedback/client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Remembered for this tab so feedback sent after a crash says what broke.
  useEffect(() => { recordLastError(error, 'root'); }, [error]);

  return (
    <html>
      <body>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', fontFamily: 'system-ui', padding: '2rem', textAlign: 'center' }}>
          <h1 style={{ fontSize: '2rem', fontWeight: 800, marginBottom: '1rem' }}>Something went wrong</h1>
          <p style={{ color: '#5a6a7e', marginBottom: '1.5rem', maxWidth: '400px' }}>
            BS Football hit an unexpected error. Your save data is safe — try refreshing or click below to recover.
          </p>
          <button
            onClick={reset}
            style={{ background: '#2563eb', color: 'white', padding: '0.75rem 2rem', borderRadius: '0.5rem', border: 'none', fontWeight: 700, cursor: 'pointer', fontSize: '1rem' }}
          >
            Try Again
          </button>
          {/* Full reload on purpose: the app shell itself failed. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" style={{ marginTop: '1rem', color: '#2563eb', textDecoration: 'underline', fontSize: '0.875rem' }}>
            Back to Home
          </a>
        </div>
      </body>
    </html>
  );
}
