import { z } from "zod";
import { MANAGER_EXCLUDED, isPermission, permissionsForRole, type AdminRoleName, type Permission } from "./permissions";

/**
 * Roles a store makes itself (docs/OWN_ROLES.md): a copy of a built-in role with its powers ticked on or off. Such a role
 * can never do more than a manager, so the owner's own powers (team, settings, pay, permanent deletes …) can't be given
 * away by a tick. The person keeps the built-in role it was copied from underneath, which only decides whose shared tasks
 * they see; what they may do comes from the ticks alone.
 */
export const OWN_ROLE_BASES = ["STAFF", "MANAGER", "FINANCE_ADMIN", "ACCOUNTANT", "FINANCE_VIEWER"] as const satisfies readonly AdminRoleName[];
export type OwnRoleBase = (typeof OWN_ROLE_BASES)[number];
export const OWN_ROLES_MAX = 20;

/** Everything an own role may hold. */
export const OWN_ROLE_PERMISSIONS: readonly Permission[] = permissionsForRole("MANAGER");
const allowed = new Set<Permission>(OWN_ROLE_PERMISSIONS);
/** What stays with the owner whatever is ticked. */
export const NEVER_IN_OWN_ROLE: readonly Permission[] = MANAGER_EXCLUDED;

/** To do the one on the left a person must also be able to see the ones on the right: changing orders needs orders. */
export const PERMISSION_NEEDS: Readonly<Partial<Record<Permission, readonly Permission[]>>> = {
  "orders.manage": ["orders.read"],
  "orders.cancel": ["orders.read"],
  "orders.adjust_price": ["orders.read"],
  "orders.approve_price_cut": ["orders.read"],
  "orders.export": ["orders.read"],
  "orders.escalations": ["orders.read"],
  "payments.read": ["orders.read"],
  "payments.record": ["payments.read"],
  "refunds.manage": ["payments.read"],
  "returns.manage": ["orders.read"],
  "returns.reverse_sale": ["returns.manage"],
  "courier.manage": ["orders.read"],
  "courier_costs.record": ["courier_costs.read"],
  "courier_costs.verify": ["courier_costs.read"],
  "catalog.manage": ["catalog.read"],
  "catalog.configure": ["catalog.read"],
  "catalog.export": ["catalog.read"],
  "products.import": ["catalog.manage"],
  "customers.manage": ["customers.read"],
  "customers.message": ["customers.read"],
  "loyalty.adjust": ["customers.read"],
  "campaigns.manage": ["customers.read", "catalog.read"], // a campaign is aimed at people by what they bought
  "analytics.export": ["analytics.read"],
  "ai.use": ["catalog.read", "analytics.read"],
  "inventory.adjust": ["inventory.read"],
  "inventory.count_finalize": ["inventory.read"],
  "finance.transact": ["finance.read"],
  "finance.post": ["finance.read"],
  "finance.reverse": ["finance.read"],
  "finance.reconcile": ["finance.read"],
  "suppliers.manage": ["suppliers.read"],
  "purchasing.read": ["suppliers.read"],
  "purchasing.manage": ["purchasing.read"],
  "purchasing.approve": ["purchasing.read"],
  "purchasing.receive": ["purchasing.read", "inventory.read"], // the purchase form lists what is in stock
  "ap.read": ["suppliers.read"],
  "ap.manage": ["ap.read"],
  "costing.adjust": ["costing.read"],
  "manufacturing.manage": ["manufacturing.read"],
  "manufacturing.approve": ["manufacturing.read"],
  "manufacturing.move_stock": ["manufacturing.read"],
};

/** The ticks an own role really gives: known ones, never an owner's own, each with what it needs; in the list's order. */
export function ownRolePermissions(ticked: readonly string[]): Permission[] {
  const out = new Set<Permission>();
  const add = (p: Permission) => {
    if (out.has(p) || !allowed.has(p)) return;
    out.add(p);
    PERMISSION_NEEDS[p]?.forEach(add);
  };
  for (const p of ticked) if (isPermission(p)) add(p);
  return OWN_ROLE_PERMISSIONS.filter((p) => out.has(p));
}

/** What an admin may do: an owner everything; anyone with an own role its ticks; everyone else their built-in role. */
export function permissionsForAdmin(admin: { role: AdminRoleName; ownRole: { permissions: readonly string[] } | null }): readonly Permission[] {
  if (admin.role === "OWNER" || !admin.ownRole) return permissionsForRole(admin.role);
  return ownRolePermissions(admin.ownRole.permissions);
}

const name = z.string().trim().min(1, "Give the role a name").max(40, "At most 40 letters");
const permissions = z
  .array(z.string().refine((p) => isPermission(p) && allowed.has(p), "An own role can't have this"))
  .min(1, "Tick at least one thing this role may do")
  .max(200);
export const createOwnRoleSchema = z.object({ name, basedOn: z.enum(OWN_ROLE_BASES), permissions }).strict();
export const updateOwnRoleSchema = z.object({ name, permissions }).strict();
export type CreateOwnRoleInput = z.infer<typeof createOwnRoleSchema>;
export type UpdateOwnRoleInput = z.infer<typeof updateOwnRoleSchema>;

export interface OwnRoleView {
  id: string;
  name: string;
  basedOn: OwnRoleBase;
  permissions: Permission[];
  /** Everyone who has it, deactivated people too. */
  people: number;
  /** Invites with it that can still be accepted. */
  invites: number;
}
