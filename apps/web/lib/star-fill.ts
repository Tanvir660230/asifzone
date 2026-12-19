/** Where the gold layer of a star rating stops: whole stars plus the share of the next one, in the svg's units (a star
 * is 24 wide and each starts `step` after the last). Clamped to 0–5 stars. */
export function starFillWidth(value: number, step: number): number {
  const v = Math.max(0, Math.min(5, Number.isFinite(value) ? value : 0));
  const whole = Math.floor(v);
  if (whole >= 5) return 4 * step + 24;
  return whole * step + (v - whole) * 24;
}
