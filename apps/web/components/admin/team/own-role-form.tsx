"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { OwnRoleBase, OwnRoleView, Permission } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useDiscardGuard } from "@/components/ui/discard-guard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { ROLE_HINTS, ROLE_NAMES } from "@/components/admin/role-summary";
import { PERMISSION_GROUPS, permissionWords, setPowers } from "@/lib/admin/permission-words";
import { describeApiError } from "@/lib/api-client";
import { createOwnRole, updateOwnRole, type OwnRoleChoices, type RoleCatalogEntry } from "@/lib/auth";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/** A new role starts from a built-in one (or from another of the store's own); an existing one is changed in place. */
export type RoleDraft = { edit: OwnRoleView } | { copyOf: { basedOn: OwnRoleBase; permissions: readonly Permission[]; name?: string } };

/** The form's empty start; such a role is a Staff one underneath, for shared tasks only. */
const NOTHING = "NOTHING";

interface Props {
  draft: RoleDraft;
  builtIn: RoleCatalogEntry[];
  choices: OwnRoleChoices;
  onClose: () => void;
}

export function OwnRoleForm({ draft, builtIn, choices, onClose }: Props) {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const formId = useId();
  const editing = "edit" in draft ? draft.edit : null;
  const start = "edit" in draft ? draft.edit : draft.copyOf;
  const [name, setName] = useState(editing?.name ?? "");
  const [from, setFrom] = useState<OwnRoleBase | typeof NOTHING>(start.basedOn);
  const [ticked, setTicked] = useState<ReadonlySet<Permission>>(() => new Set(start.permissions));
  const [touched, setTouched] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const save = useMutation({
    meta: { reportedByCaller: true },
    mutationFn: () => {
      const permissions = choices.permissions.filter((p) => ticked.has(p));
      return editing ? updateOwnRole(editing.id, { name: name.trim(), permissions }) : createOwnRole({ name: name.trim(), basedOn: from === NOTHING ? "STAFF" : from, permissions });
    },
    onSuccess: ({ role }) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-team"] });
      toast.success(fill(say(editing ? "{name} saved" : "{name} is ready. Give it to someone from their ⋯ menu"), { name: role.name }));
      onClose();
    },
    onError: (err) => toast.error(describeApiError(err, "The role couldn't be saved")),
  });
  const { requestClose, prompt } = useDiscardGuard(touched && !save.isPending, onClose);

  const set = (powers: readonly Permission[], on: boolean) => {
    setTouched(true);
    setTicked((t) => setPowers(t, powers, on, choices.needs));
  };
  const startFrom = (role: OwnRoleBase | typeof NOTHING) => {
    setFrom(role);
    setTicked(new Set((new Map(builtIn.map((r) => [r.role, r.permissions])).get(role) ?? []) as Permission[]));
  };
  const affected = editing?.people ?? 0;

  return (
    <Modal
      open
      onClose={requestClose}
      title={editing ? fill(say("Change {name}"), { name: editing.name }) : "Make a role"}
      description="Tick what this role may do. It can do nothing else."
      widthClassName="max-w-4xl"
      footer={prompt ?? (
        <>
          <p className="mr-auto self-center text-sm text-fg-muted" aria-live="polite">
            <UiText>{ticked.size === 0 ? "Tick at least one" : `${ticked.size} of ${choices.permissions.length}`}
            {affected > 0 && ` · ${affected} ${affected === 1 ? "person changes" : "people change"} right away`}</UiText>
          </p>
          <Button type="button" variant="outline" onClick={requestClose}>Cancel</Button>
          <Button type="submit" form={formId} loading={save.isPending} disabled={ticked.size === 0} data-testid="own-role-save">Save</Button>
        </>
      )}
    >
      <form
        id={formId}
        data-testid="own-role-form"
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) {
            setNameError("Give the role a name");
            document.getElementById("own-role-name")?.focus();
            return;
          }
          save.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="own-role-name">Name</Label>
            <Input
              id="own-role-name"
              value={name}
              maxLength={40}
              autoComplete="off"
              placeholder="Packer"
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? "own-role-name-error" : undefined}
              onChange={(e) => {
                setName(e.target.value);
                setNameError(null);
                setTouched(true);
              }}
            />
            {nameError && <p id="own-role-name-error" className="ui-field-error"><UiText>{nameError}</UiText></p>}
          </div>
          {!editing && (
            <div>
              <Label htmlFor="own-role-from">Start from</Label>
              <Select id="own-role-from" value={from} onChange={(e) => startFrom(e.target.value as OwnRoleBase | typeof NOTHING)}>
                <option value={NOTHING}><UiText>Nothing ticked</UiText></option>
                {builtIn.filter((r) => r.kind !== "ALL").map((r) => <option key={r.role} value={r.role}>{say(ROLE_NAMES[r.role] ?? r.role)} — {say(ROLE_HINTS[r.role] ?? "")}</option>)}
              </Select>
            </div>
          )}
        </div>

        <div className="-mb-4 gap-4 md:columns-2">
          {PERMISSION_GROUPS.map((group) => {
            const powers = group.powers.filter(([p]) => choices.permissions.includes(p));
            const on = powers.filter(([p]) => ticked.has(p)).length;
            if (!powers.length) return null;
            return (
              <fieldset key={group.title} className="ui-inset mb-4 break-inside-avoid p-3.5">
                <legend className="sr-only"><UiText>{group.title}</UiText></legend>
                <div className="mb-1 flex items-center justify-between gap-3">
                  <p className="ui-subheading" aria-hidden="true"><UiText>{group.title}</UiText></p>
                  <button
                    type="button"
                    className="ui-hit text-xs font-medium text-accent underline-offset-4 hover:underline"
                    aria-label={fill(say(on === powers.length ? "Clear all of {name}" : "Tick all of {name}"), { name: say(group.title) })}
                    onClick={() => set(powers.map(([p]) => p), on !== powers.length)}
                  >
                    <UiText>{on === powers.length ? "Clear all" : "Tick all"}</UiText>
                  </button>
                </div>
                {powers.map(([power, words]) => (
                  <label key={power} className="flex min-h-9 cursor-pointer items-center gap-2.5 py-1 text-sm text-fg [@media(pointer:coarse)]:min-h-11">
                    <Checkbox checked={ticked.has(power)} onChange={(e) => set([power], e.target.checked)} />
                    <span className="min-w-0"><UiText>{words}</UiText></span>
                  </label>
                ))}
              </fieldset>
            );
          })}
        </div>

        <div className="rounded-xl bg-surface-muted px-3.5 py-3 text-sm text-fg-muted">
          <p className="font-medium text-fg"><UiText>Only an owner can</UiText></p>
          <p className="mt-1">{choices.never.map((p) => say(permissionWords(p))).join(" · ")}</p>
        </div>
      </form>
    </Modal>
  );
}
