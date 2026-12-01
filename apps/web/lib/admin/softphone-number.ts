/**
 * A customer phone as the IP Call BD line dials it: Bangladesh numbers in their local 11-digit form (01XXXXXXXXX),
 * whatever way the order stored them (+880…, 880…, spaces, dashes). Anything else keeps its digits as typed.
 * Returns null when nothing dialable is left.
 */
export function dialableNumber(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (/^8801\d{9}$/.test(digits)) return `0${digits.slice(3)}`;
  if (/^1\d{9}$/.test(digits)) return `0${digits}`;
  return digits;
}
