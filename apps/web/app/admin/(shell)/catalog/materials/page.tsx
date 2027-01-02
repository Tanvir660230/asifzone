"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers3, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { EmptyState } from "@/components/admin/empty-state";
import { ListPage } from "@/components/admin/patterns/list-page";
import { DataTable, type DataTableColumn } from "@/components/admin/data-table";
import { useCanManageCatalog } from "@/hooks/use-can-manage-catalog";
import * as catalogApi from "@/lib/api/catalog";
import { describeApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

interface Draft {
  name: string;
  description: string;
  isArchived: boolean;
}

export default function MaterialsPage() {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const canManage = useCanManageCatalog();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const { data, isLoading, error: loadError, refetch } = useQuery({ queryKey: ["catalog-materials"], queryFn: catalogApi.listMaterials });
  const materials = data?.materials ?? [];

  const [editing, setEditing] = useState<catalogApi.MaterialRow | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>({ name: "", description: "", isArchived: false });
  const [error, setError] = useState<string | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["catalog-materials"] });

  const saveMutation = useMutation({
    mutationFn: () => {
      const input = { name: draft.name, description: draft.description };
      return editing && editing !== "new" ? catalogApi.updateMaterial(editing.id, { ...input, isArchived: draft.isArchived }) : catalogApi.createMaterial(input);
    },
    onSuccess: () => {
      refresh();
      toast.success(editing === "new" ? "Material created" : "Material saved");
      setEditing(null);
    },
    onError: (err) => setError(describeApiError(err, "Failed to save material")),
  });

  function openEditor(target: catalogApi.MaterialRow | "new") {
    setError(null);
    setEditing(target);
    setDraft(target === "new" ? { name: "", description: "", isArchived: false } : { name: target.name, description: target.description ?? "", isArchived: target.isArchived });
  }

  async function handleDelete(m: catalogApi.MaterialRow) {
    if (!(await confirm(fill(say("Delete “{name}”? This cannot be undone."), { name: m.name })))) return;
    try {
      await catalogApi.deleteMaterial(m.id);
      refresh();
      toast.success("Material deleted");
    } catch (err) {
      toast.error(describeApiError(err, "Failed to delete material"));
    }
  }

  const columns: DataTableColumn<catalogApi.MaterialRow>[] = [
      {
        id: "name",
        header: "Material",
        card: "title",
        cell: (m) => (
          <span className={cn("font-medium text-fg", m.isArchived && "text-fg-muted")}>
            {m.name} {m.isArchived && <Badge><UiText>Archived</UiText></Badge>}
          </span>
        ),
      },
      { id: "description", header: "Description", cell: (m) => <span className="text-fg-muted">{m.description ?? "—"}</span> },
      { id: "products", header: "Products", align: "right", className: "w-28", cell: (m) => <span className="tabular-nums text-fg-muted">{m.productCount}</span> },
    ];
  const rowActions = (row: catalogApi.MaterialRow) => [
    { label: "Edit", icon: Pencil, onSelect: () => openEditor(row) },
    { label: "Delete", icon: Trash2, destructive: true, onSelect: () => handleDelete(row) },
  ];

  return (
    <ListPage
      title="Materials"
      action={
        canManage && (
          <Button variant="brass" onClick={() => openEditor("new")}>
            <Plus size={16} /> Add material
          </Button>
        )
      }
      intro={
        <>
          <UiText>Materials products can be made of (&ldquo;Premium Cotton&rdquo;, &ldquo;Genuine Leather&rdquo;). On a product you combine them with
          percentages — 80% Cotton, 20% Polyester — or type a one-off custom material.</UiText>
        </>
      }
      footnote={!canManage && "Only the store owner can change catalog setup."}
    >
      <DataTable<catalogApi.MaterialRow>
        caption="Materials"
        columns={columns}
        rows={isLoading ? undefined : materials}
        getRowId={(row) => row.id}
        loading={isLoading}
        error={loadError}
        onRetry={() => void refetch()}
        empty={<EmptyState icon={Layers3} title="No materials yet" description="Add the materials your products are made from." variant="bordered" />}
        density="dense"
        onRowOpen={canManage ? openEditor : undefined}
        rowActions={canManage ? rowActions : undefined}
      />

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add material" : fill(say("Edit {name}"), { name: editing?.name ?? "" })} widthClassName="max-w-md">
        {error && <p className="mb-3 text-sm text-danger-fg"><UiText>{error}</UiText></p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor="mat-name">Name</Label>
            <Input id="mat-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Premium Cotton" required />
          </div>
          <div>
            <Label htmlFor="mat-desc">Description</Label>
            <Input id="mat-desc" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </div>
          {editing !== "new" && (
            <label className="flex items-center gap-2 text-sm text-fg">
              <Checkbox checked={draft.isArchived} onChange={(e) => setDraft({ ...draft, isArchived: e.target.checked })} />
              <UiText>Archived — can&rsquo;t be added to more products (existing products keep it)</UiText>
            </label>
          )}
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
