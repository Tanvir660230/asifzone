"use client";

import { type RefObject, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Settings2 } from "lucide-react";
import { CUSTOMER_SMS_VARIABLES, renderCustomerSmsTemplate } from "@clothing-brand/shared";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TemplateManagerModal } from "@/components/admin/template-manager-modal";
import * as smsTemplatesApi from "@/lib/api/sms-templates";
import { formatPrice, formatStoreDate } from "@/lib/format";
import { publicRuntimeConfig } from "@/lib/runtime-config";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

interface PreviewContext {
  name: string;
  phone?: string | null;
  totalSpent?: number;
  lastOrderAt?: string | null;
}

interface SmsComposerProps {
  value: string;
  onChange: (value: string) => void;
  /** When set, renders a live preview of the message with this customer's variables filled in. */
  previewContext?: PreviewContext;
  previewLabel?: string;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  maxLength?: number;
}

/** Template picker + {{variable}} insert chips + textarea + live preview — shared by the customer
 * drawer's individual Send SMS card and the customer list's bulk-send modal, so both compose the
 * same way against the same reusable SmsTemplate rows. */
export function SmsComposer({
  value,
  onChange,
  previewContext,
  previewLabel,
  textareaRef,
  maxLength = 1000,
}: SmsComposerProps) {
  const say = useUiWords();
  const [manageOpen, setManageOpen] = useState(false);
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? internalRef;

  const { data } = useQuery({ queryKey: ["sms-templates"], queryFn: smsTemplatesApi.listSmsTemplates });
  const templates = data?.templates ?? [];

  function insertToken(token: string) {
    const el = ref.current;
    if (!el) {
      onChange(value + token);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    onChange(value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = start + token.length;
    });
  }

  const preview = useMemo(() => {
    if (!previewContext || !value.trim()) return null;
    return renderCustomerSmsTemplate(value, {
      customerName: previewContext.name,
      firstName: previewContext.name.split(" ")[0] || previewContext.name,
      phone: previewContext.phone ?? "",
      totalSpent: formatPrice(previewContext.totalSpent ?? 0),
      lastOrder: previewContext.lastOrderAt
        ? formatStoreDate(previewContext.lastOrderAt, { year: "numeric", month: "long", day: "numeric" })
        : "no orders yet",
      website: publicRuntimeConfig().siteUrl,
    });
  }, [value, previewContext]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select
          className="h-8 w-48"
          value=""
          onChange={(e) => {
            const t = templates.find((t) => t.id === e.target.value);
            if (t) onChange(t.body);
          }}
        >
          <option value=""><UiText>Use a template…</UiText></option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
        <button
          type="button"
          onClick={() => setManageOpen(true)}
          className="flex items-center gap-1 text-xs text-fg-muted hover:text-fg"
        >
          <Settings2 size={12} /> <UiText>Manage templates</UiText>
        </button>
      </div>

      <div className="flex flex-wrap gap-1">
        {CUSTOMER_SMS_VARIABLES.map((v) => (
          <button
            key={v.token}
            type="button"
            onClick={() => insertToken(v.token)}
            title={fill(say("Insert {name}"), { name: v.label })}
            className="rounded-full border border-line px-2 py-0.5 text-xs text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
          >
            {v.token}
          </button>
        ))}
      </div>

      <Textarea
        ref={ref}
        rows={3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={maxLength}
        placeholder="Type a message, or pick a template above…"
      />
      <div className="text-right text-xs text-fg-subtle">
        {value.length}/{maxLength}
      </div>

      {preview && (
        <div className="rounded-lg border border-info-line bg-info-soft p-3 text-sm text-fg">
          <p className="mb-1 text-xs font-medium text-info-fg">
            <UiText>Preview{previewLabel ? ` — ${previewLabel}` : ""}</UiText>
          </p>
          {preview}
        </div>
      )}

      <TemplateManagerModal open={manageOpen} onClose={() => setManageOpen(false)} />
    </div>
  );
}
