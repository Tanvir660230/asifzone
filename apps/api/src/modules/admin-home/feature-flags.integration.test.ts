import { afterAll, describe, expect, it } from "vitest";
import { parseFeatureFlags, resolveFeatureFlags } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { asOwner } from "../../test-fixtures";
import { listConfigRevisions } from "../../domain/config/config-revisions";
import { getSettings, updateSettings } from "../settings/settings.service";
import { storeCapabilities } from "./store-capabilities.service";

// ERP OS W3: the owner switches admin features on and off in Settings; the server enforces it; history records it.

afterAll(async () => {
  await updateSettings({ featureOverrides: {} });
  await prisma.$disconnect();
});

describe("feature flag resolution", () => {
  it("installation default, then the owner's choice for switchable flags only", () => {
    expect(parseFeatureFlags("").has("ai-assistant")).toBe(true);
    expect(parseFeatureFlags("-ai-assistant").has("ai-assistant")).toBe(false);
    expect(resolveFeatureFlags("-ai-assistant", { "ai-assistant": true }).has("ai-assistant")).toBe(true);
    expect(resolveFeatureFlags("", { "ai-assistant": false }).has("ai-assistant")).toBe(false);
    // A fixed flag can't be switched by the owner; junk is ignored.
    expect(resolveFeatureFlags("", { "finance-ledger": true, nope: true, "ai-assistant": "yes" }).has("finance-ledger")).toBe(false);
    expect(resolveFeatureFlags("", null).has("ai-assistant")).toBe(true);
  });
});

describe("owner feature switches (ERP OS W3)", () => {
  it("turning the assistant off hides it, refuses its API, and is recorded in the settings history", async () => {
    const owner = await asOwner();
    expect((await storeCapabilities()).features).toContain("ai-assistant");

    const off = await owner.patch("/api/settings", { featureOverrides: { "ai-assistant": false } });
    expect(off.status).toBe(200);
    expect((await getSettings()).featureOverrides).toEqual({ "ai-assistant": false });
    expect((await storeCapabilities()).features).not.toContain("ai-assistant");

    const chat = await owner.post("/api/ai/chat", { messages: [{ role: "user", content: "hello" }] });
    expect(chat.status).toBe(403);
    expect(chat.body.details).toMatchObject({ code: "FEATURE_OFF", feature: "ai-assistant" });

    const latest = (await listConfigRevisions("store-settings", { limit: 1 })).items[0]!;
    expect(latest.changes).toEqual([{ field: "featureOverrides", before: {}, after: { "ai-assistant": false } }]);

    // Putting the change back turns it on again.
    expect((await owner.post(`/api/settings/history/${latest.id}/restore`, {})).status).toBe(200);
    expect((await storeCapabilities()).features).toContain("ai-assistant");
  });

  it("refuses unknown or fixed features", async () => {
    const owner = await asOwner();
    expect((await owner.patch("/api/settings", { featureOverrides: { "finance-ledger": true } })).status).toBe(400);
    expect((await owner.patch("/api/settings", { featureOverrides: { nope: true } })).status).toBe(400);
  });
});
