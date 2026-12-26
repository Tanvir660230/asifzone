"use client";

import { useState } from "react";
import { MapPin, PenLine } from "lucide-react";
import { BD_DIVISION_BY_DISTRICT, readBdAddress, updateOrderDetailsSchema, type AddressReading, type Order } from "@clothing-brand/shared";
import { DistrictAreaFields } from "@/components/admin/district-area-fields";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useAddressAutofill } from "@/hooks/use-address-autofill";
import { PlaceReadout } from "../place-readout";
import { useOrderDetailCommands } from "./use-order-detail-commands";

/** What the courier still needs, in the order staff would ask for it. Null: nothing to ask. */
export function missingFromAddress(reading: AddressReading): string | null {
  const ask = [
    ...(!reading.district ? ["the district"] : []),
    ...(!reading.area ? ["the thana"] : []),
    ...(reading.issues.some((i) => i.code === "ADDRESS_SHORT") ? ["the house, road or a landmark"] : []),
  ];
  if (!ask.length) return null;
  return `Ask for ${ask.length > 1 ? `${ask.slice(0, -1).join(", ")} and ${ask.at(-1)}` : ask[0]}`;
}

/** Where the order goes, read back on the call. The most common correction on a call is the address, so it is one tap
 * away here and the call stays on screen. */
export function CallAddress({ order, onFix }: { order: Order; onFix?: () => void }) {
  const address = [order.shippingAddressLine, order.shippingArea, order.shippingDistrict].filter(Boolean).join(", ");
  const missing = missingFromAddress(readBdAddress({ addressLine: order.shippingAddressLine, district: order.shippingDistrict, area: order.shippingArea }));
  return (
    <div className="mt-2 flex items-start justify-between gap-3 border-t border-line-subtle pt-2" data-testid="call-address">
      <div className="min-w-0 text-sm">
        <p className="break-words text-fg">{address || "No address yet"}</p>
        {missing && (
          <p className="mt-1 flex items-start gap-1.5 text-warning-fg">
            <MapPin size={14} className="mt-0.5 shrink-0" aria-hidden="true" /> {missing}
          </p>
        )}
      </div>
      {onFix && (
        <Button variant="outline" size="sm" className="min-h-[40px] shrink-0 px-3" onClick={onFix} aria-label="Fix the address" data-testid="call-fix-address">
          <PenLine size={14} aria-hidden="true" /> Fix
        </Button>
      )}
    </div>
  );
}

/** The address as the customer says it on the call. The thana and district fill themselves from the words, like on the
 * New order form. */
export function CallAddressForm({ order, onClose }: { order: Order; onClose: () => void }) {
  const { details } = useOrderDetailCommands(order.id);
  const [address, setAddress] = useState(order.shippingAddressLine);
  const [place, setPlace] = useState({ district: order.shippingDistrict, area: order.shippingArea });
  const [error, setError] = useState<string | null>(null);
  const { read, pick } = useAddressAutofill(address, place, setPlace);

  function save() {
    if (!address.trim()) return setError("Write the address");
    // The rule the API checks with, so the first problem shows before sending.
    const parsed = updateOrderDetailsSchema
      .pick({ shippingDivision: true, shippingDistrict: true, shippingArea: true, shippingAddressLine: true })
      .safeParse({
        shippingAddressLine: address.trim(),
        shippingArea: place.area,
        // Still not known: the words are saved and the district stays to be asked.
        ...(place.district ? { shippingDistrict: place.district, shippingDivision: BD_DIVISION_BY_DISTRICT[place.district] } : {}),
      });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the address");
    setError(null);
    details.mutate(parsed.data, { onSuccess: onClose });
  }

  return (
    <form
      className="mt-2 space-y-3 border-t border-line-subtle pt-3"
      data-testid="call-address-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field htmlFor="call-address" label="Address" error={error ?? undefined}>
        <Textarea id="call-address" rows={3} autoFocus value={address} onChange={(e) => setAddress(e.target.value)} onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)} />
      </Field>
      <PlaceReadout read={read} onPick={pick} />
      <div className="grid grid-cols-2 gap-3">
        <DistrictAreaFields idPrefix="call" value={place} onChange={pick} />
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="min-h-[44px] flex-1 justify-center" onClick={onClose} disabled={details.isPending}>
          Cancel
        </Button>
        <Button type="submit" className="min-h-[44px] flex-1 justify-center" loading={details.isPending}>
          Save address
        </Button>
      </div>
    </form>
  );
}
