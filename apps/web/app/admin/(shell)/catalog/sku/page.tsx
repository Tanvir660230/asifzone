"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers } from "lucide-react";
import { SKU_TOKEN_HELP, defaultTypeCode, renderSkuPattern, validateSkuPattern } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableMessageRow, TableRow, TableSkeleton } from "@/components/ui/table";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { FormSection } from "@/components/admin/form-section";
import { SkuHistory } from "@/components/admin/settings/sku-history";
import { ListPage } from "@/components/admin/patterns/list-page";
import { useCanManageCatalog } from "@/hooks/use-can-manage-catalog";
import * as catalogApi from "@/lib/api/catalog";
import { describeApiError } from "@/lib/api-client";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

function TypeCodeRow({ type, canManage, onSaved }: { type: catalogApi.ManagedType; canManage: boolean; onSaved: () => void }) {
  const say = useUiWords();
  const [value, setValue] = useState(type.skuCode ?? "");
  useEffect(() => setValue(type.skuCode ?? ""), [type.skuCode]);

  const save = useMutation({
    mutationFn: () => catalogApi.updateType(type.id, { skuCode: value }),
    onSuccess: () => {
      toast.success(fill(say("SKU code saved for {name}"), { name: type.name }));
      onSaved();
    },
    onError: (err) => {
      setValue(type.skuCode ?? "");
      toast.error(describeApiError(err, "Couldn't save the SKU code"));
    },
  });

  return (
    <TableRow className="h-row-dense">
      <TableCell className="py-1.5 text-fg">{type.name}</TableCell>
      <TableCell className="py-1.5">
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value.toUpperCase())}
          onBlur={() => value !== (type.skuCode ?? "") && save.mutate()}
          placeholder={defaultTypeCode(type.name)}
          disabled={!canManage}
          maxLength={6}
          className="h-8 w-28 font-mono text-xs"
          aria-label={fill(say("SKU code for {name}"), { name: type.name })}
        />
      </TableCell>
    </TableRow>
  );
}

export default function SkuSettingsPage() {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const canManage = useCanManageCatalog();
  const { data } = useQuery({ queryKey: ["catalog-sku-settings"], queryFn: catalogApi.getSkuSettings });
  const { data: typesData, isLoading: typesLoading, error: typesError, refetch: refetchTypes } = useQuery({ queryKey: ["catalog-types", "manage"], queryFn: catalogApi.listManagedTypes });

  const [prefix, setPrefix] = useState("");
  const [pattern, setPattern] = useState("");
  useEffect(() => {
    if (data) {
      setPrefix(data.settings.skuPrefix);
      setPattern(data.settings.skuPattern);
    }
  }, [data]);

  const patternError = pattern ? validateSkuPattern(pattern) : null;
  const example = !patternError && pattern ? renderSkuPattern(pattern, { prefix: prefix || "SKU", typeCode: "PNJ", color: "Black", size: "M", seq: 1 }) : "";
  const example2 = !patternError && pattern ? renderSkuPattern(pattern, { prefix: prefix || "SKU", typeCode: "SHO", color: "Brown", size: "42", seq: 2 }) : "";
  const dirty = data && (prefix !== data.settings.skuPrefix || pattern !== data.settings.skuPattern);

  const save = useMutation({
    mutationFn: () => catalogApi.updateSkuSettings({ skuPrefix: prefix, skuPattern: pattern }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["catalog-sku-settings"] });
      toast.success("SKU settings saved");
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't save the SKU settings")),
  });

  return (
    <ListPage title="SKUs">
      <p data-page-intro="" className="mb-4 text-sm text-fg-muted">
        <UiText>
        SKUs are generated from a pattern when you click <strong><UiText>Generate</UiText></strong> next to a variant&rsquo;s SKU. Numbers are counted per product type and never
        reused, so two products can&rsquo;t end up with the same SKU. Existing SKUs are never changed.
        </UiText>
      </p>

      <div className="space-y-8 max-sm:space-y-4">
        <FormSection title="Pattern">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[8rem_1fr]">
            <div>
              <Label htmlFor="sku-prefix">Prefix</Label>
              <Input id="sku-prefix" value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} disabled={!canManage} maxLength={8} className="font-mono" />
            </div>
            <div>
              <Label htmlFor="sku-pattern">Pattern</Label>
              <Input id="sku-pattern" value={pattern} onChange={(e) => setPattern(e.target.value)} disabled={!canManage} className="font-mono" aria-invalid={Boolean(patternError)} />
              {patternError && <p className="ui-field-error"><UiText>{patternError}</UiText></p>}
            </div>
          </div>

          {canManage && (
            <div className="flex flex-wrap gap-1.5" aria-label={say("Insert a token")}>
              {SKU_TOKEN_HELP.map((t) => (
                <button key={t.token} type="button" title={say(t.meaning)} onClick={() => setPattern((p) => `${p}${p && !p.endsWith("-") ? "-" : ""}${t.token}`)} className="rounded-full border border-line px-2.5 py-0.5 font-mono text-xs text-fg-muted hover:border-line-strong hover:text-fg">
                  {t.token}
                </button>
              ))}
            </div>
          )}

          <ul className="space-y-0.5 text-xs text-fg-muted">
            {SKU_TOKEN_HELP.map((t) => (
              <li key={t.token}>
                <span className="font-mono text-fg">{t.token}</span> — {t.meaning}
              </li>
            ))}
          </ul>

          <div className="ui-card p-3" data-testid="sku-example">
            <p className="mb-1 text-xs font-medium text-fg-muted"><UiText>Examples</UiText></p>
            {example ? (
              <p className="font-mono text-sm text-fg">
                {example} <span className="text-line-strong">·</span> {example2}
              </p>
            ) : (
              <p className="text-sm text-fg-subtle">—</p>
            )}
          </div>

          {canManage ? (
            <Button variant="brass" disabled={!dirty || Boolean(patternError) || !prefix || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          ) : (
            <p className="text-xs text-fg-subtle"><UiText>Only the store owner can change the SKU pattern.</UiText></p>
          )}
        </FormSection>

        <FormSection title="SKU code per product type" description="Used by {TYPE}. Leave blank to use the first three letters of the type's name (shown greyed).">
          <TableContainer>
            <Table aria-label={say("SKU code per product type")}>
              <TableHead>
                <tr>
                  <TableHeaderCell>Product type</TableHeaderCell>
                  <TableHeaderCell className="w-40">Code</TableHeaderCell>
                </tr>
              </TableHead>
              <tbody>
                {typesLoading && <TableSkeleton rows={3} cols={2} />}
                {typesError && !typesLoading && (
                  <TableMessageRow colSpan={2}>
                    <ErrorState onRetry={() => void refetchTypes()} />
                  </TableMessageRow>
                )}
                {!typesLoading && !typesError && (typesData?.types ?? []).length === 0 && (
                  <TableMessageRow colSpan={2}>
                    <EmptyState icon={Layers} title="No product types yet" description="Add a product type first; its SKU code is set here." />
                  </TableMessageRow>
                )}
                {(typesData?.types ?? []).map((t) => (
                  <TypeCodeRow key={t.id} type={t} canManage={canManage} onSaved={() => queryClient.invalidateQueries({ queryKey: ["catalog-types"] })} />
                ))}
              </tbody>
            </Table>
          </TableContainer>
        </FormSection>

        {canManage && data && <SkuHistory />}
      </div>
    </ListPage>
  );
}
