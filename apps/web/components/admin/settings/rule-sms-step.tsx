"use client";

import { renderOrderSms, smsLength } from "@clothing-brand/shared";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { UiText } from "@/components/ui/ui-text";

const FILL_INS = [
  { code: "{customerName}", label: "Name" },
  { code: "{orderNumber}", label: "Order number" },
  { code: "{total}", label: "Total" },
  { code: "{storeName}", label: "Store" },
];
const EXAMPLE = { customerName: "Rahim Uddin", orderNumber: "AB12CD", total: 1500 };

/** The text of a rule's SMS: fill-ins at a tap, how it will read, and how many SMS it is billed as. */
export function RuleSmsStep({ text, onChange, storeName, works, matched, alsoSends }: { text: string; onChange: (text: string) => void; storeName: string; works: boolean; matched: number | null; alsoSends: boolean }) {
  const example = renderOrderSms(text, { ...EXAMPLE, storeName });
  const { letters, messages } = smsLength(example);
  return (
    <>
      <Textarea aria-label="SMS text" rows={3} maxLength={320} value={text} onChange={(e) => onChange(e.target.value)} placeholder="{storeName}: আপনার অর্ডার #{orderNumber} পথে আছে, একটু দেরি হচ্ছে।" />
      <div className="flex flex-wrap items-center gap-2">
        {FILL_INS.map((f) => (
          <Button key={f.code} type="button" variant="outline" size="sm" onClick={() => onChange(`${text}${text && !/\s$/.test(text) ? " " : ""}${f.code}`.slice(0, 320))}>
            <Plus size={14} aria-hidden="true" /> <UiText>{f.label}</UiText>
          </Button>
        ))}
      </div>
      {text.trim() && (
        <div className="space-y-1 text-sm text-fg-muted">
          <p className="break-words text-fg" data-testid="rule-sms-example">
            {example}
          </p>
          <p data-testid="rule-sms-length">
            <UiText>{letters} letters, {messages === 1 ? "1 SMS" : `${messages} SMS`} each
            {matched !== null && `. Last 30 days: about ${matched * messages} SMS`}.</UiText>
          </p>
        </div>
      )}
      {!works && <p className="text-sm text-warning-fg"><UiText>SMS isn&apos;t set up for this store yet, so this step will be skipped.</UiText></p>}
      <p className="text-sm text-fg-muted">
        <UiText>Sent from 9 in the morning to 9 at night, at most 2 a day to one phone.</UiText>
        {alsoSends && <> <UiText>The store&apos;s own SMS may go out at this moment too: see SMS messages.</UiText></>}
      </p>
    </>
  );
}
