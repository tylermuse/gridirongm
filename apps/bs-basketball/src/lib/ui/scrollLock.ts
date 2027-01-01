/**
 * Holds the page still behind an open pop-up. Every pop-up must use this rather than setting body overflow itself.
 *
 * Pop-ups can overlap and close in any order (Release opens on top of the roster's player panel, and both close together).
 * When each one saved and restored the old value, the last to close put back the other's 'hidden' and no page would
 * scroll until a reload. Counting the open ones lets the page go when the last one closes, whatever the order.
 */
let open = 0;
let before = '';

/** Lock the page; call the returned function once to let go (calling it again does nothing). */
export function lockScroll(): () => void {
  if (open++ === 0) {
    before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (--open === 0) document.body.style.overflow = before;
  };
}
