"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Send, XCircle, Pencil, Trash2 } from "lucide-react";
import { createCampaignSchema, type Campaign, type CreateCampaignInput } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { EmptyState } from "@/components/ui/empty-state";
import { ListPage } from "@/components/admin/patterns/list-page";
import { DataTable, type DataTableColumn, type DataTableRowAction } from "@/components/admin/data-table";
import * as campaignsApi from "@/lib/api/admin-campaigns";
import { formatCount, formatStoreDateTime, CAMPAIGN_CHANNEL_LABEL } from "@/lib/format";
import { uploadEditorImage } from "@/lib/api/uploads";
import { ApiError } from "@/lib/api-client";
import { useProviderCapabilities } from "@/hooks/use-provider-capabilities";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

// Tiptap + its ~9 sub-packages are large and admin-only — split out of the main bundle and only
// fetched once an EMAIL campaign's body field actually renders it (see below).
const RichTextEditor = dynamic(
  () => import("@/components/admin/rich-text-editor").then((m) => m.RichTextEditor),
  { ssr: false },
);

const CHANNEL_LABEL = CAMPAIGN_CHANNEL_LABEL;

const STATUS_VARIANT: Record<Campaign["status"], "neutral" | "success" | "info" | "warning" | "danger" | "accent"> = {
  DRAFT: "neutral",
  SCHEDULED: "info",
  SENDING: "accent",
  SENT: "success",
  FAILED: "danger",
};

const SEGMENT_OPTIONS: Array<{ value: CreateCampaignInput["segmentType"]; label: string }> = [
  { value: "ALL_CUSTOMERS", label: "All customers" },
  { value: "NEWSLETTER_SUBSCRIBERS", label: "Newsletter subscribers" },
  { value: "CUSTOMERS_WITH_ORDERS", label: "Customers with at least one order" },
  { value: "CUSTOMERS_NO_ORDER_30D", label: "No order in the last 30 days" },
  // Retention (bought = delivered): bring back the quiet ones, thank the loyal ones, turn a first order into a second.
  { value: "WIN_BACK", label: "Win back — bought before, quiet 60 days" },
  { value: "REPEAT_BUYERS", label: "Repeat buyers — 2+ delivered orders" },
  { value: "SECOND_ORDER_NUDGE", label: "Second order — one order 14–60 days ago" },
];

export default function CampaignsPage() {
  const t = useUiWords();
  const channels = useProviderCapabilities(); // Phase 12 D-4: a channel without a configured provider can't be chosen
  const queryClient = useQueryClient();
  const { data, isLoading, error: loadError, refetch } = useQuery({ queryKey: ["admin-campaigns"], queryFn: () => campaignsApi.listCampaigns() });
  const [showCompose, setShowCompose] = useState(false);
  const [editing, setEditing] = useState<Campaign | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirmDialog();

  function invalidate() {
    return queryClient.invalidateQueries({ queryKey: ["admin-campaigns"] });
  }

  const createMutation = useMutation({ meta: { reportedByCaller: true }, mutationFn: campaignsApi.createCampaign, onSuccess: invalidate });
  const updateMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: ({ id, input }: { id: string; input: CreateCampaignInput }) => campaignsApi.updateCampaign(id, input),
    onSuccess: invalidate,
  });
  const deleteMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: campaignsApi.deleteCampaign,
    onSuccess: () => {
      invalidate();
      toast.success("Campaign deleted");
    },
  });
  const sendMutation = useMutation({
    mutationFn: campaignsApi.sendCampaignNow,
    onSuccess: () => {
      invalidate();
      toast.success("Campaign is sending");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to send campaign"),
  });
  const cancelScheduleMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: campaignsApi.cancelCampaignSchedule,
    onSuccess: () => {
      invalidate();
      toast.success("Schedule cancelled");
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    control,
    formState: { errors, isSubmitting },
  } = useForm<CreateCampaignInput>({
    resolver: zodResolver(createCampaignSchema),
    defaultValues: { channel: "EMAIL", segmentType: "ALL_CUSTOMERS" },
  });
  const channel = watch("channel");
  const segmentType = watch("segmentType");
  // Before sending: how many are in the audience, and how many this channel may reach (consent, number, subscription).
  const audience = useQuery({
    queryKey: ["campaign-audience", segmentType, channel],
    queryFn: () => campaignsApi.getCampaignAudience(segmentType, channel),
    enabled: Boolean(segmentType && channel),
    staleTime: 60_000,
  });

  function openCreate() {
    setEditing(null);
    reset({ channel: "EMAIL", segmentType: "ALL_CUSTOMERS", name: "", subject: "", body: "" });
    setError(null);
    setShowCompose(true);
  }

  function openEdit(campaign: Campaign) {
    setEditing(campaign);
    reset({
      name: campaign.name,
      channel: campaign.channel,
      subject: campaign.subject ?? "",
      body: campaign.body,
      segmentType: (campaign.segment?.filter.type as CreateCampaignInput["segmentType"]) ?? "ALL_CUSTOMERS",
    });
    setError(null);
    setShowCompose(true);
  }

  async function onSubmit(values: CreateCampaignInput) {
    setError(null);
    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, input: values });
      } else {
        await createMutation.mutateAsync(values);
      }
      setShowCompose(false);
      reset();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save campaign");
    }
  }

  async function handleDelete(campaign: Campaign) {
    if (!(await confirm(fill(t("Delete the campaign {name}? This can't be undone."), { name: campaign.name })))) return;
    await deleteMutation.mutateAsync(campaign.id);
  }

  async function handleSendNow(campaign: Campaign) {
    if (!(await confirm(fill(t("Send {name} now to its full audience?"), { name: campaign.name })))) return;
    await sendMutation.mutateAsync(campaign.id);
  }

  const statusBadge = (c: Campaign) => <Badge variant={STATUS_VARIANT[c.status]}><UiText>{c.status.charAt(0) + c.status.slice(1).toLowerCase()}</UiText></Badge>;
  const whenLabel = (c: Campaign) =>
    c.sentAt ? `Sent ${formatStoreDateTime(c.sentAt)}` : c.scheduledAt ? `Goes ${formatStoreDateTime(c.scheduledAt)}` : `Made ${formatStoreDateTime(c.createdAt)}`;
  const audienceLabel = (c: Campaign) => c.segment?.name.split(" — ")[1] ?? "Chosen customers";
  const columns: DataTableColumn<Campaign>[] = [
    {
      id: "name",
      header: "Name",
      card: "title",
      // On a phone card (design wave D12) the name carries the rest in two quiet lines instead of a label grid.
      cell: (c) => (
        <span className="block min-w-0">
          <span className="flex items-center justify-between gap-2">
            <span className="truncate font-medium text-fg">{c.name}</span>
            <span className="shrink-0 md:hidden">{statusBadge(c)}</span>
          </span>
          <span className="mt-0.5 block text-sm text-fg-muted md:hidden">
            <UiText>{[CHANNEL_LABEL[c.channel] ?? c.channel, `${c.recipientCount} recipient${c.recipientCount === 1 ? "" : "s"}`, audienceLabel(c)].join(" · ")}</UiText>
          </span>
          <span className="block text-xs tabular-nums text-fg-subtle md:hidden"><UiText>{whenLabel(c)}</UiText></span>
        </span>
      ),
    },
    { id: "channel", header: "Channel", card: "hidden", cell: (c) => <span className="text-fg-muted"><UiText>{CHANNEL_LABEL[c.channel] ?? c.channel}</UiText></span> },
    // A message sent from the customer list has no saved audience: it went to the customers picked there.
    { id: "audience", header: "Audience", card: "hidden", cell: (c) => <span className="text-fg-muted"><UiText>{audienceLabel(c)}</UiText></span> },
    { id: "recipients", header: "Recipients", align: "right", className: "w-28", card: "hidden", cell: (c) => <span className="tabular-nums text-fg-muted">{c.recipientCount}</span> },
    { id: "status", header: "Status", card: "hidden", cell: statusBadge },
    { id: "scheduled", header: "When", card: "hidden", cell: (c) => <span className="text-fg-muted tabular-nums"><UiText>{whenLabel(c)}</UiText></span> },
  ];
  const rowActions = (c: Campaign): DataTableRowAction<Campaign>[] => [
    ...(c.status === "DRAFT" || c.status === "SCHEDULED" ? [{ label: "Send now", icon: Send, onSelect: () => void handleSendNow(c) }] : []),
    ...(c.status === "DRAFT" ? [{ label: "Edit", icon: Pencil, onSelect: () => openEdit(c) }] : []),
    ...(c.status === "SCHEDULED" ? [{ label: "Cancel schedule", icon: XCircle, destructive: true, onSelect: () => void cancelScheduleMutation.mutateAsync(c.id) }] : []),
    ...(c.status === "DRAFT" ? [{ label: "Delete", icon: Trash2, destructive: true, onSelect: () => void handleDelete(c) }] : []),
  ];

  return (
    <ListPage
      title="Campaigns"
      description="Send one message to a group of customers, now or at a set time. Order messages (confirmed, shipped) are not sent from here."
      action={
        <Button variant="brass" onClick={openCreate}>
          <Plus size={16} /> New campaign
        </Button>
      }
    >
      <DataTable<Campaign>
        caption={t("Campaigns")}
        columns={columns}
        rows={isLoading ? undefined : data?.items}
        getRowId={(row) => row.id}
        loading={isLoading}
        error={loadError}
        onRetry={() => void refetch()}
        empty={<EmptyState icon={Send} title="No campaigns yet" description="Send an SMS or email to a group of customers, now or at a set time." variant="bordered" />}
        density="dense"
        onRowOpen={(c) => c.status === "DRAFT" && openEdit(c)}
        rowActions={rowActions}
      />

      <Modal open={showCompose} onClose={() => setShowCompose(false)} title={editing ? "Edit campaign" : "New campaign"}>
        {error && <p className="mb-3 text-sm text-danger-fg"><UiText>{error}</UiText></p>}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label htmlFor="name">Name</Label>
            <Input id="name" placeholder="August restock announcement" {...register("name")} />
            {errors.name && <p className="ui-field-error"><UiText>{errors.name.message}</UiText></p>}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="channel">Channel</Label>
              <Select id="channel" {...register("channel")}>
                <option value="EMAIL" disabled={!channels.email}><UiText>{channels.loaded && !channels.email ? "Email (not configured)" : "Email"}</UiText></option>
                <option value="SMS" disabled={!channels.sms}><UiText>{channels.loaded && !channels.sms ? "SMS (not configured)" : "SMS"}</UiText></option>
                <option value="PUSH" disabled={!channels.push}><UiText>{channels.loaded && !channels.push ? "Push notification (not configured)" : "Push notification"}</UiText></option>
              </Select>
            </div>
            <div>
              <Label htmlFor="segmentType">Audience</Label>
              <Select id="segmentType" {...register("segmentType")}>
                {SEGMENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.label)}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <p className="-mt-2 text-sm text-fg-muted" aria-live="polite" data-testid="campaign-audience">
            <UiText>{audience.isLoading
              ? "Counting the audience…"
              : audience.isError
                ? "Couldn't count the audience right now."
                : audience.data
                  ? audience.data.customers === 0
                    ? "Nobody is in this audience yet."
                    : `${formatCount(audience.data.customers)} ${audience.data.customers === 1 ? "customer" : "customers"} — ${formatCount(audience.data.reachable)} can get this ${channel === "SMS" ? "SMS (agreed to offers by SMS)." : channel === "EMAIL" ? "email (agreed to offers by email)." : "push notification."}`
                  : null}</UiText>
          </p>

          <div>
            <Label htmlFor="subject">Subject / title</Label>
            <Input id="subject" placeholder="Used as the email subject or push title" {...register("subject")} />
          </div>

          <div>
            <Label htmlFor="body">Message</Label>
            {channel === "EMAIL" ? (
              <Controller
                name="body"
                control={control}
                render={({ field }) => (
                  <RichTextEditor value={field.value ?? ""} onChange={field.onChange} uploadImage={uploadEditorImage} />
                )}
              />
            ) : (
              <Textarea
                id="body"
                rows={6}
                placeholder={channel === "SMS" ? "Plain text — keep it short" : "Plain text"}
                {...register("body")}
              />
            )}
            {errors.body && <p className="ui-field-error"><UiText>{errors.body.message}</UiText></p>}
          </div>

          {!editing && (
            <div>
              <Label htmlFor="scheduledAt">Schedule for (optional)</Label>
              <Input id="scheduledAt" type="datetime-local" {...register("scheduledAt")} />
              <p className="mt-1 text-xs text-fg-subtle"><UiText>Leave blank to save as a draft you can send later.</UiText></p>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setShowCompose(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brass" disabled={isSubmitting}>
              {isSubmitting ? "Saving…" : editing ? "Save changes" : "Save campaign"}
            </Button>
          </div>
        </form>
      </Modal>
      {confirmDialog}
    </ListPage>
  );
}
