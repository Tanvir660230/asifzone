"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, SlidersHorizontal } from "lucide-react";
import { HOME_CARDS, arrangeHome, isFixedHomeCard, type HomeCardId, type HomeLayout } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Modal } from "@/components/ui/modal";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { getHomeLayout, saveHomeLayout } from "@/lib/api/admin-home";
import { getErrorMessage } from "@/lib/api-client";
import { UiText } from "@/components/ui/ui-text";

const KEY = ["admin", "home-layout"];
const LABEL = Object.fromEntries(HOME_CARDS.map((c) => [c.id, c.label])) as Record<HomeCardId, string>;
type Card = { id: HomeCardId; hidden: boolean };
export type HomeArrangement = ReturnType<typeof useHomeLayout>;

/** Home as this person arranged it (docs/HOME_LAYOUT.md), kept with their login. Until it is known only the card that can't
 * be hidden shows, so cards never jump; if it can't be read, Home is the built-in one. */
export function useHomeLayout() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: getHomeLayout, staleTime: 5 * 60_000, retry: 1 });
  const layout = query.data?.layout ?? null;
  const cards = arrangeHome(layout);
  const save = useMutation({
    mutationFn: (next: HomeLayout | null) => saveHomeLayout(next),
    onSuccess: (saved) => queryClient.setQueryData(KEY, saved),
  });
  return {
    cards,
    custom: layout !== null,
    ready: !query.isLoading,
    shown: query.isLoading ? cards.filter((c) => isFixedHomeCard(c.id)).map((c) => c.id) : cards.filter((c) => !c.hidden).map((c) => c.id),
    save,
  };
}

/** "Arrange" on Home: move cards up and down, or switch one off. Lists only the cards this person's role can see. */
export function ArrangeHomeButton({ home, available, className }: { home: HomeArrangement; available: (id: HomeCardId) => boolean; className?: string }) {
  const [draft, setDraft] = useState<Card[] | null>(null);
  const rows = (draft ?? []).filter((c) => available(c.id));

  function swap(a: HomeCardId, b: HomeCardId) {
    setDraft((cur) => {
      const next = [...cur!];
      const i = next.findIndex((c) => c.id === a);
      const j = next.findIndex((c) => c.id === b);
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  }
  function save(layout: HomeLayout | null) {
    home.save.mutate(layout, {
      onSuccess: () => {
        setDraft(null);
        toast.success(layout ? "Home is arranged your way" : "Home is back as it came");
      },
      onError: (err) => toast.error(getErrorMessage(err, "Couldn't save your Home")),
    });
  }

  return (
    <>
      <Button variant="outline" className={className} disabled={!home.ready} onClick={() => setDraft(home.cards)}>
        <SlidersHorizontal size={16} aria-hidden="true" /> Arrange
      </Button>
      <Modal
        open={draft !== null}
        onClose={() => setDraft(null)}
        title="Arrange Home"
        description="Only your own Home changes, on every device you sign in on."
        widthClassName="max-w-lg"
        footer={
          <>
            {home.custom && (
              <Button variant="ghost" className="mr-auto" disabled={home.save.isPending} onClick={() => save(null)}>
                Reset
              </Button>
            )}
            <Button variant="outline" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button loading={home.save.isPending} onClick={() => save({ order: draft!.map((c) => c.id), hidden: draft!.filter((c) => c.hidden).map((c) => c.id) })}>
              Save
            </Button>
          </>
        }
      >
        <ol className="divide-y divide-line-subtle" aria-label="Cards on Home">
          {rows.map((card, i) => (
            <li key={card.id} className="flex min-h-12 items-center gap-2 py-1.5 sm:min-h-10 sm:py-0.5" data-testid={`home-card-${card.id}`}>
              <IconButton type="button" aria-label={`Move ${LABEL[card.id]} up`} disabled={i === 0} onClick={() => swap(card.id, rows[i - 1]!.id)}>
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </IconButton>
              <IconButton type="button" aria-label={`Move ${LABEL[card.id]} down`} disabled={i === rows.length - 1} onClick={() => swap(card.id, rows[i + 1]!.id)}>
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </IconButton>
              <span className={card.hidden ? "min-w-0 flex-1 text-sm text-fg-subtle" : "min-w-0 flex-1 text-sm font-medium text-fg"}>{LABEL[card.id]}</span>
              {isFixedHomeCard(card.id) ? (
                <span className="text-xs text-fg-muted"><UiText>Always shown</UiText></span>
              ) : (
                <Switch
                  aria-label={`Show ${LABEL[card.id]}`}
                  checked={!card.hidden}
                  onChange={(on) => setDraft((cur) => cur!.map((c) => (c.id === card.id ? { ...c, hidden: !on } : c)))}
                />
              )}
            </li>
          ))}
        </ol>
      </Modal>
    </>
  );
}
