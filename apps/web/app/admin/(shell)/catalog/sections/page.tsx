"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SectionOverrideInput } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ListPage } from "@/components/admin/patterns/list-page";
import { SectionSettingsEditor } from "@/components/admin/section-settings-editor";
import { useCanManageCatalog } from "@/hooks/use-can-manage-catalog";
import * as catalogApi from "@/lib/api/catalog";
import { describeApiError } from "@/lib/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/empty-state";
import { UiText } from "@/components/ui/ui-text";

export default function PageSectionsPage() {
  const queryClient = useQueryClient();
  const canManage = useCanManageCatalog();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["catalog-sections"], queryFn: catalogApi.getGlobalSections });

  const [rows, setRows] = useState<SectionOverrideInput[]>([]);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (data) {
      setRows(data.overrides as SectionOverrideInput[]);
      setDirty(false);
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () => catalogApi.saveGlobalSections(rows),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["catalog-sections"] });
      queryClient.invalidateQueries({ queryKey: ["catalog-types"] });
      toast.success("Page sections saved");
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't save the page sections")),
  });

  return (
    <ListPage title="Page sections">
      <p data-page-intro="" className="mb-4 max-w-3xl text-sm text-fg-muted">
        <UiText>
        These are the store-wide defaults for every product page: which sections show, in what order, under what title, and the wording of the
        shared ones (Shipping &amp; returns, Warranty). A template can override them for a whole kind of product, and a single product can override
        them again — anything left on <em><UiText>Inherit</UiText></em> follows the level above. Text that is specific to one product (highlights, what&rsquo;s included, the
        video) is written on the product itself.
        </UiText>
      </p>

      <div>
        {isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-36 w-full rounded-2xl" />
            <Skeleton className="h-36 w-full rounded-2xl" />
          </div>
        ) : isError ? (
          <ErrorState title="Page sections couldn't be loaded" onRetry={() => void refetch()} />
        ) : (
          // min-w-0: a fieldset is otherwise as wide as its widest row, and the chip row is one long line
          <fieldset disabled={!canManage} className="min-w-0 disabled:opacity-80">
            <SectionSettingsEditor
              level="store"
              jumpChips
              base={{}}
              value={rows}
              onChange={(next) => {
                setRows(next);
                setDirty(true);
              }}
            />
          </fieldset>
        )}
        {/* Nothing to save until the sections have loaded. */}
        {data && (
          <div className="mt-5 flex items-center gap-3">
            {canManage ? (
              <Button variant="brass" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
                {save.isPending ? "Saving…" : "Save page sections"}
              </Button>
            ) : (
              <p className="text-xs text-fg-subtle"><UiText>Only the store owner can change the page sections.</UiText></p>
            )}
            {dirty && <span className="text-xs text-fg-subtle"><UiText>Unsaved changes</UiText></span>}
          </div>
        )}
      </div>
    </ListPage>
  );
}
