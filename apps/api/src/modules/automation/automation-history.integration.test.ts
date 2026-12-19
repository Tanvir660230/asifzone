import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { asOwner } from "../../test-fixtures";
import { listConfigRevisions } from "../../domain/config/config-revisions";
import { createRule, deleteRule, restoreRuleRevision, updateRule } from "./automation.service";
import { getSmsSettings, restoreSmsSettingsRevision, updateSmsSettings } from "../sms-settings/sms-settings.service";

// ERP OS W2: rules and SMS settings keep a change history (who, before, after); a change can be put back as a new change.

const tag = `rulehist${Date.now()}`;
let ownerId: string;
const ruleIds: string[] = [];

beforeAll(async () => {
  ownerId = (await prisma.adminUser.create({ data: { name: `${tag} OWNER`, email: `${tag}@example.test`, passwordHash: "x", role: "OWNER" } })).id;
});

afterAll(async () => {
  await prisma.automationRule.deleteMany({ where: { id: { in: ruleIds } } });
  await prisma.adminUser.deleteMany({ where: { name: { startsWith: tag } } });
  await prisma.$disconnect();
});

const ruleHistory = async (id: string) => (await listConfigRevisions("automation-rules", { entityId: id, limit: 100 })).items;

describe("rule history (ERP OS W2)", () => {
  it("records adding, changing and removing a rule, and a change can be put back", async () => {
    const rule = await createRule({ name: `${tag} big orders`, trigger: "PLACED", conditions: { minTotal: 5000 }, actions: [{ type: "note", text: "Big order" }] }, ownerId);
    ruleIds.push(rule.id);
    let rows = await ruleHistory(rule.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.adminId).toBe(ownerId);

    await updateRule(rule.id, { conditions: { minTotal: 8000 } }, { adminId: ownerId });
    await updateRule(rule.id, { name: `${tag} big orders` }, { adminId: ownerId }); // nothing changed → no row
    rows = await ruleHistory(rule.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.changes).toEqual([{ field: "conditions", before: { minTotal: 5000 }, after: { minTotal: 8000 } }]);

    const back = await restoreRuleRevision(rows[0]!.id, ownerId);
    expect(back.conditions).toEqual({ minTotal: 5000 });
    expect((await ruleHistory(rule.id))[0]!.restoredFromId).toBe(rows[0]!.id);

    // Undoing the creation is refused — switch it off or remove it instead.
    await expect(restoreRuleRevision(rows.at(-1)!.id, ownerId)).rejects.toMatchObject({ statusCode: 409, details: { code: "NOTHING_TO_RESTORE" } });

    await deleteRule(rule.id, { adminId: ownerId });
    const removal = (await ruleHistory(rule.id))[0]!;
    expect(removal.changes.find((c) => c.field === "name")).toEqual({ field: "name", before: `${tag} big orders`, after: null });
    const revived = await restoreRuleRevision(removal.id, ownerId);
    ruleIds.push(revived.id);
    expect(revived).toMatchObject({ name: `${tag} big orders`, trigger: "PLACED", conditions: { minTotal: 5000 }, enabled: true });
    expect(revived.id).not.toBe(rule.id);
  });

  it("over HTTP: owner reads the history and puts a change back", async () => {
    const agent = await asOwner();
    const made = await agent.post("/api/automation/rules", { name: `${tag} http`, trigger: "PLACED", conditions: {}, actions: [{ type: "note", text: "x" }] });
    expect(made.status).toBe(201);
    ruleIds.push(made.body.rule.id);
    expect((await agent.patch(`/api/automation/rules/${made.body.rule.id}`, { enabled: false })).status).toBe(200);
    const list = await agent.get("/api/automation/rules/history?limit=5");
    expect(list.status).toBe(200);
    const row = list.body.items.find((r: { entityId: string; changes: { field: string }[] }) => r.entityId === made.body.rule.id && r.changes[0]?.field === "enabled");
    expect(row.changes).toEqual([{ field: "enabled", before: true, after: false }]);
    const restored = await agent.post(`/api/automation/rules/history/${row.id}/restore`, {});
    expect(restored.status).toBe(200);
    expect(restored.body.rule.enabled).toBe(true);
  });
});

describe("SMS settings history (ERP OS W2)", () => {
  it("records a change with before/after and puts it back", async () => {
    const start = await getSmsSettings();
    try {
      await updateSmsSettings({ customerReviewRequestEnabled: !start.customerReviewRequestEnabled }, { adminId: ownerId });
      const rows = (await listConfigRevisions("sms-settings", { limit: 5 })).items;
      expect(rows[0]!.changes).toEqual([{ field: "customerReviewRequestEnabled", before: start.customerReviewRequestEnabled, after: !start.customerReviewRequestEnabled }]);
      expect(rows[0]!.adminId).toBe(ownerId);
      const back = await restoreSmsSettingsRevision(rows[0]!.id, ownerId);
      expect(back.customerReviewRequestEnabled).toBe(start.customerReviewRequestEnabled);
      expect((await listConfigRevisions("sms-settings", { limit: 1 })).items[0]!.restoredFromId).toBe(rows[0]!.id);
    } finally {
      await updateSmsSettings({ customerReviewRequestEnabled: start.customerReviewRequestEnabled });
    }
  });

  it("over HTTP: history and restore are owner-only routes that work", async () => {
    const agent = await asOwner();
    const start = (await agent.get("/api/sms-settings")).body.settings;
    expect((await agent.patch("/api/sms-settings", { adminDailyBriefEnabled: !start.adminDailyBriefEnabled })).status).toBe(200);
    const list = await agent.get("/api/sms-settings/history?limit=1");
    expect(list.status).toBe(200);
    expect(list.body.items[0].changes[0].field).toBe("adminDailyBriefEnabled");
    const restored = await agent.post(`/api/sms-settings/history/${list.body.items[0].id}/restore`, {});
    expect(restored.status).toBe(200);
    expect(restored.body.settings.adminDailyBriefEnabled).toBe(start.adminDailyBriefEnabled);
  });
});
