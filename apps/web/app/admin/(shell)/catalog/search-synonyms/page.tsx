"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { normalizeSearchKeyword } from "@clothing-brand/shared";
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
import { TagInput } from "@/components/admin/tag-input";
import { useCanManageCatalog } from "@/hooks/use-can-manage-catalog";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import * as catalogApi from "@/lib/api/catalog";
import { describeApiError } from "@/lib/api-client";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

interface Draft {
  terms: string[];
  isActive: boolean;
}

function TermChips({ terms }: { terms: readonly string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {terms.map((t, i) => (
        <span key={`${t}-${i}`} className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs text-fg ring-1 ring-inset ring-line-subtle">
          {t}
        </span>
      ))}
    </div>
  );
}

/** Store-wide search synonyms: words that should find the same products ("ator" = "attar" = "আতর"), on top of the
 * built-in dictionary. The "Test a search" box shows exactly what a shopper's query finds with the current groups.
 * `?add=<word>` (linked from the no-result searches report) opens a new group with that word already in it. */
export default function SearchSynonymsPage() {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const canManage = useCanManageCatalog();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const { data, isLoading, error: loadError, refetch } = useQuery({ queryKey: ["catalog-search-synonyms"], queryFn: catalogApi.listSearchSynonyms });
  const synonyms = data?.synonyms ?? [];

  const [editing, setEditing] = useState<catalogApi.SearchSynonymRow | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>({ terms: [], isActive: true });
  const [error, setError] = useState<string | null>(null);

  const [testQuery, setTestQuery] = useState("");
  const debouncedQuery = useDebouncedValue(testQuery.trim(), 300);
  const preview = useQuery({
    queryKey: ["catalog-search-preview", debouncedQuery],
    queryFn: () => catalogApi.previewSearch(debouncedQuery),
    enabled: debouncedQuery.length > 0,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["catalog-search-synonyms"] });
    queryClient.invalidateQueries({ queryKey: ["catalog-search-preview"] });
  };

  function openEditor(target: catalogApi.SearchSynonymRow | "new", terms: string[] = []) {
    setError(null);
    setEditing(target);
    setDraft(target === "new" ? { terms, isActive: true } : { terms: target.terms, isActive: target.isActive });
  }

  // Arriving from the no-result report: test that word and start a group with it.
  const addParam = searchParams.get("add");
  useEffect(() => {
    if (!addParam) return;
    setTestQuery(addParam);
    if (canManage) openEditor("new", [normalizeSearchKeyword(addParam)].filter(Boolean));
  }, [addParam, canManage]);

  const saveMutation = useMutation({
    mutationFn: () =>
      editing && editing !== "new" ? catalogApi.updateSearchSynonym(editing.id, draft) : catalogApi.createSearchSynonym(draft),
    onSuccess: () => {
      refresh();
      toast.success(editing === "new" ? "Synonym group added" : "Synonym group saved");
      setEditing(null);
    },
    onError: (err) => setError(describeApiError(err, "Failed to save synonym group")),
  });

  async function handleDelete(row: catalogApi.SearchSynonymRow) {
    if (!(await confirm(fill(say("Delete the group “{words}”? Searches for these words stop finding each other."), { words: row.terms.join(", ") })))) return;
    try {
      await catalogApi.deleteSearchSynonym(row.id);
      refresh();
      toast.success("Synonym group deleted");
    } catch (err) {
      toast.error(describeApiError(err, "Failed to delete synonym group"));
    }
  }

  const columns: DataTableColumn<catalogApi.SearchSynonymRow>[] = [
      { id: "terms", header: "Words that find each other", card: "title", cell: (row) => <TermChips terms={row.terms} /> },
      { id: "status", header: "Status", className: "w-28", cell: (row) => (row.isActive ? <Badge variant="success"><UiText>Active</UiText></Badge> : <Badge><UiText>Off</UiText></Badge>) },
    ];
  const rowActions = (row: catalogApi.SearchSynonymRow) => [
    { label: "Edit", icon: Pencil, onSelect: () => openEditor(row) },
    { label: "Delete", icon: Trash2, destructive: true, onSelect: () => handleDelete(row) },
  ];

  return (
    <ListPage
      title="Search synonyms"
      action={
        canManage && (
          <Button variant="brass" onClick={() => openEditor("new")}>
            <Plus size={16} /> Add synonym group
          </Button>
        )
      }
      intro={
        <>
          <UiText>
          Words customers type that should find the same products. Put every spelling in one group — e.g. <em>ator, attar, আতর, perfume</em> —
          and searching any of them finds products that use any other, across the whole store. For a word that only fits one product, use
          that product&rsquo;s <strong><UiText>search tags</UiText></strong> instead.
          </UiText>
        </>
      }
      footnote={!canManage && "Only the store owner can change search synonyms."}
    >
      {/* Test a search */}
      <div className="ui-card mb-6 p-4">
        <Label htmlFor="syn-test">Test a search</Label>
        <Input
          id="syn-test"
          leading={<Search size={16} />}
          value={testQuery}
          onChange={(e) => setTestQuery(e.target.value)}
          placeholder="Customer's search, e.g. ator"
          autoComplete="off"
        />
        {debouncedQuery && preview.data && (
          <div className="mt-3 space-y-3 text-sm">
            <div>
              <p className="mb-1.5 text-xs font-medium text-fg-muted"><UiText>Searches for</UiText></p>
              <TermChips terms={preview.data.terms} />
            </div>
            <div>
              <p className="mb-1.5 text-xs font-medium text-fg-muted">
                <UiText>{preview.data.total === 0 ? "No products found" : `${preview.data.total} product${preview.data.total === 1 ? "" : "s"} found`}</UiText>
              </p>
              {preview.data.total === 0 ? (
                <p className="text-fg-muted">
                  <UiText>Customers searching this see nothing. Add it to a synonym group with a word your products use, or add it as a search tag on the
                  right products.</UiText>
                </p>
              ) : (
                <ul className="divide-y divide-line-subtle rounded-md border border-line-subtle bg-white/60">
                  {preview.data.products.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                      {p.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.imageUrl} alt="" className="h-8 w-8 rounded object-cover" />
                      ) : (
                        <span className="h-8 w-8 rounded bg-surface-hover" />
                      )}
                      <Link href={`/admin/products/${p.id}/edit`} className="truncate text-fg hover:underline">
                        {p.name}
                      </Link>
                    </li>
                  ))}
                  {preview.data.total > preview.data.products.length && (
                    <li className="px-3 py-2 text-xs text-fg-subtle"><UiText>…and {preview.data.total - preview.data.products.length} more</UiText></li>
                  )}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>

      <DataTable<catalogApi.SearchSynonymRow>
        caption="Search synonyms"
        columns={columns}
        rows={isLoading ? undefined : synonyms}
        getRowId={(row) => row.id}
        loading={isLoading}
        error={loadError}
        onRetry={() => void refetch()}
        empty={<EmptyState icon={ArrowLeftRight} title="No synonym groups yet" description="Add the spellings and words your customers search with." variant="bordered" />}
        density="dense"
        onRowOpen={canManage ? openEditor : undefined}
        rowActions={canManage ? rowActions : undefined}
      />

      {data && data.builtIn.length > 0 && (
        <details className="ui-card mt-6 p-4">
          <summary className="cursor-pointer text-sm font-medium text-fg"><UiText>Built-in synonyms ({data.builtIn.length} groups) — always on</UiText></summary>
          <p className="mt-2 text-xs text-fg-muted">
            <UiText>Search already knows these. A group you add above that uses one of these words covers all of that word&rsquo;s spellings too.</UiText>
          </p>
          <ul className="mt-3 space-y-2">
            {data.builtIn.map((group, i) => (
              <li key={`${i}-${group.join("|")}`}>
                <TermChips terms={group} />
              </li>
            ))}
          </ul>
        </details>
      )}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add synonym group" : "Edit synonym group"} widthClassName="max-w-lg">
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
            <Label htmlFor="syn-terms">Words</Label>
            <TagInput id="syn-terms" value={draft.terms} onChange={(terms) => setDraft({ ...draft, terms })} max={30} />
            <p className="mt-1 text-xs text-fg-muted"><UiText>Press Enter or comma after each word. e.g. ator, attar, আতর, perfume</UiText></p>
          </div>
          {editing !== "new" && (
            <label className="flex items-center gap-2 text-sm text-fg">
              <Checkbox checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} />
              <UiText>Active — turn off to stop using this group without deleting it</UiText>
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="brass" disabled={saveMutation.isPending || draft.terms.length < 2}>
              {saveMutation.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </Modal>
      {confirmDialog}
    </ListPage>
  );
}
