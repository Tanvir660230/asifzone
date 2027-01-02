"use client";

import { Table, TableContainer, TableHead, TableHeaderCell } from "@/components/ui/table";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageOff, RotateCcw, Trash2 } from "lucide-react";
import { ListPage } from "@/components/admin/patterns/list-page";
import { SummaryStrip } from "@/components/admin/summary-strip";
import { EmptyState } from "@/components/admin/empty-state";
import { TableSkeleton } from "@/components/admin/table-skeleton";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { useCapabilities } from "@/hooks/use-capability";
import { formatStoreDate, countLabel } from "@/lib/format";
import { resolveImageUrl } from "@/lib/image-url";
import * as storageApi from "@/lib/api/storage";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function daysLeft(iso: string) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / (24 * 60 * 60 * 1000)));
}

const FOLDER_LABEL: Record<string, string> = {
  products: "Product",
  banners: "Banner",
  categories: "Category",
  editor: "Text editor",
  branding: "Branding",
  "payment-methods": "Payment method",
};

function folderOf(filePath: string) {
  const folder = filePath.split("/")[0] ?? "";
  return FOLDER_LABEL[folder] ?? folder;
}

export default function StoragePage() {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();
  const { can, ready: adminReady } = useCapabilities();
  const canManage = can("settings.manage");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const unusedQuery = useQuery({ queryKey: ["storage", "unused"], queryFn: storageApi.getUnusedUploads, enabled: canManage });
  const trashQuery = useQuery({ queryKey: ["storage", "trash"], queryFn: storageApi.listTrash, enabled: canManage });
  const report = unusedQuery.data;

  const selectedBytes = useMemo(
    () => report?.unused.filter((f) => selected.has(f.path)).reduce((sum, f) => sum + f.size, 0) ?? 0,
    [report, selected],
  );

  function refresh() {
    setSelected(new Set());
    void queryClient.invalidateQueries({ queryKey: ["storage"] });
  }

  const trashMutation = useMutation({
    mutationFn: storageApi.moveUnusedToTrash,
    onSuccess: (res) => {
      toast.success(fill(say(`${countLabel(res.moved, "file")} moved to trash ({size})`), { size: formatBytes(res.bytes) }));
      refresh();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const restoreMutation = useMutation({
    mutationFn: storageApi.restoreTrashBatch,
    onSuccess: (res) => {
      toast.success(
        res.skipped.length ? `${res.restored} restored, ${res.skipped.length} skipped` : `${countLabel(res.restored, "file")} restored`,
      );
      refresh();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  async function handleTrash() {
    const paths = [...selected];
    const ok = await confirm(
      fill(say(`Move ${countLabel(paths.length, "unused file")} ({size}) to trash? They stop being served right away, but can be restored from the trash below for 30 days.`), { size: formatBytes(selectedBytes) }),
      "Move to trash",
    );
    if (ok) trashMutation.mutate(paths);
  }

  function toggle(filePath: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  }

  const allSelected = Boolean(report?.unused.length) && selected.size === report?.unused.length;

  if (adminReady && !canManage) {
    return (
      <ListPage title="Storage">
        <p className="text-sm text-fg-muted"><UiText>Only store owners can clean up uploaded files.</UiText></p>
      </ListPage>
    );
  }

  return (
    <ListPage title="Storage">
      {dialog}
      <p data-page-intro="" className="-mt-3 mb-4 max-w-3xl text-sm text-fg-muted">
        <UiText>Images uploaded to the site that nothing uses any more — an old banner, a replaced category image, a photo removed
        from a description, or an upload that was never saved. A file counts as in use if it appears anywhere in the store&apos;s
        data, including past orders and email campaigns. Uploads from the last {report?.graceDays ?? 7} days are never listed.</UiText>
      </p>

      <SummaryStrip
        className="mb-6"
        loading={!report}
        figures={[
          { label: "Uploaded files", value: report ? `${report.totalFiles} · ${formatBytes(report.totalBytes)}` : "—" },
          { label: "Unused", value: report ? `${report.unused.length} · ${formatBytes(report.unusedBytes)}` : "—", tone: report && report.unused.length > 0 ? "warning" : "default" },
          { label: "In trash", value: trashQuery.data ? `${trashQuery.data.reduce((n, b) => n + b.files.length, 0)} files` : "—" },
        ]}
      />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="ui-subheading"><UiText>Unused files</UiText></h2>
        <Button variant="destructive" size="sm" disabled={selected.size === 0 || trashMutation.isPending} onClick={handleTrash}>
          <Trash2 size={14} />
          {trashMutation.isPending ? "Moving…" : `Move ${selected.size || ""} to trash`}
        </Button>
      </div>

      <TableContainer className="mb-8">
        <Table>
            <TableHead>
              <tr>
                <TableHeaderCell className="w-10">
                  <Checkbox
                    aria-label={say("Select all")}
                    checked={allSelected}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(report?.unused.map((f) => f.path)))}
                  />
                </TableHeaderCell>
                <TableHeaderCell>Preview</TableHeaderCell>
                <TableHeaderCell>Type</TableHeaderCell>
                <TableHeaderCell>File</TableHeaderCell>
                <TableHeaderCell>Size</TableHeaderCell>
                <TableHeaderCell>Uploaded</TableHeaderCell>
              </tr>
            </TableHead>
            <tbody>
              {unusedQuery.isLoading && <TableSkeleton rows={6} cols={6} />}
              {!unusedQuery.isLoading && report?.unused.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-0">
                    <EmptyState icon={ImageOff} title="No unused files" description="Every uploaded image is in use." />
                  </td>
                </tr>
              )}
              {report?.unused.map((file) => (
                <tr key={file.path} className="ui-table-row">
                  <td className="px-4 py-2">
                    <Checkbox aria-label={fill(say("Select {name}"), { name: file.path })} checked={selected.has(file.path)} onChange={() => toggle(file.path)} />
                  </td>
                  <td className="px-4 py-2">
                    <a href={resolveImageUrl(`/uploads/${file.path}`)} target="_blank" rel="noreferrer" className="block h-12 w-12 overflow-hidden rounded bg-surface-muted">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={resolveImageUrl(`/uploads/${file.path}`)} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </a>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-fg"><UiText>{folderOf(file.path)}</UiText></td>
                  <td className="max-w-[18rem] truncate px-4 py-2 text-fg-muted" title={file.path}>
                    {file.path}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-fg-muted">{formatBytes(file.size)}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-fg-muted">{formatStoreDate(file.modifiedAt)}</td>
                </tr>
              ))}
            </tbody>
        </Table>
      </TableContainer>

      <h2 className="ui-subheading mb-3"><UiText>Trash</UiText></h2>
      <p className="-mt-2 mb-3 text-sm text-fg-muted"><UiText>Restore a batch to put its files back exactly where they were. Each batch is deleted for good after 30 days.</UiText></p>
      <div className="ui-card overflow-hidden">
        {trashQuery.data?.length === 0 && <EmptyState icon={Trash2} title="Trash is empty" />}
        {trashQuery.data?.map((batch) => (
          <div key={batch.batch} className="flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle px-4 py-3 first:border-t-0">
            <div className="text-sm">
              <div className="font-medium text-fg">
                <UiText>{countLabel(batch.files.length, "file")}</UiText> · {formatBytes(batch.bytes)}
              </div>
              <div className="text-fg-muted">
                {fill(say("Moved {date}"), { date: formatStoreDate(batch.movedAt) })} · {say(`deleted for good in ${countLabel(daysLeft(batch.expiresAt), "day")}`)}
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={restoreMutation.isPending}
              onClick={() => restoreMutation.mutate(batch.batch)}
            >
              <RotateCcw size={14} />
              Restore
            </Button>
          </div>
        ))}
      </div>
    </ListPage>
  );
}
