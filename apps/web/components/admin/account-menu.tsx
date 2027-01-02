"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Keyboard, Languages, LogOut, MonitorSmartphone, ShieldCheck, ShieldOff } from "lucide-react";
import type { AdminLanguage } from "@clothing-brand/shared";
import { logoutAdmin, logoutAllDevices, saveAdminLanguage } from "@/lib/auth";
import { useCurrentAdmin } from "@/hooks/use-current-admin";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { Popover } from "@/components/ui/popover";
import { SegmentedControl } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { UiText } from "@/components/ui/ui-text";
import { ActiveSessionsDialog } from "@/components/admin/active-sessions-dialog";
import { roleName } from "@/components/admin/role-summary";
import { TwoStepDialog } from "@/components/admin/two-step-dialog";
import { loadBanglaWords } from "@/lib/admin/bangla-words";

/** "Store Owner" -> "SO" — fallback avatar monogram, same convention as the storefront header's logo fallback. */
function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** The toolbar's avatar and its menu: who is signed in, keyboard shortcuts, and signing out (here or everywhere). */
export function AccountMenu({ onShowShortcuts }: { onShowShortcuts: () => void }) {
  const { data, isLoading } = useCurrentAdmin();
  const router = useRouter();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [open, setOpen] = useState(false);
  const [signingOutEverywhere, setSigningOutEverywhere] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [twoStepOpen, setTwoStepOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const admin = data?.admin;
  const queryClient = useQueryClient();
  const [savingLanguage, setSavingLanguage] = useState(false);

  async function pickLanguage(language: AdminLanguage) {
    if (savingLanguage || !admin || language === (admin.language ?? "en")) return;
    setSavingLanguage(true);
    try {
      if (language === "bn") await loadBanglaWords();
      await saveAdminLanguage(language);
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["current-admin"] });
    } catch {
      toast.error("Couldn't change the language. Try again.");
    } finally {
      setSavingLanguage(false);
    }
  }

  async function handleLogout() {
    setOpen(false);
    await logoutAdmin();
    router.replace("/admin/login");
  }

  async function handleLogoutEverywhere() {
    setOpen(false);
    if (!(await confirm("Sign out of every device and browser signed in as you? You'll need to log in again here too.")))
      return;
    setSigningOutEverywhere(true);
    try {
      await logoutAllDevices();
      router.replace("/admin/login");
    } catch {
      toast.error("Couldn't sign out of all devices — try again.");
      setSigningOutEverywhere(false);
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={admin ? `Account: ${admin.name}` : "Account"}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-line text-xs font-semibold text-fg transition-shadow duration-fast ease-smooth hover:ring-4 hover:ring-accent/[0.06]"
      >
        {isLoading || !admin ? "…" : getInitials(admin.name)}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={triggerRef} align="end" className="w-60 p-1.5">
        {admin && (
          <div className="px-2.5 pb-2 pt-1.5">
            <p className="truncate text-sm font-semibold text-fg">{admin.name}</p>
            <p className="truncate text-xs text-fg-muted">
              {admin.email} · {roleName(admin)}
            </p>
          </div>
        )}
        <div className="my-1 border-t border-line-subtle" />
        {/* Both names in their own script, so either reader finds the way back. */}
        <div className="flex items-center gap-2.5 px-2.5 py-1.5 text-sm text-fg">
          <Languages size={15} className="shrink-0 text-fg-subtle" aria-hidden />
          <SegmentedControl<AdminLanguage>
            aria-label="Language of this console"
            value={admin?.language ?? "en"}
            onChange={(l) => void pickLanguage(l)}
            options={[{ value: "en", label: "English" }, { value: "bn", label: "বাংলা" }]}
          />
        </div>
        {/* No keyboard on a phone — nothing to list there. */}
        <button
          type="button"
          className="ui-menu-item max-md:hidden"
          onClick={() => {
            setOpen(false);
            onShowShortcuts();
          }}
        >
          <Keyboard size={15} aria-hidden />
          <UiText>Keyboard shortcuts</UiText>
        </button>
        <button
          type="button"
          className="ui-menu-item"
          onClick={() => {
            setOpen(false);
            setSessionsOpen(true);
          }}
        >
          <MonitorSmartphone size={15} aria-hidden />
          <UiText>Active sessions</UiText>
        </button>
        <button
          type="button"
          className="ui-menu-item"
          onClick={() => {
            setOpen(false);
            setTwoStepOpen(true);
          }}
        >
          <ShieldCheck size={15} aria-hidden />
          <span className="flex-1"><UiText>2-step sign-in</UiText></span>
          <span className={admin?.twoStepEnabled ? "text-xs text-success-fg" : "text-xs text-fg-muted"}>{admin?.twoStepEnabled ? "On" : "Off"}</span>
        </button>
        <div className="my-1 border-t border-line-subtle" />
        <button type="button" className="ui-menu-item" onClick={handleLogout}>
          <LogOut size={15} aria-hidden />
          <UiText>Log out</UiText>
        </button>
        <button type="button" className="ui-menu-item" onClick={handleLogoutEverywhere} disabled={signingOutEverywhere}>
          <ShieldOff size={15} aria-hidden />
          <UiText>{signingOutEverywhere ? "Signing out everywhere…" : "Log out of all devices"}</UiText>
        </button>
      </Popover>
      {confirmDialog}
      <ActiveSessionsDialog open={sessionsOpen} onClose={() => setSessionsOpen(false)} />
      <TwoStepDialog open={twoStepOpen} onClose={() => setTwoStepOpen(false)} enabled={Boolean(admin?.twoStepEnabled)} />
    </>
  );
}
