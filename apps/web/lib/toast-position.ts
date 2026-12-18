/**
 * Where the admin's top toast drops (owner, 2026-12-18: "notification hide hoye jay, abar oita thik korte overlap issue
 * hoy"). Under the top bar it covered the page's own pinned bars; over it, the back, search, + and bell buttons. It now
 * lands just below everything pinned at the top of the screen — the top bar with its section tabs, then any page bar
 * stuck right under it (the Orders filters) — so it never covers a control that stays on screen.
 */

export interface PinnedBox {
  top: number;
  bottom: number;
}

/** A page bar counts as pinned when it starts within this many px of the edge above it (sticky, so it touches). */
const TOUCH_PX = 2;
/** The gap between the pinned edge and the toast. */
export const TOAST_GAP_PX = 8;

/**
 * The toast's top edge. `chrome` is the top bar's box; `pinned` the page bars that may be stuck under it. A bar that has
 * scrolled away or sits lower in the page (not touching) is ignored. If the chain would push the toast past
 * `maxShare` of the screen (a tall bar on a short screen), it stays just under the top bar instead.
 */
export function toastTopEdge(chrome: PinnedBox | null, pinned: PinnedBox[], viewportHeight: number, maxShare = 0.45): number {
  const base = chrome ? Math.max(0, chrome.bottom) : 0;
  let edge = base;
  for (const box of [...pinned].sort((a, b) => a.top - b.top)) {
    if (box.bottom <= box.top) continue; // hidden (display: none measures 0 × 0)
    if (box.top <= edge + TOUCH_PX && box.bottom > edge) edge = box.bottom;
  }
  if (edge > viewportHeight * maxShare) edge = base;
  return Math.round(edge + TOAST_GAP_PX);
}
