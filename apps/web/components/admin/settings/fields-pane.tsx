"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import {
  OWN_FIELDS_MAX,
  OWN_FIELD_CHOICES_MAX,
  OWN_FIELD_NAME_MAX,
  OWN_FIELD_NEW_ORDER,
  OWN_FIELD_PLACES,
  OWN_FIELD_TYPES,
  mergeOwnFields,
  ownFieldListed,
  type OwnField,
  type OwnFieldList,
  type OwnFieldNewOrder,
  type OwnFieldPlace,
  type OwnFieldType,
} from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ErrorState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { OWN_FIELDS_KEY } from "@/hooks/use-own-fields";
import { describeApiError } from "@/lib/api-client";
import { getOwnFields, listOwnFieldHistory, restoreOwnFieldRevision, saveOwnFields } from "@/lib/api/own-fields";
import { cn } from "@/lib/utils";
import { ChangeHistory } from "./change-history";
import { UiText } from "@/components/ui/ui-text";

const TYPE_LABEL: Record<OwnFieldType, string> = { text: "Text", number: "Number", date: "Date", choice: "Choice", yesno: "Yes / no" };
const NEW_ORDER_LABEL: Record<OwnFieldNewOrder, string> = { no: "Don't ask", ask: "Ask", must: "Required" };
const PLACE: Record<OwnFieldPlace, { title: string; empty: string; example: string }> = {
  orders: { title: "On orders", empty: "Nothing yet. For example: gift note, wrapping, who packed it.", example: "Such as Gift note" },
  customers: { title: "On customers", empty: "Nothing yet. For example: birthday, usual size, shop name.", example: "Such as Birthday" },
  suppliers: { title: "On suppliers", empty: "Nothing yet. For example: shop name, market, holiday.", example: "Such as Market" },
  employees: { title: "On staff", empty: "Nothing yet. For example: blood group, shirt size. Only people who may see payroll see them.", example: "Such as Blood group" },
};
const newId = (prefix: string) => `${prefix}_${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("")}`;
const newChoice = () => ({ id: newId("opt"), label: "", hidden: false });

/** Settings › Your fields (docs/OWN_FIELDS.md): the store's own fields on orders, customers, suppliers and staff. */
export function FieldsPane() {
  const query = useQuery({ queryKey: OWN_FIELDS_KEY, queryFn: getOwnFields });
  if (query.isLoading) return <Skeleton className="h-64 w-full rounded-2xl" aria-busy="true" aria-label="Loading" />;
  if (!query.data) return <ErrorState title="The fields couldn't be loaded" onRetry={() => query.refetch()} variant="bordered" />;
  return (
    <div data-testid="fields-pane">
      <FieldsCard saved={query.data} />
      <ChangeHistory
        queryKey={[...OWN_FIELDS_KEY, "history"]}
        invalidate={OWN_FIELDS_KEY}
        load={listOwnFieldHistory}
        restore={restoreOwnFieldRevision}
        label={() => "Fields"}
        format={(_, value) => (Array.isArray(value) ? (value as unknown as OwnField[]) : []).filter((f) => !f.hidden).map((f) => f.name).join(", ") || "None"}
        title={() => "Your fields"}
        empty="No changes yet. When anyone changes the fields, it shows here and can be put back."
        testId="fields-history"
      />
    </div>
  );
}

function FieldsCard({ saved }: { saved: OwnFieldList }) {
  const queryClient = useQueryClient();
  const focusId = useRef<string | null>(null);
  // null until something is changed: the card then shows what is saved.
  const [draft, setDraft] = useState<OwnField[] | null>(null);
  const fields = draft ?? saved.fields;
  const savedIds = new Set(saved.fields.map((f) => f.id));
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved.fields);
  // An empty choice box is just not used yet.
  const cleaned = fields.map((f) => ({ ...f, name: f.name.trim(), choices: f.type === "choice" ? f.choices.filter((c) => c.label.trim()) : [] }));
  const merged = dirty ? mergeOwnFields(saved.fields, cleaned) : null;
  const problem = dirty && cleaned.some((f) => f.name.length < 2) ? "Write each field's name in at least 2 letters" : merged && "problem" in merged ? merged.problem : null;

  const set = (id: string, patch: Partial<OwnField>) => setDraft(fields.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const swap = (a: string, b: string) => {
    const next = [...fields];
    const [i, j] = [next.findIndex((f) => f.id === a), next.findIndex((f) => f.id === b)];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setDraft(next);
  };
  const add = (place: OwnFieldPlace) => {
    const id = newId("fld");
    focusId.current = id;
    setDraft([...fields, { id, name: "", type: "text", place, choices: [], inList: false, newOrder: place === "orders" ? "ask" : "no", onPacking: false, onInvoice: false, hidden: false }]);
  };

  const save = useMutation({
    mutationFn: () => saveOwnFields({ fields: cleaned, version: saved.version }),
    onSuccess: (data) => {
      queryClient.setQueryData(OWN_FIELDS_KEY, data);
      void queryClient.invalidateQueries({ queryKey: [...OWN_FIELDS_KEY, "history"] });
      // Names and choices also show where they are filled in.
      for (const key of ["admin-orders", "admin-order", "admin-customers", "admin-customer", "my-order", "own-field-values"]) void queryClient.invalidateQueries({ queryKey: [key] });
      setDraft(null);
      toast.success("Fields saved");
    },
    onError: (err) => toast.error(describeApiError(err, "That couldn't be saved")),
  });

  return (
    <section className="ui-settings-card" aria-labelledby="own-fields-title">
      <h2 id="own-fields-title" className="ui-settings-card-title"><UiText>Your fields</UiText></h2>
      <p className="ui-settings-card-desc"><UiText>Things you want to note on every order, customer, supplier or employee. Staff fill them in. You can filter orders and customers by them. Customers see only the ones you put on the invoice.</UiText></p>

      {OWN_FIELD_PLACES.map((place) => {
        const rows = fields.filter((f) => f.place === place);
        return (
          <div key={place} className="mt-6" data-testid={`fields-${place}`}>
            <h3 className="ui-subheading">{PLACE[place].title}</h3>
            {rows.length === 0 && <p className="mt-1 text-sm text-fg-muted">{PLACE[place].empty}</p>}
            {rows.length > 0 && (
              <ul className="mt-2 divide-y divide-line-subtle border-y border-line-subtle">
                {rows.map((f, i) => {
                  const name = f.name.trim() || "this field";
                  const old = savedIds.has(f.id);
                  return (
                    <li key={f.id} className="py-3" data-testid="field-row">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 lg:grid lg:grid-cols-[auto_minmax(0,1fr)_8rem_auto_auto]">
                        <div className="flex gap-1 max-lg:order-3">
                          <IconButton type="button" aria-label={`Move ${name} up`} disabled={i === 0 || save.isPending} onClick={() => swap(f.id, rows[i - 1]!.id)}>
                            <ArrowUp className="h-4 w-4" aria-hidden="true" />
                          </IconButton>
                          <IconButton type="button" aria-label={`Move ${name} down`} disabled={i === rows.length - 1 || save.isPending} onClick={() => swap(f.id, rows[i + 1]!.id)}>
                            <ArrowDown className="h-4 w-4" aria-hidden="true" />
                          </IconButton>
                        </div>
                        <Input
                          aria-label="Field name"
                          value={f.name}
                          maxLength={OWN_FIELD_NAME_MAX}
                          autoComplete="off"
                          placeholder={PLACE[place].example}
                          className={cn("max-lg:order-1 max-lg:w-auto max-lg:min-w-0 max-lg:flex-1 max-lg:basis-[45%]", f.hidden && "text-fg-muted")}
                          ref={(el) => {
                            if (el && focusId.current === f.id) {
                              focusId.current = null;
                              el.focus();
                            }
                          }}
                          onChange={(e) => set(f.id, { name: e.target.value })}
                        />
                        <div className="w-28 shrink-0 max-lg:order-2 lg:w-auto">
                          {old ? (
                            <p className="text-sm text-fg-muted" title="What kind of field it is can't change once saved"><UiText>{TYPE_LABEL[f.type]}</UiText></p>
                          ) : (
                            <Select aria-label={`What ${name} holds`} value={f.type} onChange={(e) => { const type = e.target.value as OwnFieldType; set(f.id, { type, choices: type === "choice" && !f.choices.length ? [newChoice(), newChoice()] : f.choices }); }}>
                              {OWN_FIELD_TYPES.map((t) => (
                                <option key={t} value={t}><UiText>{TYPE_LABEL[t]}</UiText></option>
                              ))}
                            </Select>
                          )}
                        </div>
                        {ownFieldListed(place) ? (
                          <label className="flex min-h-10 items-center gap-2 text-sm text-fg max-lg:order-4">
                            <Checkbox checked={f.inList} disabled={f.hidden} onChange={(e) => set(f.id, { inList: e.target.checked })} /> <UiText>On the list</UiText>
                          </label>
                        ) : (
                          <span aria-hidden="true" className="max-lg:hidden" />
                        )}
                        <div className="flex min-w-11 justify-end max-lg:order-5 max-lg:ml-auto">
                          {old ? (
                            <Switch checked={!f.hidden} disabled={save.isPending} onChange={(on) => set(f.id, { hidden: !on })} aria-label={`Use ${name}`} />
                          ) : (
                            <IconButton type="button" aria-label={`Remove ${name}`} onClick={() => setDraft(fields.filter((x) => x.id !== f.id))}>
                              <X className="h-4 w-4" aria-hidden="true" />
                            </IconButton>
                          )}
                        </div>
                      </div>
                      {place === "orders" && !f.hidden && (
                        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-fg lg:ml-[5.75rem]">
                          <label className="flex items-center gap-2">
                            <UiText>New order</UiText>
                            <Select className="w-40" aria-label={`${name} on New order`} value={f.newOrder} onChange={(e) => set(f.id, { newOrder: e.target.value as OwnFieldNewOrder })}>
                              {OWN_FIELD_NEW_ORDER.map((v) => (
                                <option key={v} value={v}>{NEW_ORDER_LABEL[v]}</option>
                              ))}
                            </Select>
                          </label>
                          <label className="flex min-h-10 items-center gap-2">
                            <Checkbox checked={f.onPacking} onChange={(e) => set(f.id, { onPacking: e.target.checked })} /> <UiText>On the packing sheet</UiText>
                          </label>
                          <label className="flex min-h-10 items-center gap-2">
                            <Checkbox checked={f.onInvoice} onChange={(e) => set(f.id, { onInvoice: e.target.checked })} />
                            <span><UiText>On the invoice</UiText> <span className="text-fg-muted"><UiText>(customers see it)</UiText></span></span>
                          </label>
                        </div>
                      )}
                      {f.type === "choice" && !f.hidden && (
                        <Choices field={f} saved={saved.fields.find((s) => s.id === f.id)} disabled={save.isPending} onChange={(choices) => set(f.id, { choices })} />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <Button type="button" variant="outline" size="sm" className="mt-3" disabled={fields.length >= OWN_FIELDS_MAX || save.isPending} onClick={() => add(place)} data-testid={`field-add-${place}`}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Add a field
            </Button>
          </div>
        );
      })}
      {saved.fields.length > 0 && <p className="mt-4 text-xs text-fg-subtle"><UiText>Switch a field off when you no longer want it. What was filled in stays readable.</UiText></p>}

      {dirty && (
        <div className="ui-settings-footer" role="status">
          <p className={cn("flex min-w-0 flex-1 items-center gap-2 text-sm", problem ? "text-danger-fg" : "text-fg")}>
            <span className="ui-settings-dirty-dot" aria-hidden="true" />
            <UiText>{problem ?? "Unsaved changes"}</UiText>
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => setDraft(null)}>Discard</Button>
            <Button type="button" size="sm" disabled={Boolean(problem)} loading={save.isPending} onClick={() => save.mutate()} data-testid="fields-save">Save</Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** What a choice field offers. A saved choice is switched off, not removed: what was picked keeps its name. */
function Choices({ field, saved, disabled, onChange }: { field: OwnField; saved?: OwnField; disabled: boolean; onChange: (choices: OwnField["choices"]) => void }) {
  const name = field.name.trim() || "this field";
  const off = field.choices.filter((c) => c.hidden);
  const set = (id: string, patch: Partial<OwnField["choices"][number]>) => onChange(field.choices.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  return (
    <fieldset className="mt-2 lg:ml-[5.75rem]" disabled={disabled}>
      <legend className="ui-label"><UiText>Choices</UiText></legend>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {field.choices.filter((c) => !c.hidden).map((c, i) => (
          <li key={c.id} className="flex items-center gap-1">
            <Input aria-label={`Choice ${i + 1} of ${name}`} value={c.label} maxLength={OWN_FIELD_NAME_MAX} autoComplete="off" onChange={(e) => set(c.id, { label: e.target.value })} />
            <IconButton
              type="button"
              aria-label={`Take ${c.label.trim() || `choice ${i + 1}`} away`}
              onClick={() => (saved?.choices.some((s) => s.id === c.id) ? set(c.id, { hidden: true }) : onChange(field.choices.filter((x) => x.id !== c.id)))}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          </li>
        ))}
        <li>
          <Button type="button" variant="ghost" size="sm" disabled={field.choices.length >= OWN_FIELD_CHOICES_MAX} onClick={() => onChange([...field.choices, newChoice()])}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Add a choice
          </Button>
        </li>
      </ul>
      {off.length > 0 && (
        <p className="mt-2 flex flex-wrap items-center gap-x-1 text-xs text-fg-muted">
          <UiText>Taken away:</UiText>
          {off.map((c) => (
            <Button key={c.id} type="button" variant="ghost" size="sm" onClick={() => set(c.id, { hidden: false })} aria-label={`Bring ${c.label} back`}>{c.label}</Button>
          ))}
        </p>
      )}
    </fieldset>
  );
}
