"use client";

import { bdMobileOperator, parseBdPhone } from "@clothing-brand/shared";

/*
 * Under a phone field: the number as the shop will save it ("01712-345678 · Grameenphone"), shown only when what was
 * typed looks different (Bangla digits, +880, spaces, two numbers), and a "Did you mean …?" when letters were typed for
 * digits. A guess is never saved by itself: the shopper taps it. The rule is packages/shared/src/country/bd.ts.
 */

const COPY = {
  en: { saved: "Saved as", second: "Second number kept as the other number", mean: "Did you mean", use: "Use it" },
  bn: { saved: "সেভ হবে", second: "দ্বিতীয় নম্বরটি আরেকটা নম্বর হিসেবে রাখা হলো", mean: "আপনি কি লিখতে চেয়েছেন", use: "এটাই" },
} as const;

/** "01712345678" → "01712-345678": the grouping people read numbers aloud in. */
export function groupPhone(phone: string): string {
  return `${phone.slice(0, 5)}-${phone.slice(5)}`;
}

export function PhoneReadback({
  value,
  lang = "en",
  movedSecond = false,
  onUseSuggestion,
  id,
}: {
  value: string | null | undefined;
  lang?: "en" | "bn";
  /** The field had two numbers and the second went to the other-number field. */
  movedSecond?: boolean;
  /** Called with the suggested number when the shopper accepts it. */
  onUseSuggestion?: (phone: string) => void;
  id?: string;
}) {
  const t = COPY[lang];
  const typed = (value ?? "").trim();
  if (!typed) return null;
  const reading = parseBdPhone(typed);

  if (reading.phone) {
    const showsDifferently = typed !== reading.phone;
    if (!showsDifferently && !movedSecond) return null;
    const operator = bdMobileOperator(reading.phone);
    return (
      <p id={id} className="ui-field-hint" aria-live="polite" data-testid="phone-readback">
        {t.saved} <span className="font-medium tabular-nums text-fg">{groupPhone(reading.phone)}</span>
        {operator ? ` · ${operator}` : ""}
        {movedSecond ? <span className="block">{t.second}</span> : null}
      </p>
    );
  }

  if (reading.suggestion && onUseSuggestion) {
    const suggestion = reading.suggestion;
    return (
      <p id={id} className="ui-field-hint" aria-live="polite" data-testid="phone-suggestion">
        {t.mean} <span className="font-medium tabular-nums text-fg">{groupPhone(suggestion)}</span>?{" "}
        <button
          type="button"
          onClick={() => onUseSuggestion(suggestion)}
          className="inline-flex min-h-9 items-center font-medium text-accent underline-offset-2 hover:underline"
        >
          {t.use}
        </button>
      </p>
    );
  }
  return null;
}
