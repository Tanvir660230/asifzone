"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import type { Order } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { SegmentedControl } from "@/components/ui/tabs";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import type { AlternateCourierId } from "@/lib/api/admin-orders";
import { ApiError } from "@/lib/api-client";
import { invalidateOrderQueries } from "../order-domain";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

const NAMES: Record<AlternateCourierId, string> = { pathao: "Pathao", redx: "RedX" };

/**
 * Book this order with Pathao or RedX instead of the main courier (ERP redesign 2026-12-17). Staff pick the courier and
 * its place (the order's thana is matched to the courier's own list first) and press Book — nothing books by itself.
 * Quiet by default: a folded line under the main booking button.
 */
export function AlternateCourierBooking({ order }: { order: Pick<Order, "id" | "orderNumber"> }) {
  const say = useUiWords();
  const [courier, setCourier] = useState<AlternateCourierId>("pathao");
  const [pick, setPick] = useState<{ cityId?: number; zoneId?: number; areaId?: number }>({});
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const places = useQuery({
    queryKey: ["admin", "orders", order.id, "alternate-courier", courier, pick.cityId ?? null, pick.zoneId ?? null],
    queryFn: () => adminOrdersApi.alternateCourierPlaces(order.id, courier, { cityId: pick.cityId, zoneId: pick.zoneId }),
    enabled: open,
    staleTime: 10 * 60_000,
  });
  const data = places.data;
  const cityId = pick.cityId ?? data?.suggested.cityId;
  const zoneId = pick.zoneId ?? data?.suggested.zoneId;
  const areaId = pick.areaId ?? data?.suggested.areaId;
  const area = data?.areas.find((a) => a.id === areaId);

  const book = useMutation({
    mutationFn: () => adminOrdersApi.bookAlternateCourier(order.id, courier, { cityId, zoneId, areaId, areaName: area?.name }),
    onSuccess: () => {
      invalidateOrderQueries(queryClient, order.id);
      toast.success(fill(say("{order} booked with {courier}"), { order: order.orderNumber, courier: NAMES[courier] }));
    },
    onError: (err) => toast.error(errorText(err, fill(say("Couldn't book with {courier}"), { courier: NAMES[courier] }))),
  });

  const ready = courier === "pathao" ? Boolean(cityId && zoneId) : Boolean(areaId);

  return (
    <details className="ui-inset p-3.5" data-testid="alternate-courier" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-sm font-medium text-fg"><UiText>Book with Pathao or RedX instead</UiText></summary>
      <div className="mt-3 space-y-3">
        <SegmentedControl
          aria-label={say("Courier")}
          value={courier}
          onChange={(v) => {
            setCourier(v);
            setPick({});
          }}
          options={[
            { value: "pathao", label: "Pathao" },
            { value: "redx", label: "RedX" },
          ]}
        />
        {places.isLoading && <p className="text-sm text-fg-muted">{fill(say("Loading {courier}'s areas…"), { courier: NAMES[courier] })}</p>}
        {places.isError && <p className="text-sm text-danger-fg">{errorText(places.error, fill(say("Couldn't load {courier}'s areas"), { courier: NAMES[courier] }))}</p>}
        {data && !data.configured && (
          <p className="text-sm text-fg-muted">
            <UiText><span>{NAMES[courier]}</span> isn&apos;t connected yet —{" "}
            <Link href="/admin/settings?pane=integrations" className="font-medium text-fg underline underline-offset-2 hover:text-accent">
              <UiText>add its keys in Settings › Integrations</UiText>
            </Link>.</UiText>
          </p>
        )}
        {data?.configured && (
          <div className="grid gap-3 sm:grid-cols-3">
            {courier === "pathao" && (
              <>
                <Field label="City" htmlFor="alt-city">
                  <Select id="alt-city" value={cityId ?? ""} onChange={(e) => setPick({ cityId: Number(e.target.value) || undefined })}>
                    <option value=""><UiText>Pick a city</UiText></option>
                    {data.cities.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Zone" htmlFor="alt-zone">
                  <Select id="alt-zone" value={zoneId ?? ""} onChange={(e) => setPick({ cityId, zoneId: Number(e.target.value) || undefined })} disabled={!cityId}>
                    <option value=""><UiText>Pick a zone</UiText></option>
                    {data.zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </>
            )}
            <Field label={courier === "pathao" ? "Area (optional)" : "Delivery area"} htmlFor="alt-area">
              <Select id="alt-area" value={areaId ?? ""} onChange={(e) => setPick({ cityId, zoneId, areaId: Number(e.target.value) || undefined })} disabled={courier === "pathao" && !zoneId}>
                <option value=""><UiText>{courier === "pathao" ? "Any area in the zone" : "Pick an area"}</UiText></option>
                {data.areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        {data?.configured && (
          <Button size="sm" loading={book.isPending} disabled={!ready} onClick={() => book.mutate()}>
            <Truck size={14} aria-hidden="true" /> Book with {NAMES[courier]}
          </Button>
        )}
      </div>
    </details>
  );
}
