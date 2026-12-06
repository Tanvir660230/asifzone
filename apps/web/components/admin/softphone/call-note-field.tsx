"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { setCallNote } from "@/lib/api/phone-calls";

/** After a call: one or two lines on what was said, kept in the customer's history for whoever calls next. */
export function CallNoteField({ callId }: { callId: string }) {
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState("");
  const save = useMutation({
    mutationFn: (text: string) => setCallNote(callId, text),
    onSuccess: (_r, text) => setSaved(text),
  });
  const dirty = note.trim() !== saved.trim();

  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) save.mutate(note.trim());
      }}
    >
      <label
        htmlFor={`call-note-${callId}`}
        className="text-xs font-medium text-fg-muted"
      >
        What was said? <span className="font-normal">(optional)</span>
      </label>
      <Textarea
        id={`call-note-${callId}`}
        rows={2}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="e.g. Wants size L, call after 5 pm"
        className="text-sm"
      />
      <div className="flex items-center justify-end gap-2">
        {save.isError && (
          <span className="mr-auto text-xs text-danger-600">
            Couldn&apos;t save. Try again.
          </span>
        )}
        {!dirty && saved && (
          <span
            className="mr-auto inline-flex items-center gap-1 text-xs text-success-700"
            role="status"
          >
            <Check size={13} aria-hidden="true" /> Saved
          </span>
        )}
        <Button
          type="submit"
          size="sm"
          variant="outline"
          loading={save.isPending}
          disabled={!dirty}
        >
          Save note
        </Button>
      </div>
    </form>
  );
}
