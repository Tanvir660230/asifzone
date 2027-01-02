import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures } from "../../test-fixtures";

// Settings › Status names (docs/STATUS_NAMES.md): saved for the store, and told to everyone who signs in to the console.
let before: Prisma.JsonValue = null;
beforeAll(async () => {
  before = (await prisma.storeSetting.findFirst({ select: { orderStatusWords: true } }))?.orderStatusWords ?? null;
});
afterAll(async () => {
  await prisma.storeSetting.updateMany({ where: { id: "singleton" }, data: { orderStatusWords: before ?? Prisma.DbNull } });
  await cleanupFixtures();
  await prisma.$disconnect();
});

describe("status names over HTTP", () => {
  it("saves a name, hands it to the console, refuses a name already taken, and goes back to the built-in ones", async () => {
    const owner = await asOwner();
    const names = async () => (await owner.get("/api/auth/me")).body.orderStatusWords;

    const saved = await owner.patch("/api/settings", { orderStatusWords: { PENDING: "  To  call " } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.settings.orderStatusWords).toEqual({ PENDING: "To call" });
    expect(await names()).toEqual({ PENDING: "To call" });

    const taken = await owner.patch("/api/settings", { orderStatusWords: { PACKED: "Delivered" } });
    expect(taken.status).toBe(400);
    expect(await names()).toEqual({ PENDING: "To call" });

    expect((await owner.patch("/api/settings", { orderStatusWords: null })).status).toBe(200);
    expect(await names()).toEqual({});
  });
});
