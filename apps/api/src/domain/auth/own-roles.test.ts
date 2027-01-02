import { describe, expect, it } from "vitest";
import { MANAGER_EXCLUDED, OWN_ROLE_PERMISSIONS, PERMISSIONS, PERMISSION_NEEDS, createOwnRoleSchema, ownRolePermissions, permissionsForAdmin, permissionsForRole, type Permission } from "@clothing-brand/shared";

describe("roles a store makes itself", () => {
  it("never do more than a manager, even when an owner's power is stored in one", () => {
    expect(ownRolePermissions([...PERMISSIONS, "made.up"])).toEqual(OWN_ROLE_PERMISSIONS);
    for (const p of MANAGER_EXCLUDED) {
      expect(ownRolePermissions([p]), p).toEqual([]);
      expect(createOwnRoleSchema.safeParse({ name: "X", basedOn: "STAFF", permissions: [p] }).success, p).toBe(false);
    }
    expect(createOwnRoleSchema.safeParse({ name: "X", basedOn: "OWNER", permissions: ["orders.read"] }).success).toBe(false);
  });

  it("include what a tick needs to work, all the way down", () => {
    expect(new Set(ownRolePermissions(["returns.reverse_sale"]))).toEqual(new Set(["returns.reverse_sale", "returns.manage", "orders.read"]));
    for (const [p, needs] of Object.entries(PERMISSION_NEEDS)) for (const need of needs!) expect(OWN_ROLE_PERMISSIONS, `${p} needs ${need}`).toContain(need);
  });

  it("the built-in roles already hold what their powers need, so a copy changes nothing", () => {
    for (const role of ["STAFF", "MANAGER", "FINANCE_ADMIN", "ACCOUNTANT", "FINANCE_VIEWER"] as const) {
      const own = permissionsForRole(role) as readonly Permission[];
      expect([...ownRolePermissions(own)].sort(), role).toEqual([...own].sort());
    }
  });

  it("decide alone what the person may do; an owner stays an owner", () => {
    expect(permissionsForAdmin({ role: "MANAGER", ownRole: { permissions: ["parcels.scan"] } })).toEqual(["parcels.scan"]);
    expect(permissionsForAdmin({ role: "MANAGER", ownRole: { permissions: [] } })).toEqual([]);
    expect(permissionsForAdmin({ role: "STAFF", ownRole: null })).toEqual(permissionsForRole("STAFF"));
    expect(permissionsForAdmin({ role: "OWNER", ownRole: { permissions: ["parcels.scan"] } })).toEqual(PERMISSIONS);
  });
});
