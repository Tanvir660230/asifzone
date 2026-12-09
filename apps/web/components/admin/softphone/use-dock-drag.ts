"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useDragControls, useMotionValue } from "framer-motion";

const KEY = "softphone.offset";

/**
 * The floating call card and bar can be dragged out of the way by their handle (2026-12-09) and stay where they were
 * put, across calls and reloads. A spot that no longer fits the screen (a rotated phone, a smaller window) is forgotten.
 */
export function useDockDrag() {
  const controls = useDragControls();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const boundsRef = useRef<HTMLDivElement>(null);
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { x: number; y: number } | null;
      if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return;
      // Offsets move it left and up from its corner; more than the screen allows would put it out of sight.
      if (Math.abs(saved.x) > window.innerWidth - 120 || Math.abs(saved.y) > window.innerHeight - 120) {
        localStorage.removeItem(KEY);
        return;
      }
      x.set(saved.x);
      y.set(saved.y);
      setMoved(saved.x !== 0 || saved.y !== 0);
    } catch {
      /* private mode: starts in its corner */
    }
  }, [x, y]);

  const startDrag = useCallback((e: ReactPointerEvent) => controls.start(e), [controls]);

  const onDragEnd = useCallback(() => {
    setMoved(true);
    try {
      localStorage.setItem(KEY, JSON.stringify({ x: Math.round(x.get()), y: Math.round(y.get()) }));
    } catch {
      /* not kept */
    }
  }, [x, y]);

  const reset = useCallback(() => {
    x.set(0);
    y.set(0);
    setMoved(false);
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* nothing kept */
    }
  }, [x, y]);

  const motionProps = {
    drag: true,
    dragControls: controls,
    dragListener: false,
    dragMomentum: false,
    dragElastic: 0,
    dragConstraints: boundsRef,
    style: { x, y },
    onDragEnd,
  } as const;

  return { motionProps, boundsRef, startDrag, reset, moved };
}
