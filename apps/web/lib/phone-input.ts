import { parseBdPhone, toAsciiDigits } from "@clothing-brand/shared";

/**
 * What a phone field should show once the person leaves it (or pastes into it): the one 01XXXXXXXXX form the shop uses,
 * however it was typed — Bangla digits, +880 / 880 / 0088, spaces, dashes, a missing 0. Two numbers in one field stay as
 * typed (the form that has an other-number field moves the second one itself). Anything that is not a mobile yet keeps
 * what was typed, with Bangla digits turned into English ones, so the person can still fix it.
 */
export function tidyPhoneInput(raw: string): string {
  const reading = parseBdPhone(raw);
  if (reading.phone && !reading.alt) return reading.phone;
  if (reading.phone) return raw;
  return toAsciiDigits(raw);
}
