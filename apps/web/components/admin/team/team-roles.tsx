"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import type { OwnRoleBase, OwnRoleView, Permission } from "@clothing-brand/shared";
import { ROLE_HINTS, ROLE_NAMES } from "@/components/admin/role-summary";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api-client";
import { deleteOwnRole, listAdmins } from "@/lib/auth";
import { OwnRoleForm, type RoleDraft } from "./own-role-form";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/** Team › Roles (docs/OWN_ROLES.md): the store's own roles and the built-in ones they are copied from. */
export function TeamRoles() {
  const t = useUiWords();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin-team"], queryFn: listAdmins });
  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const { confirm, dialog } = useConfirmDialog();
  const remove = useMutation({
    meta: { reportedByCaller: true },
    mutationFn: (role: OwnRoleView) => deleteOwnRole(role.id),
    onSuccess: (_, role) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-team"] });
      toast.success(fill(t("{name} deleted"), { name: role.name }));
    },
    onError: (err) => toast.error(describeApiError(err, "The role couldn't be deleted")),
  });
  if (!data) return null; // the page's own table shows loading and errors

  const builtIn = data.roles;
  const total = data.ownRoleChoices.permissions.length;
  const powersOf = new Map(builtIn.map((r) => [r.role, r.permissions]));
  const people = new Map<string, number>();
  for (const a of data.admins) if (!a.ownRole) people.set(a.role, (people.get(a.role) ?? 0) + 1);
  const copyBuiltIn = (role: string) => setDraft({ copyOf: { basedOn: role as OwnRoleBase, permissions: (powersOf.get(role) ?? []) as Permission[] } });
  const inUse = (r: OwnRoleView) => r.people + r.invites > 0;

  return (
    <section className="mt-8" aria-labelledby="team-roles" data-testid="team-roles">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="team-roles" className="ui-heading"><UiText>Roles</UiText></h2>
          <p className="text-sm text-fg-muted"><UiText>Make your own when a built-in one allows too much or too little.</UiText></p>
        </div>
        <Button variant="outline" size="sm" onClick={() => copyBuiltIn("STAFF")}><Plus size={16} /> Make a role</Button>
      </div>
      <TableContainer>
        <Table className="min-w-[560px]">
          <TableHead>
            <tr>
              <TableHeaderCell>Role</TableHeaderCell>
              <TableHeaderCell>What it may do</TableHeaderCell>
              <TableHeaderCell align="right">People</TableHeaderCell>
              <TableHeaderCell align="right"><span className="sr-only"><UiText>Actions</UiText></span></TableHeaderCell>
            </tr>
          </TableHead>
          <tbody>
            {data.ownRoles.map((r) => (
              <TableRow key={r.id} data-testid="own-role-row">
                <TableCell data-cell="title"><span className="font-medium text-fg">{r.name}</span></TableCell>
                <TableCell className="text-fg-muted"><UiText>{r.permissions.length} of {total} things</UiText> · {fill(t("copied from {role}"), { role: t(ROLE_NAMES[r.basedOn] ?? r.basedOn) })}</TableCell>
                <TableCell align="right" className="tabular-nums">{r.people}</TableCell>
                <TableCell align="right" data-cell="action">
                  <div className="flex justify-end gap-1">
                    <IconButton size="sm" variant="ghost" aria-label={fill(t("Change {name}"), { name: r.name })} onClick={() => setDraft({ edit: r })}><Pencil size={16} /></IconButton>
                    <IconButton size="sm" variant="ghost" aria-label={fill(t("Copy {name}"), { name: r.name })} onClick={() => setDraft({ copyOf: r })}><Copy size={16} /></IconButton>
                    <IconButton
                      size="sm"
                      variant="ghost"
                      aria-label={fill(t("Delete {name}"), { name: r.name })}
                      title={inUse(r) ? t("Give its people another role first") : undefined}
                      disabled={inUse(r) || remove.isPending}
                      onClick={async () => {
                        if (await confirm(fill(t("Delete the role {name}?"), { name: r.name }))) remove.mutate(r);
                      }}
                    >
                      <Trash2 size={16} />
                    </IconButton>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {builtIn.map((r) => (
              <TableRow key={r.role}>
                <TableCell data-cell="title"><span className="font-medium text-fg"><UiText>{ROLE_NAMES[r.role] ?? r.role}</UiText></span></TableCell>
                <TableCell className="text-fg-muted"><UiText>{ROLE_HINTS[r.role]}</UiText></TableCell>
                <TableCell align="right" className="tabular-nums">{people.get(r.role) ?? 0}</TableCell>
                <TableCell align="right" data-cell="action">
                  {r.kind !== "ALL" && (
                    <div className="flex justify-end">
                      <IconButton size="sm" variant="ghost" aria-label={fill(t("Copy {name}"), { name: t(ROLE_NAMES[r.role] ?? r.role) })} onClick={() => copyBuiltIn(r.role)}><Copy size={16} /></IconButton>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </TableContainer>
      {draft && <OwnRoleForm draft={draft} builtIn={builtIn} choices={data.ownRoleChoices} onClose={() => setDraft(null)} />}
      {dialog}
    </section>
  );
}
