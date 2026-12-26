"use client";

import { useEffect } from "react";

/**
 * A focused number field changes its value when the page is scrolled with the mouse wheel over it — an amount or a
 * quantity moves by one without anyone typing (ERP audit 2026-12-26 §6). The field lets go of focus on a wheel turn,
 * so the wheel scrolls the page and the value stays as typed. Mounted once, by the admin shell.
 */
export function useNumberWheelGuard() {
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.type === "number" && document.activeElement === target) target.blur();
    };
    document.addEventListener("wheel", onWheel, { passive: true });
    return () => document.removeEventListener("wheel", onWheel);
  }, []);
}
