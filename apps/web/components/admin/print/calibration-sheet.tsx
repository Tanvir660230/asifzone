"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SegmentedControl } from "@/components/ui/tabs";
import { calibratedOffset, CALIBRATION_MAX_READING } from "@/lib/label-calibration";

type Edge = "left" | "right" | "top" | "bottom";
const EDGES: Array<{ edge: Edge; letter: string; label: string }> = [
  { edge: "left", letter: "L", label: "Left edge" },
  { edge: "right", letter: "R", label: "Right edge" },
  { edge: "top", letter: "T", label: "Top edge" },
  { edge: "bottom", letter: "B", label: "Bottom edge" },
];
const READINGS = Array.from({ length: CALIBRATION_MAX_READING + 1 }, (_, n) => ({ value: n, label: String(n) }));

export interface CalibrationSheetProps {
  open: boolean;
  onClose: () => void;
  offsetXmm: number;
  offsetYmm: number;
  /** Prints the calibration sticker with the current offset. */
  onPrintCalibration: () => void;
  onApply: (offset: { offsetXmm: number; offsetYmm: number }) => void;
}

/**
 * Printer calibration in three taps (docs/superpowers/plans/2026-12-11-print-settings-sync.md, task 5): print the
 * calibration sticker, say which number is the first one readable at each edge, apply. Nothing to measure by hand.
 */
export function CalibrationSheet({ open, onClose, offsetXmm, offsetYmm, onPrintCalibration, onApply }: CalibrationSheetProps) {
  const [printed, setPrinted] = useState(false);
  const [cut, setCut] = useState<Record<Edge, number>>({ left: 0, right: 0, top: 0, bottom: 0 });
  const nextX = calibratedOffset(offsetXmm, cut.left, cut.right);
  const nextY = calibratedOffset(offsetYmm, cut.top, cut.bottom);
  const unchanged = nextX === offsetXmm && nextY === offsetYmm;

  function close() {
    setPrinted(false);
    setCut({ left: 0, right: 0, top: 0, bottom: 0 });
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Calibrate the sticker printer"
      description="Find out how far your printer shifts the print, and correct it once. It's remembered for this device."
      widthClassName="max-w-md"
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={close}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!printed || unchanged}
            data-testid="calibration-apply"
            onClick={() => {
              onApply({ offsetXmm: nextX, offsetYmm: nextY });
              close();
            }}
          >
            Apply correction
          </Button>
        </div>
      }
    >
      <ol className="space-y-5 text-sm text-ink-700">
        <li>
          <p className="font-medium text-fg">1. Print the calibration sticker</p>
          <p className="mt-0.5 text-xs text-fg-muted">Each edge has small lines numbered 0 to 5, counted in millimetres from that edge.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            data-testid="calibration-print"
            onClick={() => {
              onPrintCalibration();
              setPrinted(true);
            }}
          >
            <Printer size={14} aria-hidden /> Print calibration sticker
          </Button>
        </li>
        <li className={printed ? undefined : "opacity-50"}>
          <p className="font-medium text-fg">2. At each edge, tap the first number you can read</p>
          <p className="mt-0.5 text-xs text-fg-muted">{printed ? "0 means nothing is cut on that side." : "Print the calibration sticker first."}</p>
          {printed && (
            <div className="mt-3 space-y-2.5">
              {EDGES.map(({ edge, letter, label }) => (
                <div key={edge} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                  <span className="text-sm">
                    <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded bg-surface-hover text-xs font-semibold text-ink-700">{letter}</span>
                    {label}
                  </span>
                  <SegmentedControl<number>
                    aria-label={`${label}: first number you can read`}
                    value={cut[edge]}
                    onChange={(n) => setCut((c) => ({ ...c, [edge]: n }))}
                    options={READINGS}
                  />
                </div>
              ))}
            </div>
          )}
        </li>
        <li>
          <p className="font-medium text-fg">3. Apply</p>
          <p className="mt-0.5 text-xs text-fg-muted" data-testid="calibration-result" aria-live="polite">
            {unchanged
              ? "No change needed — the print sits where it should."
              : `${describeShift(nextX - offsetXmm, nextY - offsetYmm)} Then print a test sticker to check.`}
          </p>
        </li>
      </ol>
    </Modal>
  );
}

/** "The print moves 2 mm left and 1 mm down." — the correction in words, never a signed number. */
export function describeShift(dx: number, dy: number): string {
  const parts: string[] = [];
  if (dx) parts.push(`${Math.abs(dx)} mm ${dx < 0 ? "left" : "right"}`);
  if (dy) parts.push(`${Math.abs(dy)} mm ${dy < 0 ? "up" : "down"}`);
  return parts.length ? `The print moves ${parts.join(" and ")}.` : "";
}
