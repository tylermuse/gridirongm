'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type FullscreenDocument = Document & { webkitFullscreenElement?: Element | null };

function subscribe(onChange: () => void) {
  document.addEventListener('fullscreenchange', onChange);
  document.addEventListener('webkitfullscreenchange', onChange);
  return () => {
    document.removeEventListener('fullscreenchange', onChange);
    document.removeEventListener('webkitfullscreenchange', onChange);
  };
}

function getFullscreenElement(): Element | null {
  return document.fullscreenElement ?? (document as FullscreenDocument).webkitFullscreenElement ?? null;
}

/** Keeps its children usable while part of the page is in element-fullscreen.
 *
 *  The 3D view's ⛶ button puts only the 3D box into fullscreen, and the browser
 *  then hides everything rendered outside that box — so the Live Coach call
 *  menus under the field vanished and the paused game looked frozen. While an
 *  element is fullscreen the children portal into it as a bottom overlay;
 *  otherwise they render in place, unchanged.
 *
 *  Wrap only one copy of a menu (the under-field slot), or fullscreen shows two. */
export function FullscreenOverlay({ children }: { children: ReactNode }) {
  // No fullscreen during SSR, hence the null server snapshot.
  const fullscreenEl = useSyncExternalStore(subscribe, getFullscreenElement, () => null);
  if (!fullscreenEl) return <>{children}</>;
  return createPortal(
    <div data-fullscreen-call-overlay className="fixed inset-x-0 bottom-0 z-[2147483647] flex max-h-[80vh] justify-center overflow-y-auto p-2 sm:p-3">
      <div className="w-full max-w-lg">{children}</div>
    </div>,
    fullscreenEl,
  );
}
