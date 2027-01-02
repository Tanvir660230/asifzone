"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import * as purchasingApi from "@/lib/api/purchasing";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/** The supplier a form holds: one picked from the list (`id`), or a name typed for a supplier that isn't in it yet. */
export interface PickedSupplier { id: string | null; name: string }

interface SupplierPickerProps {
  id: string;
  value: PickedSupplier;
  onChange: (next: PickedSupplier) => void;
  /** Shown while the field is empty (the name used when none is given). */
  placeholder?: string;
  /** May add a supplier record with a phone number here; without it a new name is still accepted and made on saving. */
  canCreate?: boolean;
  /** Show what each supplier is still owed (roles that may see supplier dues). */
  showDues?: boolean;
  disabled?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const useDebounced = (v: string, ms = 200) => {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
};

/**
 * Human-use track step 1 (docs/project/ERP_HUMAN_AUDIT_2026-12-27.md §3): the supplier is picked from the suppliers the
 * store already has — by name or phone, each with what is still owed — or typed as a new one. A new name is never
 * silently a second record of someone already there: a supplier with the same name is picked instead, and close matches
 * stay listed above "Add".
 */
export function SupplierPicker({ id, value, onChange, placeholder, canCreate = false, showDues = false, disabled, ...aria }: SupplierPickerProps) {
  const say = useUiWords();
  const listId = useId();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);
  const [phone, setPhone] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const typed = value.name.trim();
  const q = useDebounced(typed);

  const found = useQuery({
    queryKey: purchasingApi.purchasingKeys.suppliers({ q, picker: true }),
    queryFn: () => purchasingApi.listSuppliers({ q: q || undefined, status: "ACTIVE", pageSize: 8 }),
    enabled: open && !disabled,
    retry: (n, e) => !(e instanceof ApiError && e.status === 403) && n < 2,
    staleTime: 30_000,
  });
  const dues = useQuery({ queryKey: [...purchasingApi.payablesKeys.all, "ageing", "picker"], queryFn: purchasingApi.payablesAgeing, enabled: open && !disabled && showDues, retry: false, staleTime: 60_000 });
  const owed = new Map((dues.data?.suppliers ?? []).map((s) => [s.supplier.id, s.balance]));
  const rows = found.data?.suppliers ?? [];
  const exact = rows.find((s) => same(s.displayName, typed));
  const canAdd = typed.length >= 2 && !exact && !value.id;
  const count = rows.length + (canAdd ? 1 : 0);

  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);
  useEffect(() => setActive(0), [q]);

  const pick = (s: purchasingApi.Supplier) => {
    onChange({ id: s.id, name: s.displayName });
    setOpen(false);
    setAdding(false);
  };
  // Leaving the field with a name that is already a supplier picks that supplier: no second record of the same name.
  const settle = () => {
    if (!value.id && exact) onChange({ id: exact.id, name: exact.displayName });
  };

  const create = useMutation({
    mutationFn: () => purchasingApi.createSupplier({ legalName: typed, displayName: typed, phone: phone.trim() || null }),
    onSuccess: (s) => {
      void qc.invalidateQueries({ queryKey: ["purchasing", "suppliers"] });
      setPhone("");
      pick(s);
    },
  });

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) return setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(0, count - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && open && count > 0) {
      e.preventDefault();
      const row = rows[active];
      if (row) pick(row);
      else if (canCreate) setAdding(true);
      else setOpen(false);
    } else if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div ref={box} className="relative" data-testid="supplier-picker">
      <div className="relative">
        <Input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && count ? `${listId}-${active}` : undefined}
          autoComplete="off"
          maxLength={120}
          disabled={disabled}
          placeholder={placeholder}
          value={value.name}
          className={cn(value.id && "pr-10")}
          onFocus={() => setOpen(true)}
          onBlur={settle}
          onChange={(e) => {
            onChange({ id: null, name: e.target.value });
            setOpen(true);
            setAdding(false);
          }}
          onKeyDown={onKey}
          {...aria}
        />
        {value.id && !disabled && (
          <button type="button" aria-label={say("Choose another supplier")} className="ui-hit absolute inset-y-0 right-1 my-auto flex h-8 w-8 items-center justify-center rounded-md text-fg-subtle hover:text-fg" onClick={() => { onChange({ id: null, name: "" }); document.getElementById(id)?.focus(); }}>
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {open && !disabled && (
        <div className="ui-floating absolute left-0 right-0 top-full z-overlay mt-1.5 overflow-hidden">
          <ul id={listId} role="listbox" aria-label={say("Suppliers")} className="max-h-64 overflow-y-auto py-1">
            {found.isLoading && <li className="px-3 py-2.5 text-sm text-fg-muted"><UiText>Looking…</UiText></li>}
            {found.isError && <li className="px-3 py-2.5 text-sm text-fg-muted"><UiText>{found.error instanceof ApiError && found.error.status === 403 ? "Your role can't see the supplier list — type the name." : "The suppliers couldn't be loaded — type the name."}</UiText></li>}
            {!found.isLoading && !found.isError && !rows.length && !canAdd && <li className="px-3 py-2.5 text-sm text-fg-muted"><UiText>{typed ? "No supplier by that name." : "No suppliers yet — type a name to add the first."}</UiText></li>}
            {rows.map((s, i) => {
              const due = owed.get(s.id);
              return (
                <li key={s.id} id={`${listId}-${i}`} role="option" aria-selected={value.id === s.id}
                  className={cn("flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm", i === active && "bg-surface-muted")}
                  onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s)} data-testid="supplier-option">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-fg">{s.displayName}</span>
                    {s.phone && <span className="block truncate text-xs tabular-nums text-fg-muted">{s.phone}</span>}
                  </span>
                  {due !== undefined && due > 0 && <span className="shrink-0 text-xs tabular-nums text-fg-muted"><UiText>Still to pay {formatPrice(due)}</UiText></span>}
                  {value.id === s.id && <Check className="h-4 w-4 shrink-0 text-fg" aria-hidden="true" />}
                </li>
              );
            })}
            {canAdd && (
              <li id={`${listId}-${rows.length}`} role="option" aria-selected={false}
                className={cn("flex min-h-11 cursor-pointer items-center gap-2 border-t border-line-subtle px-3 py-2 text-sm text-fg", active === rows.length && "bg-surface-muted")}
                onMouseEnter={() => setActive(rows.length)} onMouseDown={(e) => e.preventDefault()}
                onClick={() => (canCreate ? setAdding(true) : setOpen(false))} data-testid="supplier-add">
                <Plus className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
                <span className="min-w-0 truncate"><UiText>Add “{typed}” as a new supplier</UiText></span>
              </li>
            )}
          </ul>
          {adding && canAdd && (
            <div className="space-y-2 border-t border-line-subtle bg-surface-muted p-3" data-testid="supplier-add-panel">
              {rows.length > 0 && <p className="text-xs text-warning-fg"><UiText>Check the list above first — is “{typed}” one of them under another spelling?</UiText></p>}
              <label htmlFor={`${id}-phone`} className="block text-xs font-medium text-fg-muted"><UiText>Phone (optional)</UiText></label>
              <Input id={`${id}-phone`} inputMode="tel" autoComplete="off" maxLength={30} value={phone} placeholder="01XXXXXXXXX" onChange={(e) => setPhone(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); create.mutate(); } }} />
              {create.isError && <p role="alert" className="text-xs text-danger-fg">{getErrorMessage(create.error, "The supplier couldn't be added.")}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => { setAdding(false); setOpen(false); }}>Not now</Button>
                <Button type="button" size="sm" loading={create.isPending} onClick={() => create.mutate()} data-testid="supplier-create">Add supplier</Button>
              </div>
              <p className="text-xs text-fg-subtle"><UiText>Address and the rest can be added later in Suppliers.</UiText></p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
