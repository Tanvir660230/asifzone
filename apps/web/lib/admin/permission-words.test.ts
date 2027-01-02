import { describe, expect, it } from "vitest";
import { NEVER_IN_OWN_ROLE, OWN_ROLE_PERMISSIONS, PERMISSION_NEEDS, type Permission } from "@clothing-brand/shared";
import { wordFor } from "@/lib/ui-words";
import { BN } from "./bn";
import { PERMISSION_GROUPS, permissionWords, setPowers } from "./permission-words";

describe("admin powers in plain words", () => {
  it("lists each power an own role may hold exactly once", () => {
    const listed = PERMISSION_GROUPS.flatMap((g) => g.powers.map(([p]) => p));
    expect([...listed].sort()).toEqual([...OWN_ROLE_PERMISSIONS].sort());
  });
  it("has words for the owner's own powers too", () => {
    for (const p of NEVER_IN_OWN_ROLE) expect(permissionWords(p)).not.toBe(p);
  });
  it("says every power and its group in Bangla", () => {
    const english = [...PERMISSION_GROUPS.flatMap((g) => [g.title, ...g.powers.map(([, words]) => words)]), ...NEVER_IN_OWN_ROLE.map(permissionWords)];
    expect(english.filter((words) => wordFor(BN, words) === words)).toEqual([]);
  });
  it("ticking brings what is needed; clearing takes what needed it", () => {
    const on = setPowers(new Set(), ["payments.record"], true, PERMISSION_NEEDS);
    expect([...on].sort()).toEqual(["orders.read", "payments.read", "payments.record"]);
    expect([...setPowers(new Set<Permission>([...on, "parcels.scan"]), ["orders.read"], false, PERMISSION_NEEDS)]).toEqual(["parcels.scan"]);
  });
});
