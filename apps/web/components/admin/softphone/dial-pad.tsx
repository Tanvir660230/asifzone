"use client";

import { Modal } from "@/components/ui/modal";
import { CallFinder } from "./call-finder";
import type { CallOptions } from "./softphone-provider";

interface DialPadProps {
  open: boolean;
  initialNumber?: string;
  busy: boolean;
  onClose: () => void;
  onCall: (number: string, options: CallOptions) => void;
}

/** Call someone, from anywhere: find them, ring one of your last calls again, or type any number (call-finder.tsx). */
export function DialPad({ open, initialNumber = "", busy, onClose, onCall }: DialPadProps) {
  return (
    <Modal open={open} onClose={onClose} title="Call someone" widthClassName="max-w-md">
      {open && <CallFinder key={initialNumber} initial={initialNumber} recentCount={8} busy={busy} autoFocus onCall={onCall} />}
    </Modal>
  );
}
