/**
 * Celebration cards (the moment queue) are behind NEXT_PUBLIC_HOOPS_MOMENTS:
 * on when it is '1', and on outside production builds so local and preview
 * dev servers show them. Off means nothing mounts and nothing is written to
 * the league.
 */
export function momentsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_HOOPS_MOMENTS === '1' || process.env.NODE_ENV !== 'production';
}
