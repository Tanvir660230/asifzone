"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { type UpdateSocialLinkInput } from "@clothing-brand/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as socialLinksApi from "@/lib/api/admin-social-links";
import { ApiError } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { UiText } from "@/components/ui/ui-text";

/** wa.me and api.whatsapp.com/send?phone= are the two URL shapes admins tend to paste (or that this
 * form itself writes) — read whichever one is there back out to a plain number for editing. */
function phoneFromWhatsAppUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.searchParams.has("phone")) return parsed.searchParams.get("phone") ?? "";
    return parsed.pathname.replace(/^\/+/, "");
  } catch {
    return "";
  }
}

function whatsAppUrlFromPhone(phone: string): string {
  return `https://wa.me/${phone.replace(/[^\d]/g, "")}`;
}

/** Self-contained number + on/off control for the WhatsApp contact button. Saves straight to its
 * backing SocialLink record (platform WHATSAPP) rather than through the main settings form, since
 * that's a separate resource/mutation — full add/reorder/remove for every platform still lives on
 * the Social Links page, this is just a shortcut for the one platform the contact widget needs. */
export function WhatsAppQuickConfig() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin-social-links"], queryFn: socialLinksApi.listSocialLinks });
  const link = data?.links.find((l) => l.platform === "WHATSAPP");
  const [number, setNumber] = useState("");
  const [numberDirty, setNumberDirty] = useState(false);

  useEffect(() => {
    if (!numberDirty) setNumber(link ? phoneFromWhatsAppUrl(link.url) : "");
  }, [link, numberDirty]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["admin-social-links"] });
  const createMutation = useMutation({ meta: { reportedByCaller: true }, mutationFn: socialLinksApi.createSocialLink, onSuccess: invalidate });
  const updateMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: ({ id, ...input }: { id: string } & UpdateSocialLinkInput) => socialLinksApi.updateSocialLink(id, input),
    onSuccess: invalidate,
  });
  const saving = createMutation.isPending || updateMutation.isPending;
  const active = link?.isActive ?? false;

  async function saveNumber() {
    if (number.trim() === "") {
      toast.error("Enter a WhatsApp number first");
      return;
    }
    try {
      const url = whatsAppUrlFromPhone(number);
      if (link) await updateMutation.mutateAsync({ id: link.id, url });
      else await createMutation.mutateAsync({ platform: "WHATSAPP", url, isActive: true, sortOrder: 0 });
      setNumberDirty(false);
      toast.success("WhatsApp number saved");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to save WhatsApp number");
    }
  }

  async function toggleEnabled(checked: boolean) {
    if (!link) {
      if (!checked) return;
      if (number.trim() === "") {
        toast.error("Enter a WhatsApp number first");
        return;
      }
      await createMutation.mutateAsync({ platform: "WHATSAPP", url: whatsAppUrlFromPhone(number), isActive: true, sortOrder: 0 });
      return;
    }
    await updateMutation.mutateAsync({ id: link.id, isActive: checked });
  }

  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant={active ? "success" : "neutral"}><UiText>{active ? "Visible on store" : "Hidden"}</UiText></Badge>
          <Link href="/admin/social-links" className="text-xs text-fg-muted underline underline-offset-2 hover:text-fg">
            <UiText>All social links</UiText>
          </Link>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-fg-muted"><UiText>Show on storefront</UiText></span>
          <Switch aria-label="Show WhatsApp on storefront" checked={active} onChange={toggleEnabled} disabled={saving} />
        </div>
      </div>

      <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-[1fr_auto]">
        <div>
          <Label htmlFor="whatsappNumber">WhatsApp number</Label>
          <Input
            id="whatsappNumber"
            placeholder="8801XXXXXXXXX"
            value={number}
            onChange={(e) => {
              setNumber(e.target.value);
              setNumberDirty(true);
            }}
          />
        </div>
        <Button type="button" variant="outline" onClick={saveNumber} disabled={saving || (!numberDirty && Boolean(link))}>
          {saving ? "Saving…" : "Save number"}
        </Button>
      </div>
    </div>
  );
}

/** Shown under a payment gateway whose credentials aren't set yet. */
export function IntegrationsHint() {
  return (
    <p className="mt-1 text-xs text-warning-fg">
      <UiText>Not connected yet</UiText> —{" "}
      <Link href="/admin/settings?pane=integrations" className="underline underline-offset-2">
        <UiText>add its keys in Integrations</UiText>
      </Link>
      .
    </p>
  );
}
