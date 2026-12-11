import { MAX_OFFSET_MM } from "./label-print-prefs";

/**
 * Printer calibration (docs/superpowers/plans/2026-12-11-print-settings-sync.md, task 5). The calibration sticker has a
 * 0–5 mm scale at each edge, counted from that edge; the first number a person can read at an edge is how many mm the
 * printer cut off there. Cut on the far side (right/bottom) means the printer pushes the print that way, so the print
 * moves back by the difference; cut on the near side (left/top) moves it forward.
 */

/** The scales go 0…5 mm — the same limit as the offset itself. */
export const CALIBRATION_MAX_READING = MAX_OFFSET_MM;

/** The new offset for one axis from the cut seen at its near edge (left/top) and far edge (right/bottom), in mm. */
export function calibratedOffset(current: number, cutNear: number, cutFar: number): number {
  const next = current - (cutFar - cutNear);
  const clamped = Math.max(-MAX_OFFSET_MM, Math.min(MAX_OFFSET_MM, next));
  return Math.round(clamped * 2) / 2;
}
