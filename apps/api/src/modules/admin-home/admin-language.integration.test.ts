import { afterAll, describe, expect, it } from "vitest";
import { adminLanguageOf } from "@clothing-brand/shared";
import { asOwner, cleanupFixtures } from "../../test-fixtures";

// docs/ADMIN_LANGUAGE.md: each person picks the language of their own console.

const URL = "/api/v1/admin/language";

afterAll(async () => {
  await (await asOwner()).put(URL, { language: "en" });
  await cleanupFixtures();
});

describe("console language", () => {
  it("is English until this person picks another, and comes back with who they are", async () => {
    const owner = await asOwner();
    await owner.put(URL, { language: "en" }).expect(200);
    expect((await owner.get("/api/auth/me")).body.admin.language).toBe("en");
    expect((await owner.put(URL, { language: "bn" }).expect(200)).body).toEqual({ language: "bn" });
    expect((await owner.get("/api/auth/me")).body.admin.language).toBe("bn");
  });
  it("refuses a language the console doesn't have", async () => {
    await (await asOwner()).put(URL, { language: "fr" }).expect(400);
  });
  it("reads an unknown stored value as English", () => {
    expect([null, undefined, "xx", "bn"].map(adminLanguageOf)).toEqual(["en", "en", "en", "bn"]);
  });
});
