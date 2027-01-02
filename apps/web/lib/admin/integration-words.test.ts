import { describe, expect, it } from "vitest";
import { INTEGRATIONS, INTEGRATION_GROUP_LABELS } from "@clothing-brand/shared";
import { wordFor } from "@/lib/ui-words";
import { BN } from "./bn";

const inEnglish = (phrases: Array<string | undefined>) => [...new Set(phrases.filter((p): p is string => !!p && !/[ঀ-৿]/.test(wordFor(BN, p))))].sort();
const fields = INTEGRATIONS.flatMap((i) => i.fields);

describe("integrations in Bangla", () => {
  it("explains every service, field and choice", () => {
    expect(inEnglish([...Object.values(INTEGRATION_GROUP_LABELS), ...INTEGRATIONS.map((i) => i.description), ...fields.map((f) => f.help), ...fields.flatMap((f) => f.options?.map((o) => o.label))])).toEqual([]);
  });

  // The owner looks for these words in the other company's panel, so they stay as that panel writes them.
  it("keeps the services' own names, and the names their panels give a key or an id", () => {
    expect(inEnglish(INTEGRATIONS.map((i) => i.name))).toEqual([
      "BulkSMSBD", "Claude (Anthropic)", "EPS", "Google Ads tag", "IP Call BD", "Meta (Facebook) Pixel", "Meta app (webhook)",
      "Microsoft Clarity", "Pathao", "RedX", "Resend", "SSLCommerz", "Steadfast", "TikTok Pixel",
    ]);
    const given = /\b(ids?|key|secret|token|password|username|email|address|pin|code|label)\b/i;
    expect(inEnglish(fields.map((f) => f.label)).filter((label) => !given.test(label))).toEqual([]);
  });
});
