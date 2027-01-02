"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Copy, Pencil, Plus, Ruler, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Table } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { EmptyState } from "@/components/admin/empty-state";
import { ListPage } from "@/components/admin/patterns/list-page";
import { useCanManageCatalog } from "@/hooks/use-can-manage-catalog";
import * as catalogApi from "@/lib/api/catalog";
import { describeApiError } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { cn, ICON_BUTTON_HIT } from "@/lib/utils";
import { FitProfileEditor } from "@/components/admin/fit-profile-editor";
import type { FitProfile } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

interface Draft {
  name: string;
  description: string;
  unit: string;
  notes: string;
  columns: string[];
  rows: string[][];
  fit: FitProfile | null;
}

const NEW_DRAFT: Draft = { name: "", description: "", unit: "", notes: "", columns: ["Size", "Measurement"], rows: [["S", ""], ["M", ""], ["L", ""]], fit: null };

function ChartTable({ columns, rows }: { columns: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <Table data-no-stack="" className="border-collapse">
        <thead>
          <tr className="text-xs font-medium text-fg-muted">
            {columns.map((c, i) => (
              <th key={i} className="border-b border-line-subtle px-2 pb-2 first:pl-0">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c} className={cn("border-b border-surface-muted px-2 py-1.5 text-fg-muted first:pl-0", c === 0 && "font-medium text-fg")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

export default function SizeGuidesPage() {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const canManage = useCanManageCatalog();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const { data, isLoading } = useQuery({ queryKey: ["catalog-size-guides"], queryFn: catalogApi.listSizeGuides });
  const guides = data?.sizeGuides ?? [];

  const [editing, setEditing] = useState<catalogApi.SizeGuideRow | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(NEW_DRAFT);
  const [error, setError] = useState<string | null>(null);

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ["catalog-size-guides"] });
    queryClient.invalidateQueries({ queryKey: ["catalog-templates"] });
    queryClient.invalidateQueries({ queryKey: ["catalog-types"] });
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const input = { name: draft.name, description: draft.description, unit: draft.unit, notes: draft.notes, columns: draft.columns, rows: draft.rows, fit: draft.fit };
      return editing && editing !== "new" ? catalogApi.updateSizeGuide(editing.id, input) : catalogApi.createSizeGuide(input);
    },
    onSuccess: () => {
      refresh();
      toast.success(editing === "new" ? "Size guide created" : "Size guide saved");
      setEditing(null);
    },
    onError: (err) => setError(describeApiError(err, "Failed to save size guide")),
  });

  function openEditor(target: catalogApi.SizeGuideRow | "new") {
    setError(null);
    setEditing(target);
    setDraft(
      target === "new"
        ? NEW_DRAFT
        : {
            name: target.name,
            description: target.description ?? "",
            unit: target.unit ?? "",
            notes: target.notes ?? "",
            columns: [...target.columns],
            rows: target.rows.map((r) => [...r]),
            fit: target.fit ?? null,
          },
    );
  }

  async function run(action: () => Promise<unknown>, success: string) {
    try {
      await action();
      refresh();
      toast.success(success);
    } catch (err) {
      toast.error(describeApiError(err, "Action failed"));
    }
  }

  async function handleDelete(g: catalogApi.SizeGuideRow) {
    if (!(await confirm(fill(say("Delete “{name}”? This cannot be undone."), { name: g.name })))) return;
    await run(() => catalogApi.deleteSizeGuide(g.id), "Size guide deleted");
  }

  const setCell = (r: number, c: number, value: string) =>
    setDraft((d) => ({ ...d, rows: d.rows.map((row, ri) => (ri === r ? row.map((cell, ci) => (ci === c ? value : cell)) : row)) }));

  return (
    <ListPage
      title="Size guides"
      action={
        canManage && (
          <Button variant="brass" onClick={() => openEditor("new")}>
            <Plus size={16} /> Add size guide
          </Button>
        )
      }
    >

      <p className="mb-4 text-sm text-fg-muted">
        <UiText>Reusable size charts — a cap chart, a shoe chart, an apparel chart. Each can have its own columns. Attach one to a template so
        every product of that type shows it; a single product can still override it with its own table.</UiText>
      </p>

      {isLoading && <p className="text-fg-subtle"><UiText>Loading…</UiText></p>}
      {data && guides.length === 0 && <EmptyState icon={Ruler} title="No size guides yet" description="Create one, then attach it to a template." />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {guides.map((g) => (
          <div key={g.id} className={cn("ui-card p-4", g.isArchived && "opacity-60")}>
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h3 className="font-medium text-fg">
                  {g.name} {g.isArchived && <Badge><UiText>Archived</UiText></Badge>}
                </h3>
                <p className="text-xs text-fg-subtle">
                  {g.unit ? `${g.unit} · ` : ""}
                  <UiText>{countLabel(g.rows.length, "row")}{g.fit?.enabled ? " · Find my size on" : ""} · used by {g.templateCount} template{g.templateCount === 1 ? "" : "s"}</UiText>
                </p>
              </div>
              {canManage && (
                <div className="flex shrink-0 items-center gap-4 pr-2">
                  <button onClick={() => openEditor(g)} className={cn(ICON_BUTTON_HIT, "text-fg-muted hover:text-fg")} aria-label={fill(say("Edit {name}"), { name: g.name })}>
                    <Pencil size={16} />
                  </button>
                  <button onClick={() => run(() => catalogApi.duplicateSizeGuide(g.id), "Size guide duplicated")} className={cn(ICON_BUTTON_HIT, "text-fg-muted hover:text-fg")} aria-label={fill(say("Duplicate {name}"), { name: g.name })}>
                    <Copy size={16} />
                  </button>
                  <button
                    onClick={() => run(() => catalogApi.archiveSizeGuide(g.id, !g.isArchived), g.isArchived ? "Size guide restored" : "Size guide archived")}
                    className={cn(ICON_BUTTON_HIT, "text-fg-muted hover:text-fg")}
                    aria-label={g.isArchived ? fill(say("Restore {name}"), { name: g.name }) : fill(say("Archive {name}"), { name: g.name })}
                  >
                    {g.isArchived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                  </button>
                  <button onClick={() => handleDelete(g)} className={cn(ICON_BUTTON_HIT, "text-fg-muted hover:text-danger-fg")} aria-label={fill(say("Delete {name}"), { name: g.name })}>
                    <Trash2 size={16} />
                  </button>
                </div>
              )}
            </div>
            <ChartTable columns={g.columns} rows={g.rows.slice(0, 6)} />
            {g.rows.length > 6 && <p className="mt-1 text-xs text-fg-subtle"><UiText>+ {g.rows.length - 6} more rows</UiText></p>}
          </div>
        ))}
      </div>
      {!canManage && <p className="mt-3 text-xs text-fg-subtle"><UiText>Only the store owner can change catalog setup.</UiText></p>}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add size guide" : fill(say("Edit {name}"), { name: editing?.name ?? "" })} widthClassName="max-w-3xl">
        {error && <p className="mb-3 text-sm text-danger-fg"><UiText>{error}</UiText></p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="sg-name">Name</Label>
              <Input id="sg-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Cap size guide" required />
            </div>
            <div>
              <Label htmlFor="sg-unit">Unit label</Label>
              <Input id="sg-unit" value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} placeholder="cm, inch, cm (foot length)" />
            </div>
          </div>
          <div>
            <Label htmlFor="sg-desc">Description (admin only)</Label>
            <Input id="sg-desc" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <Label>Chart</Label>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setDraft((d) => ({ ...d, columns: [...d.columns, `Column ${d.columns.length + 1}`], rows: d.rows.map((r) => [...r, ""]) }))}>
                  + Column
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setDraft((d) => ({ ...d, rows: [...d.rows, new Array(d.columns.length).fill("")] }))}>
                  + Row
                </Button>
              </div>
            </div>
            <div className="ui-card overflow-x-auto p-2">
              <Table data-no-stack="" className="border-collapse">
                <thead>
                  <tr>
                    {draft.columns.map((col, c) => (
                      <th key={c} className="border-b border-line-subtle p-1.5">
                        <div className="flex items-center gap-1">
                          <Input value={col} className="h-8 text-xs font-semibold" aria-label={say(`Column ${c + 1} heading`)} onChange={(e) => setDraft((d) => ({ ...d, columns: d.columns.map((x, i) => (i === c ? e.target.value : x)) }))} />
                          {draft.columns.length > 1 && (
                            <button type="button" className="px-1 text-xs text-danger-fg" aria-label={fill(say("Remove column {name}"), { name: col })} onClick={() => setDraft((d) => ({ ...d, columns: d.columns.filter((_, i) => i !== c), rows: d.rows.map((r) => r.filter((_, i) => i !== c)) }))}>
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                    ))}
                    <th className="w-8 border-b border-line-subtle" />
                  </tr>
                </thead>
                <tbody>
                  {draft.rows.map((row, r) => (
                    <tr key={r}>
                      {row.map((cell, c) => (
                        <td key={c} className="border-b border-surface-muted p-1.5">
                          <Input value={cell} className="h-8 text-xs" aria-label={`${say(`Row ${r + 1}`)}, ${draft.columns[c]}`} onChange={(e) => setCell(r, c, e.target.value)} />
                        </td>
                      ))}
                      <td className="border-b border-surface-muted text-center">
                        {draft.rows.length > 1 && (
                          <button type="button" className="text-xs font-bold text-danger-fg" aria-label={say(`Remove row ${r + 1}`)} onClick={() => setDraft((d) => ({ ...d, rows: d.rows.filter((_, i) => i !== r) }))}>
                            ×
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </div>

          <div>
            <Label htmlFor="sg-notes">Notes shown under the chart</Label>
            <Textarea id="sg-notes" rows={2} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="e.g. Measure around the widest part of your head…" />
          </div>

          <FitProfileEditor value={draft.fit} onChange={(fit) => setDraft((d) => ({ ...d, fit }))} chartSizes={draft.rows.map((r) => r[0] ?? "")} />

          <div>
            <Label>Preview (as customers see it)</Label>
            <div className="ui-card p-4">
              <p className="mb-3 text-xs text-fg-muted">All measurements are in {draft.unit || "inches"}.</p>
              <ChartTable columns={draft.columns} rows={draft.rows} />
              {draft.notes && <p className="mt-3 whitespace-pre-line text-xs text-fg-muted">{draft.notes}</p>}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="brass" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </Modal>
      {confirmDialog}
    </ListPage>
  );
}
