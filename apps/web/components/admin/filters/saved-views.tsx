"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { Home, MoreHorizontal, Pencil, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";
import { useListPreferences } from "@/hooks/use-list-preferences";
import { notifyUrlStateChange } from "@/hooks/use-url-state";
import { getErrorMessage } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { SaveViewButton } from "./save-view-button";
import { applyQuery, currentViewQuery, useSavedViews, type ListView } from "./view-bar";
import { useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const chip = "flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap border text-sm font-medium transition-colors duration-fast ease-smooth";
const off = "border-line bg-surface text-fg hover:border-line-strong";
const on = "border-accent bg-accent text-accent-fg";

/**
 * The saved views of a list whose filters live in the URL (docs/SAVED_VIEWS.md): tap one to apply it, tap again for the
 * plain list. The applied view has a menu: open the list with it, rename, share, delete. Filters changed since offer
 * "Update" beside "Save view". `keepView`: the list's own `view` key (active / trash) is part of what is saved.
 */
export function SavedViews({ listKey, keepView = false, className }: { listKey: string; keepView?: boolean; className?: string }) {
  const say = useUiWords();
  const params = useSearchParams();
  const saved = useSavedViews(listKey);
  const display = useListPreferences(listKey);
  const { confirm, dialog } = useConfirmDialog();
  const menuRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState<ListView | null>(null);
  const [name, setName] = useState("");
  // The view last applied here: once its filters are changed, that is the one "Update" means.
  const [appliedId, setAppliedId] = useState<string | null>(null);

  const query = (raw: string) => currentViewQuery(raw, { keepView });
  const current = query(params.toString());
  const active = saved.views.find((v) => query(v.query) === current && current !== "");
  const edited = !active && current ? saved.views.find((v) => v.id === appliedId && v.mine) : undefined;
  const opensWith = display.prefs.defaultView ?? null;

  const activeId = active?.id;
  useEffect(() => {
    if (activeId) setAppliedId(activeId);
  }, [activeId]);

  // Once per visit, and only on a bare address: a link with filters of its own, or anything picked meanwhile, wins.
  const settled = useRef(false);
  const ready = saved.ready && display.ready;
  useEffect(() => {
    if (settled.current || !ready) return;
    settled.current = true;
    const view = saved.views.find((v) => v.id === opensWith);
    if (!view || window.location.search) return;
    window.history.replaceState(null, "", `${window.location.pathname}?${view.query}`);
    notifyUrlStateChange();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const change = async (work: Promise<unknown>, done: string) => {
    try {
      await work;
      toast.success(done);
      return true;
    } catch (err) {
      toast.error(getErrorMessage(err, "The view couldn't be changed"));
      return false;
    }
  };
  const remove = async (view: ListView) => {
    const ok = await confirm(view.shared ? fill(say("Delete \"{name}\"? It goes away for the whole team."), { name: view.label }) : fill(say("Delete \"{name}\"?"), { name: view.label }), { title: "Delete this view", details: "Only the saved filters go. Nothing in the list is deleted." });
    if (ok && (await change(saved.remove(view.id), "View deleted"))) setAppliedId(null);
  };
  const rename = async (e: FormEvent) => {
    e.preventDefault();
    if (renaming && name.trim() && (await change(saved.update(renaming.id, { label: name.trim() }), "View renamed"))) setRenaming(null);
  };

  return (
    <>
      {saved.views.map((v) => {
        const isOn = active?.id === v.id;
        return (
          <span key={v.id} className={cn("flex shrink-0 items-center", className)} data-testid="saved-view">
            <button
              type="button"
              aria-pressed={isOn}
              title={v.shared && !v.mine && v.createdBy ? fill(say("Shared by {name}"), { name: v.createdBy }) : undefined}
              onClick={() => applyQuery(isOn ? "" : v.query)}
              className={cn(chip, isOn ? "rounded-l-full border-r-0 pl-3 pr-1.5" : "rounded-full px-3", isOn ? on : off)}
            >
              {v.id === opensWith && <Home size={12} aria-label={say("Opens first")} />}
              {v.shared && <Users size={12} aria-label={say("Shared")} />}
              {v.label}
            </button>
            {isOn && (
              <button ref={menuRef} type="button" aria-label={fill(say("Options for view {name}"), { name: v.label })} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)} className={cn(chip, "rounded-r-full border-l-0 pl-1 pr-2.5", on)}>
                <MoreHorizontal size={14} aria-hidden="true" />
              </button>
            )}
          </span>
        );
      })}
      {active && (
        <DropdownMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          anchorRef={menuRef}
          align="start"
          label={fill(say("Options for view {name}"), { name: active.label })}
          items={[
            {
              label: active.id === opensWith ? "Don't open first" : "Open first",
              icon: Home,
              onClick: () => {
                display.update({ defaultView: active.id === opensWith ? null : active.id });
                toast.success(active.id === opensWith ? "This page opens with the full list again" : fill(say("This page now opens with \"{name}\""), { name: active.label }));
              },
            },
            ...(active.mine
              ? [
                  { label: "Rename", icon: Pencil, onClick: () => { setName(active.label); setRenaming(active); } },
                  { label: active.shared ? "Stop sharing" : "Share with the team", icon: Users, onClick: () => void change(saved.update(active.id, { shared: !active.shared }), active.shared ? "Only you see this view now" : "The team sees this view now") },
                  { label: "Delete", icon: Trash2, destructive: true, onClick: () => void remove(active) },
                ]
              : []),
          ]}
        />
      )}
      {edited && (
        <Button variant="ghost" size="sm" className="shrink-0" loading={saved.saving} onClick={() => void change(saved.update(edited.id, { query: current }), fill(say("\"{name}\" updated"), { name: edited.label }))}>
          {fill(say("Update “{name}”"), { name: edited.label })}
        </Button>
      )}
      {current && !active && (
        <SaveViewButton saving={saved.saving} onSave={(label, shared) => saved.save(label, current, shared)} />
      )}
      <Modal open={Boolean(renaming)} onClose={() => setRenaming(null)} title="Rename view" widthClassName="max-w-sm">
        <form onSubmit={rename} className="space-y-4">
          <Field label="Name" htmlFor="rename-view">
            <Input id="rename-view" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setRenaming(null)}>Cancel</Button>
            <Button type="submit" size="sm" disabled={!name.trim()} loading={saved.saving}>Save</Button>
          </div>
        </form>
      </Modal>
      {dialog}
    </>
  );
}
