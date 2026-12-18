import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "../../config/prisma";
import { asOwner } from "../../test-fixtures";
import { listConfigRevisions } from "../../domain/config/config-revisions";
import { LEGACY_ZONE_KEYS } from "../../domain/pricing/pricing-config";
import { createShippingZone, deleteShippingZone, listShippingZones, restoreZoneRevision, updateShippingZone } from "./shipping-zones.service";

// ERP OS W2: delivery zones keep a change history (who, before, after) and a change can be put back as a new change.

const created: string[] = [];
afterAll(async () => {
  await prisma.shippingZone.deleteMany({ where: { id: { in: created } } });
  await prisma.$disconnect();
});

async function zoneHistory(zoneId: string) {
  return (await listConfigRevisions("shipping-zones", { entityId: zoneId, limit: 100 })).items;
}

describe("delivery zone history (ERP OS W2)", () => {
  it("records adding, changing and removing a zone, with only the fields that changed", async () => {
    const zone = await createShippingZone({ name: "Hist Gazipur", priority: 40, isActive: true, matches: [{ field: "DISTRICT", value: "Gazipur" }], fee: 90, freeOverAmount: null });
    created.push(zone.id);
    let rows = await zoneHistory(zone.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.changes.find((c) => c.field === "fee")).toEqual({ field: "fee", before: null, after: 90 });

    await updateShippingZone(zone.id, { fee: 110 });
    await updateShippingZone(zone.id, { name: "Hist Gazipur" }); // nothing changed → no row
    rows = await zoneHistory(zone.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.changes).toEqual([{ field: "fee", before: 90, after: 110 }]);

    await deleteShippingZone(zone.id);
    rows = await zoneHistory(zone.id);
    expect(rows).toHaveLength(3);
    expect(rows[0]!.changes.find((c) => c.field === "name")).toEqual({ field: "name", before: "Hist Gazipur", after: null });
  });

  it("puts a fee back as a new change, and brings a removed zone back", async () => {
    const zone = await createShippingZone({ name: "Hist Narsingdi", priority: 30, isActive: true, matches: [{ field: "DISTRICT", value: "Narsingdi" }], fee: 80, freeOverAmount: 2500 });
    created.push(zone.id);
    const changed = await updateShippingZone(zone.id, { fee: 150 });
    expect(changed.fee).toBe(150);
    const feeChange = (await zoneHistory(zone.id))[0]!;

    const { zone: back } = await restoreZoneRevision(feeChange.id, null);
    expect(back.fee).toBe(80);
    const latest = (await zoneHistory(zone.id))[0]!;
    expect(latest.restoredFromId).toBe(feeChange.id);
    expect(latest.changes).toEqual([{ field: "fee", before: 150, after: 80 }]);

    // Undoing the creation is refused — remove the zone instead.
    const creation = (await zoneHistory(zone.id)).at(-1)!;
    await expect(restoreZoneRevision(creation.id, null)).rejects.toMatchObject({ statusCode: 409, details: { code: "NOTHING_TO_RESTORE" } });

    await deleteShippingZone(zone.id);
    const removal = (await zoneHistory(zone.id))[0]!;
    const { zone: revived } = await restoreZoneRevision(removal.id, null);
    created.push(revived.id);
    expect(revived).toMatchObject({ name: "Hist Narsingdi", fee: 80, freeOverAmount: 2500, priority: 30, matches: [{ field: "DISTRICT", value: "Narsingdi" }] });
    expect(revived.id).not.toBe(zone.id);
  });

  it("a put-back still keeps the seeded zone rules and the legacy fee mirror", async () => {
    const dhaka = (await listShippingZones()).find((z) => z.key === LEGACY_ZONE_KEYS.insideDhaka)!;
    try {
      await updateShippingZone(dhaka.id, { fee: dhaka.fee + 5 });
      const change = (await zoneHistory(dhaka.id))[0]!;
      await restoreZoneRevision(change.id, null);
      const store = await prisma.storeSetting.findUniqueOrThrow({ where: { id: "singleton" } });
      expect(Number(store.shippingFeeDhaka)).toBe(dhaka.fee);
    } finally {
      await updateShippingZone(dhaka.id, { fee: dhaka.fee });
    }
  });

  it("over HTTP: history lists the owner's changes and restore is owner-only like the rest of zones", async () => {
    const agent = await asOwner();
    const made = await agent.post("/api/settings/shipping-zones", { name: "Hist Http", priority: 10, isActive: true, matches: [{ field: "DISTRICT", value: "Tangail" }], fee: 70, freeOverAmount: null });
    expect(made.status).toBe(201);
    created.push(made.body.id);
    expect((await agent.patch(`/api/settings/shipping-zones/${made.body.id}`, { fee: 75 })).status).toBe(200);
    const list = await agent.get("/api/settings/shipping-zones/history?limit=5");
    expect(list.status).toBe(200);
    const row = list.body.items.find((r: { entityId: string }) => r.entityId === made.body.id);
    expect(row).toMatchObject({ scope: "shipping-zones", changes: [{ field: "fee", before: 70, after: 75 }] });
    expect(row.adminId).toBeTruthy();
    const restored = await agent.post(`/api/settings/shipping-zones/history/${row.id}/restore`, {});
    expect(restored.status).toBe(200);
    expect(restored.body.zone.fee).toBe(70);
    expect((await agent.post("/api/settings/shipping-zones/history/nope/restore", {})).status).toBe(404);
  });
});
