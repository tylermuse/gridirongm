'use client';

import { useSyncExternalStore } from 'react';
import { Panel } from '@/components/league/parts';
import { STORAGE_PREFIX } from '@/lib/config';

const THEME_KEY = `${STORAGE_PREFIX}theme`;

const isDark = () => document.documentElement.dataset.theme === 'dark';

/** The theme lives on <html> (set before paint by the script in the root layout), so read it from there. */
function watchTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

function setTheme(dark: boolean) {
  if (dark) document.documentElement.setAttribute('data-theme', 'dark');
  else document.documentElement.removeAttribute('data-theme');
  try {
    localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
  } catch {
    // Private mode: the switch still works for this visit.
  }
}

/** Choices kept on this browser. The dark mode switch is BS Football's Appearance card. */
export default function SettingsPage() {
  const dark = useSyncExternalStore(watchTheme, isDark, () => false);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6">
        <h1 className="text-2xl font-black">Settings</h1>
        <p className="text-sm text-[var(--text-sec)]">Choices here are kept on this browser.</p>
      </div>

      <Panel title="Appearance">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">Dark Mode</div>
            <div className="mt-0.5 text-xs text-[var(--text-sec)]">Slate colors across the whole game. Off by default.</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={dark}
            aria-label="Dark Mode"
            onClick={() => setTheme(!dark)}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${dark ? 'bg-blue-500' : 'bg-gray-300'}`}
          >
            <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${dark ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
        </div>
      </Panel>
    </div>
  );
}
