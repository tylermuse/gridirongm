import type { CSSProperties } from 'react';

/**
 * Inline styles for text and markers drawn in a team's color.
 *
 * The color is also passed as --tc. Many team colors are near-black (a navy, a black), which cannot be read on the
 * dark theme, so there the app's stylesheet redraws the element from --tc with its lightness raised and its hue
 * kept: see `.team-color-text` and `.team-color-dot` in each app's globals.css. Use these with those classes.
 */
export function teamColorStyle(color: string): CSSProperties {
  return { color, '--tc': color } as CSSProperties;
}

export function teamDotStyle(color: string): CSSProperties {
  return { backgroundColor: color, '--tc': color } as CSSProperties;
}
