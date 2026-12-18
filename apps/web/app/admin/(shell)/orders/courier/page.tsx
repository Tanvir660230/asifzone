"use client";

import { CourierDesk } from "@/components/admin/courier-desk/courier-desk";
import { ListPage } from "@/components/admin/patterns/list-page";

/** Courier desk (docs/COURIER_BRIDGE.md): what Steadfast needs from a person — panel work, returns, money, pickups. */
export default function CourierDeskPage() {
  return (
    <ListPage title="Courier" description="Everything Steadfast needs from you, in one place." descriptionOnPhone className="max-w-3xl">
      <CourierDesk />
    </ListPage>
  );
}
