"use client";

import { useCallback, useRef, useState } from "react";
import { parseBdPhone, type BdPhoneProblem } from "@clothing-brand/shared";
import { trackFunnelEvent } from "@/lib/analytics";

/**
 * A phone field that may hold two numbers ("017…, 018…", "০১৭… অথবা ০১৮…"): when the shopper leaves it, the first
 * number stays and the second moves to the blank other-number field — the same move the API makes
 * (moveSecondPhoneToAlt), done here so the shopper sees it. An other number they typed themselves is never replaced.
 *
 * Leaving the field with a number that is not a mobile is counted (funnel event PHONE_INVALID, path "phone:<problem>",
 * once per problem per form) so the shop can see which mistakes stop orders. The number itself is never sent.
 */
export function usePhoneSplit(read: { getAlt: () => unknown; setPhone: (v: string) => void; setAlt: (v: string) => void }) {
  const [movedSecond, setMovedSecond] = useState(false);
  const reported = useRef(new Set<BdPhoneProblem>());
  const { getAlt, setPhone, setAlt } = read;

  const onPhoneBlur = useCallback(
    (raw: string) => {
      const { phone, alt, problem } = parseBdPhone(raw);
      if (problem && problem !== "empty" && !reported.current.has(problem)) {
        reported.current.add(problem);
        trackFunnelEvent("PHONE_INVALID", { path: `phone:${problem}` });
      }
      if (!phone || !alt) return;
      const current = getAlt();
      const altBlank = current === undefined || current === null || (typeof current === "string" && !current.trim());
      setPhone(phone);
      if (altBlank) {
        setAlt(alt);
        setMovedSecond(true);
      }
    },
    [getAlt, setPhone, setAlt],
  );

  return { movedSecond, onPhoneBlur };
}
