"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RotateCcw, Trash2, ArchiveX, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { Category, CreateCategoryInput, ReorderCategoriesInput } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableMessageRow, TableRow } from "@/components/ui/table";
import { Modal } from "@/components/ui/modal";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { CategoryForm } from "@/components/admin/category-form";
import { CategoryTree } from "@/components/admin/category-tree";
import { ListPage } from "@/components/admin/patterns/list-page";
import * as categoriesApi from "@/lib/api/categories";
import { ApiError } from "@/lib/api-client";
import { useCapability } from "@/hooks/use-capability";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import { SegmentedControl } from "@/components/ui/tabs";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

export default function CategoriesPage() {
  const t = useUiWords();
  const queryClient = useQueryClient();
  const canPurge = useCapability("catalog.purge"); // PD-10.1: permanent delete is OWNER-only
  const canSeeStock = useCapability("inventory.view");
  const [tab, setTab] = useState<"active" | "trash">("active");
  const CATEGORIES_KEY = ["categories", tab] as const;
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: CATEGORIES_KEY,
    queryFn: () => categoriesApi.listCategories({ trashed: tab === "trash" }),
  });
  const { data: stockData } = useQuery({
    queryKey: ["categories", "stock-map"],
    queryFn: categoriesApi.getCategoryStockMap,
    enabled: tab === "active" && canSeeStock,
  });
  // Wide screens: tree + inspector, the selection in the URL (?category=<id> | new). Phones: the same form in a modal.
  const wide = useMediaQuery("(min-width: 1024px)");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [editingState, setEditingState] = useState<Category | "new" | null>(null);
  const [newParentId, setNewParentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const categories = data?.categories ?? [];
  const selectedParam = searchParams.get("category");
  const editing: Category | "new" | null = wide
    ? selectedParam === "new"
      ? "new"
      : (categories.find((c) => c.id === selectedParam) ?? null)
    : editingState;
  function setEditing(next: Category | "new" | null) {
    if (!wide) return setEditingState(next);
    const q = new URLSearchParams(searchParams.toString());
    if (next === null) q.delete("category");
    else q.set("category", next === "new" ? "new" : next.id);
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: ["categories"] });
  }

  const createMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: categoriesApi.createCategory,
    onSuccess: invalidateAll,
  });
  const updateMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: ({ id, input }: { id: string; input: CreateCategoryInput }) =>
      categoriesApi.updateCategory(id, input),
    onSuccess: invalidateAll,
  });
  const deleteMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: categoriesApi.deleteCategory,
    onSuccess: () => {
      invalidateAll();
      toast.success("Moved to Trash");
    },
  });
  const restoreMutation = useMutation({
    mutationFn: categoriesApi.restoreCategory,
    onSuccess: () => {
      invalidateAll();
      toast.success("Category restored");
    },
  });
  const permanentDeleteMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: categoriesApi.permanentlyDeleteCategory,
    onSuccess: () => {
      invalidateAll();
      toast.success("Category permanently deleted");
    },
  });

  // Instant feedback on the switch, not a spinner — the cache is patched immediately and only
  // rolled back if the PATCH actually fails, so toggling a category on/off feels free.
  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      categoriesApi.updateCategory(id, { isActive }),
    onMutate: async ({ id, isActive }) => {
      await queryClient.cancelQueries({ queryKey: CATEGORIES_KEY });
      const previous = queryClient.getQueryData<{ categories: Category[] }>(CATEGORIES_KEY);
      queryClient.setQueryData<{ categories: Category[] } | undefined>(CATEGORIES_KEY, (old) =>
        old ? { categories: old.categories.map((c) => (c.id === id ? { ...c, isActive } : c)) } : old,
      );
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(CATEGORIES_KEY, context.previous);
      toast.error("Failed to update category status");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: CATEGORIES_KEY }),
  });

  // Same optimistic pattern for drag reorder — the tree re-sorts the instant you drop, the network
  // call just makes it durable.
  const reorderMutation = useMutation({
    mutationFn: (input: ReorderCategoriesInput) => categoriesApi.reorderCategories(input),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: CATEGORIES_KEY });
      const previous = queryClient.getQueryData<{ categories: Category[] }>(CATEGORIES_KEY);
      const nextSortOrder = new Map(input.items.map((item) => [item.id, item.sortOrder]));
      queryClient.setQueryData<{ categories: Category[] } | undefined>(CATEGORIES_KEY, (old) =>
        old
          ? { categories: old.categories.map((c) => (nextSortOrder.has(c.id) ? { ...c, sortOrder: nextSortOrder.get(c.id)! } : c)) }
          : old,
      );
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(CATEGORIES_KEY, context.previous);
      toast.error("Failed to save the new order");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: CATEGORIES_KEY }),
  });

  // Drag-and-drop reparent — optimistically flips the moved category's parentId so the tree jumps
  // to its new spot immediately; onSettled always refetches for the authoritative sortOrder.
  const moveMutation = useMutation({
    mutationFn: ({ id, newParentId, sortOrder }: { id: string; newParentId: string; sortOrder: number }) =>
      categoriesApi.moveCategory(id, { newParentId, sortOrder }),
    onMutate: async ({ id, newParentId }) => {
      await queryClient.cancelQueries({ queryKey: CATEGORIES_KEY });
      const previous = queryClient.getQueryData<{ categories: Category[] }>(CATEGORIES_KEY);
      queryClient.setQueryData<{ categories: Category[] } | undefined>(CATEGORIES_KEY, (old) =>
        old ? { categories: old.categories.map((c) => (c.id === id ? { ...c, parentId: newParentId } : c)) } : old,
      );
      return { previous };
    },
    onError: (err, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(CATEGORIES_KEY, context.previous);
      toast.error(err instanceof ApiError ? err.message : "Failed to move category");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: CATEGORIES_KEY }),
  });

  const { confirm, dialog: confirmDialog } = useConfirmDialog();

  async function handleSubmit(values: CreateCategoryInput) {
    setError(null);
    try {
      if (editing && editing !== "new") {
        await updateMutation.mutateAsync({ id: editing.id, input: values });
      } else {
        await createMutation.mutateAsync(values);
      }
      setEditing(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save category");
    }
  }

  async function handleDelete(category: Category) {
    if (!(await confirm(fill(t("Move {name} to Trash?"), { name: category.name })))) return;
    try {
      await deleteMutation.mutateAsync(category.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to delete category");
    }
  }

  async function handlePermanentDelete(category: Category) {
    if (!(await confirm(fill(t("Permanently delete {name}? This cannot be undone."), { name: category.name })))) return;
    try {
      await permanentDeleteMutation.mutateAsync(category.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to permanently delete category");
    }
  }

  function openNew(parentId: string | null = null) {
    setNewParentId(parentId);
    setEditing("new");
  }

  function closeModal() {
    setEditing(null);
    setNewParentId(null);
    setError(null);
  }

  const editingCategory = editing && editing !== "new" ? editing : null;
  const childCount = editingCategory ? categories.filter((c) => c.parentId === editingCategory.id).length : 0;
  const form =
    editing !== null ? (
      <>
        {error && <p className="mb-3 text-sm text-danger-fg">{error}</p>}
        <CategoryForm
          key={editing === "new" ? `new-${newParentId ?? "root"}` : editing.id}
          categories={categories}
          initial={editing === "new" ? undefined : editing}
          defaultParentId={editing === "new" ? newParentId : undefined}
          onSubmit={handleSubmit}
          onCancel={closeModal}
        />
      </>
    ) : null;

  return (
    <ListPage
      title="Categories"
      action={
        tab === "active" && (
          <Button variant="brass" onClick={() => openNew(null)}>
            <Plus size={16} /> Add category
          </Button>
        )
      }
      tabs={false}
      filters={
        <SegmentedControl
          aria-label={t("Categories or Trash")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "active", label: "Active" },
            { value: "trash", label: "Trash" },
          ]}
        />
      }
    >
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="ui-card h-16 animate-pulse" />
          ))}
        </div>
      ) : isError && !data ? (
        <ErrorState variant="bordered" title="The categories couldn't load" onRetry={() => void refetch()} />
      ) : tab === "trash" ? (
        <TableContainer>
          <Table aria-label={t("Categories in trash")}>
            <TableHead>
              <tr>
                <TableHeaderCell>Name</TableHeaderCell>
                <TableHeaderCell>Slug</TableHeaderCell>
                <TableHeaderCell align="right">Actions</TableHeaderCell>
              </tr>
            </TableHead>
            <tbody>
              {categories.length === 0 && (
                <TableMessageRow colSpan={3}>
                  <EmptyState icon={ArchiveX} title="Trash is empty" />
                </TableMessageRow>
              )}
              {categories.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>{c.name}</TableCell>
                  <TableCell className="text-fg-muted">{c.slug}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-3">
                      <button
                        onClick={() => restoreMutation.mutate(c.id)}
                        className="text-fg-muted hover:text-fg"
                        aria-label={t("Restore")}
                        title={t("Restore")}
                      >
                        <RotateCcw size={16} />
                      </button>
                      {canPurge && (
                        <button
                          onClick={() => handlePermanentDelete(c)}
                          className="text-fg-muted hover:text-danger-fg"
                          aria-label={t("Delete permanently")}
                          title={t("Delete permanently")}
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </tbody>
          </Table>
        </TableContainer>
      ) : (
        <div className={cn(wide && "grid grid-cols-[minmax(420px,1fr)_minmax(400px,520px)] items-start gap-6 max-sm:gap-4")}>
        <CategoryTree
          categories={categories}
          stock={stockData?.stock}
          onToggleActive={(category, next) => toggleActiveMutation.mutate({ id: category.id, isActive: next })}
          onEdit={setEditing}
          onDelete={handleDelete}
          onAddChild={(parentId) => openNew(parentId)}
          onReorder={(parentId, orderedIds) =>
            reorderMutation.mutate({ items: orderedIds.map((id, index) => ({ id, sortOrder: index })) })
          }
          onMove={(id, newParentId, sortOrder) => moveMutation.mutate({ id, newParentId, sortOrder })}
          selectedId={wide && editing && editing !== "new" ? editing.id : null}
        />
        {wide && (
          <aside aria-label={t("Category details")} className="sticky top-chrome rounded-2xl border border-line bg-surface p-5 shadow-xs">
            {editing === null ? (
              <div className="py-12 text-center">
                <p className="text-base font-medium text-fg"><UiText>Select a category</UiText></p>
                <p className="mt-1 text-sm text-fg-muted"><UiText>Its details open here. Drag in the list to reorder or move it under another.</UiText></p>
                <Button variant="outline" size="sm" className="mt-4" onClick={() => openNew(null)}>
                  <Plus size={14} aria-hidden="true" /> Add category
                </Button>
              </div>
            ) : (
              <>
                <div className="mb-4 flex items-start justify-between gap-3 border-b border-line-subtle pb-4">
                  <div className="min-w-0">
                    <h2 className="ui-heading truncate">
                      {editing === "new" ? t("New category") : editing.name}
                    </h2>
                    {editingCategory && (
                      <p className="mt-0.5 text-sm text-fg-muted">
                        /{editingCategory.slug} · {t(`${childCount} ${childCount === 1 ? "subcategory" : "subcategories"}`)}
                        {stockData?.stock?.[editingCategory.id] && (
                          <> · <UiText>{stockData.stock[editingCategory.id]!.inStockProducts} of {stockData.stock[editingCategory.id]!.totalProducts} products in stock</UiText></>
                        )}
                      </p>
                    )}
                  </div>
                  <button type="button" onClick={closeModal} className="rounded-full p-1.5 text-fg-subtle hover:bg-accent/[0.05] hover:text-fg" aria-label={t("Close details")}>
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
                {form}
              </>
            )}
          </aside>
        )}
        </div>
      )}

      <Modal
        open={!wide && editing !== null}
        onClose={closeModal}
        title={editing === "new" ? "Add category" : fill(t("Edit {name}"), { name: editing ? editing.name : "" })}
      >
        {!wide && form}
      </Modal>
      {confirmDialog}
    </ListPage>
  );
}
