"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/account/password-input";
import { getErrorMessage } from "@/lib/api-client";
import { setAdminPhoneLine } from "@/lib/api/phone-calls";
import { UiText } from "@/components/ui/ui-text";

/**
 * Team › a member's own IP Call BD extension. With one, their browser calls go out on it (and the call report shows
 * whose line it was); without, they use the store line from Settings › Integrations.
 */
export function StaffLineForm({
  adminId,
  extension,
  hasPassword,
  onDone,
  onCancel,
}: {
  adminId: string;
  extension: string | null;
  hasPassword: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [ext, setExt] = useState(extension ?? "");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(input: { extension: string | null; password?: string | null }) {
    setSaving(true);
    setError(null);
    try {
      await setAdminPhoneLine(adminId, input);
      onDone();
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't save the phone line"));
    } finally {
      setSaving(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!ext.trim()) return void save({ extension: null, password: null }); // empty = the store line again
    if (!/^\d{2,10}$/.test(ext.trim())) return setError("The extension is digits only, like 55501.");
    if (!hasPassword && !password) return setError("Enter the extension's password.");
    void save({ extension: ext.trim(), ...(password ? { password } : {}) });
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <p className="text-sm text-fg-muted"><UiText>Their browser calls use this extension. Leave it empty to use the store line from Settings › Integrations.</UiText></p>
      <Field htmlFor="sip-extension" label="Extension">
        <Input id="sip-extension" inputMode="numeric" autoComplete="off" value={ext} onChange={(e) => setExt(e.target.value)} placeholder="55501" />
      </Field>
      <Field htmlFor="sip-password" label="Extension password" hint={hasPassword ? "Saved. Type a new one only to change it." : undefined}>
        <PasswordInput id="sip-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      {error && <p role="alert" className="text-sm text-danger-fg">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {extension && (
          <Button type="button" variant="ghost" className="mr-auto text-danger-fg" disabled={saving} onClick={() => void save({ extension: null, password: null })}>
            Remove own line
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={saving}>
          Save
        </Button>
      </div>
    </form>
  );
}
