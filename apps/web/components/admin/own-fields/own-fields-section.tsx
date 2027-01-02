"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import type { OwnFieldPlace } from "@clothing-brand/shared";
import { RecordSection } from "@/components/admin/patterns/record-page";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/empty-state";
import { useOwnFields } from "@/hooks/use-own-fields";
import { getOwnFieldValues } from "@/lib/api/own-fields";
import { fieldsToFill, OWN_FIELD_VALUES_KEY, OwnFieldsForm } from "./own-fields-card";
import { UiText } from "@/components/ui/ui-text";

/** The store's own fields on a supplier's or an employee's page (docs/OWN_FIELDS.md), in the look of a record page. Nothing at
 * all in a store without fields there. */
export function OwnFieldsSection({ place, recordId, canEdit }: { place: Extract<OwnFieldPlace, "suppliers" | "employees">; recordId: string; canEdit: boolean }) {
  const all = useOwnFields();
  const used = all.some((f) => f.place === place);
  const q = useQuery({ queryKey: [OWN_FIELD_VALUES_KEY, place, recordId], queryFn: () => getOwnFieldValues(place, recordId), enabled: used });
  const [editing, setEditing] = useState(false);
  if (!used || q.isLoading) return null;
  const held = q.data?.ownFields ?? [];
  const fields = fieldsToFill(all, place, held);
  const open = canEdit && Boolean(q.data) && fields.length > 0;
  if (q.data && !held.length && !open) return null;
  return (
    <RecordSection
      title="Your fields"
      data-testid="own-fields"
      action={
        open && !editing ? (
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)} data-testid="own-fields-edit">
            <Pencil size={14} aria-hidden="true" /> {held.length ? "Edit" : "Fill in"}
          </Button>
        ) : undefined
      }
    >
      {!q.data ? (
        <ErrorState title="Your fields couldn't be loaded" onRetry={() => q.refetch()} variant="bordered" />
      ) : editing ? (
        <Card className="p-4">
          <OwnFieldsForm place={place} recordId={recordId} fields={fields} held={held} wide onDone={() => setEditing(false)} />
        </Card>
      ) : held.length ? (
        <Card className="p-4 text-sm">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
            {held.map((f) => (
              <div key={f.id} className={f.text.length > 28 ? "col-span-2 min-w-0" : "min-w-0"}>
                <dt className="text-xs text-fg-muted">{f.name}</dt>
                <dd className="whitespace-pre-wrap break-words text-fg">{f.text}</dd>
              </div>
            ))}
          </dl>
        </Card>
      ) : (
        <p className="text-sm text-fg-muted"><UiText>Nothing filled in yet.</UiText></p>
      )}
    </RecordSection>
  );
}
