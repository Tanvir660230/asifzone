"use client";

import { useEffect, useRef } from "react";

const HOLD_MS = 380;
const REPEAT_MS = 85;

/**
 * Props for a button that acts once on a tap and keeps acting while held (a big pile without fifty taps). The click that
 * ends a hold is swallowed, so a hold never adds one extra. The repeat stops on any release (listened on the window, as
 * a disabled button gets no pointer events), when the button becomes disabled (− at 0), and when `resetKey` changes
 * (the screen moved to another item).
 */
export function useHoldRepeat(action: () => void, { disabled = false, resetKey }: { disabled?: boolean; resetKey?: string } = {}) {
  const actionRef = useRef(action);
  actionRef.current = action;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeat = useRef<ReturnType<typeof setInterval> | null>(null);
  const held = useRef(false);

  const stop = useRef(() => {
    if (timer.current) clearTimeout(timer.current);
    if (repeat.current) clearInterval(repeat.current);
    timer.current = null;
    repeat.current = null;
    window.removeEventListener("pointerup", stop.current);
    window.removeEventListener("pointercancel", stop.current);
  });

  useEffect(() => stop.current, []);
  useEffect(() => {
    if (disabled) stop.current();
  }, [disabled]);
  useEffect(() => stop.current(), [resetKey]);

  return {
    disabled,
    onPointerDown: () => {
      if (disabled) return;
      held.current = false;
      stop.current();
      window.addEventListener("pointerup", stop.current);
      window.addEventListener("pointercancel", stop.current);
      timer.current = setTimeout(() => {
        held.current = true;
        actionRef.current();
        repeat.current = setInterval(() => actionRef.current(), REPEAT_MS);
      }, HOLD_MS);
    },
    onPointerLeave: () => stop.current(),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: () => {
      if (held.current) {
        held.current = false;
        return;
      }
      if (!disabled) actionRef.current();
    },
  };
}
