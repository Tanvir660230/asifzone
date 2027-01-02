import { afterAll, describe, expect, it } from "vitest";
import { HOME_CARD_IDS, arrangeHome } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { asOwner, cleanupFixtures } from "../../test-fixtures";
import { getHomeLayout } from "./home-layout.service";

// docs/HOME_LAYOUT.md: each person arranges their own Home.

const OTHER = `home-${Date.now()}@vitest.invalid`;
const URL = "/api/v1/admin/home-layout";

afterAll(async () => {
  await prisma.adminUser.deleteMany({ where: { email: OTHER } });
  await (await asOwner()).put(URL, { layout: null });
  await cleanupFixtures();
});

describe("arrangeHome", () => {
  it("is the built-in Home when nothing is saved", () => {
    expect(arrangeHome(null)).toEqual(HOME_CARD_IDS.map((id) => ({ id, hidden: false })));
  });
  it("keeps the saved order, drops unknown and repeated cards, and shows a card added since after its neighbour", () => {
    const saved = HOME_CARD_IDS.filter((id) => id !== "profit").reverse();
    const out = arrangeHome({ order: ["gone", ...saved, saved[0]!], hidden: ["gone", "last30"] });
    expect(out.map((c) => c.id)).toEqual(saved.flatMap((id) => (id === "targets" ? ["targets", "profit"] : [id])));
    expect(out.filter((c) => c.hidden).map((c) => c.id)).toEqual(["last30"]);
  });
  it("never hides what needs a person", () => {
    expect(arrangeHome({ order: [], hidden: ["todo"] })[0]).toEqual({ id: "todo", hidden: false });
  });
});

describe("home layout", () => {
  it("is saved per person, and reset", async () => {
    const owner = await asOwner();
    const other = await prisma.adminUser.create({ data: { name: "Other", email: OTHER, passwordHash: "x", role: "STAFF" } });
    expect((await owner.put(URL, { layout: { order: ["last30", "nonsense", "todo"], hidden: ["today", "todo"] } }).expect(200)).body.layout.hidden).toEqual(["today"]);
    const { layout } = (await owner.get(URL).expect(200)).body;
    expect(layout.order).toHaveLength(HOME_CARD_IDS.length);
    expect(layout.order).not.toContain("nonsense");
    expect(await getHomeLayout(other.id)).toBeNull();
    await owner.put(URL, { layout: null }).expect(200);
    expect((await owner.get(URL)).body).toEqual({ layout: null });
  });
  it("refuses something that isn't a layout", async () => {
    await (await asOwner()).put(URL, { layout: { order: "todo" } }).expect(400);
  });
});
