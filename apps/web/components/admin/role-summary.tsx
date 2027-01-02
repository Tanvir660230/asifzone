"use client";

import { useQuery } from "@tanstack/react-query";
import type { AdminRoleName } from "@clothing-brand/shared";
import { Select } from "@/components/ui/select";
import { permissionWords } from "@/lib/admin/permission-words";
import { listAdmins } from "@/lib/auth";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/** The built-in roles: naming only. What a role may do comes from the API's role map (GET /api/auth/admins → roles). */
export const ROLE_NAMES: Record<string, string> = {
  OWNER: "Owner",
  STAFF: "Staff",
  MANAGER: "Manager",
  FINANCE_ADMIN: "Finance admin",
  ACCOUNTANT: "Accountant",
  FINANCE_VIEWER: "Finance viewer",
};
export const ROLE_HINTS: Record<string, string> = {
  STAFF: "Runs the store, no books",
  MANAGER: "Store and books, not staff or settings",
  OWNER: "Everything",
  FINANCE_ADMIN: "Books only",
  ACCOUNTANT: "Books only. Records, can't post",
  FINANCE_VIEWER: "Books only. Looks, changes nothing",
};
const ROLE_ORDER: AdminRoleName[] = ["STAFF", "MANAGER", "OWNER", "FINANCE_ADMIN", "ACCOUNTANT", "FINANCE_VIEWER"];

/** What a person's role is called: the store's own role when they have one, else the built-in one. */
export const roleName = (who: { role: string; ownRole?: { name: string } | null }, t: (phrase: string) => string = (phrase) => phrase) =>
  who.ownRole?.name ?? t(ROLE_NAMES[who.role] ?? who.role);

const INTRO: Record<string, string> = {
  STAFF: "runs the store day to day — orders, products, stock, customers, marketing and payments — but can’t:",
  MANAGER: "runs the store and the books day to day — orders, products, stock, customers, marketing, payments and finance entries — but can’t:",
  FINANCE_ADMIN: "runs the books, purchasing and production — nothing else in the Store Console. Can:",
  ACCOUNTANT: "keeps the books day to day — nothing else in the Store Console. Can:",
  FINANCE_VIEWER: "reads the books and reports, and changes nothing. Can:",
};

interface RoleChoice {
  role: AdminRoleName;
  ownRoleId: string | null;
}

/** The role picker of the invite and edit forms: the store's own roles first, then the built-in ones, with what the
 * picked one may do. Reads the Team page's own query (no second request). */
export function RoleField({ id, value, onChange }: { id: string; value: RoleChoice; onChange: (value: RoleChoice) => void }) {
  const { data } = useQuery({ queryKey: ["admin-team"], queryFn: listAdmins });
  const t = useUiWords();
  const own = data?.ownRoles ?? [];
  const builtIn = ROLE_ORDER.map((r) => <option key={r} value={r}>{t(ROLE_NAMES[r] ?? r)} — {t(ROLE_HINTS[r] ?? "")}</option>);
  return (
    <>
      <Select
        id={id}
        value={value.ownRoleId ?? value.role}
        onChange={(e) => {
          const picked = own.find((r) => r.id === e.target.value);
          onChange(picked ? { role: picked.basedOn, ownRoleId: picked.id } : { role: e.target.value as AdminRoleName, ownRoleId: null });
        }}
      >
        {own.length === 0 ? builtIn : (
          <>
            <optgroup label={t("Your roles")}>{own.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>
            <optgroup label={t("Built-in roles")}>{builtIn}</optgroup>
          </>
        )}
      </Select>
      <div className="mt-2"><RoleSummary {...value} /></div>
    </>
  );
}

function RoleSummary({ role, ownRoleId }: RoleChoice) {
  const t = useUiWords();
  const { data } = useQuery({ queryKey: ["admin-team"], queryFn: listAdmins });
  const own = data?.ownRoles.find((r) => r.id === ownRoleId);
  const entry = new Map(data?.roles.map((r) => [r.role, r])).get(role); // the catalog entry of the role being picked
  if (!own && !entry) return null;
  const store = data?.roles.find((r) => r.kind === "STORE");
  const said = own
    ? { name: own.name, intro: "can only do this:", powers: own.permissions as string[] }
    : {
        name: t(ROLE_NAMES[role] ?? role),
        intro: entry!.kind === "ALL" ? "everything in the Store Console, including what Staff can’t do:" : INTRO[role] ?? "Can:",
        powers: entry!.kind === "ALL" ? store?.lacks ?? [] : entry!.kind === "STORE" ? entry!.lacks : entry!.permissions,
      };
  return (
    <div className="rounded-xl bg-surface-muted px-3.5 py-3 text-sm text-fg-muted" aria-live="polite" data-testid="role-summary">
      <p><span className="font-medium text-fg">{said.name}:</span> <UiText>{said.intro}</UiText></p>
      <ul className="mt-1.5 grid list-disc gap-x-6 gap-y-0.5 pl-5 sm:grid-cols-2">
        {[...new Set(said.powers.map(permissionWords))].map((words) => <li key={words}><UiText>{words}</UiText></li>)}
      </ul>
    </div>
  );
}
