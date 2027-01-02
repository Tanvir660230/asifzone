"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, Crosshair, Download, FileText, Printer, Ruler } from "lucide-react";
import type { Order, OrderPrintReadiness } from "@clothing-brand/shared";
import { READINESS_WORD } from "@/lib/print-readiness";
import { LABEL_TEMPLATES, getTemplate, type LabelTemplateId } from "@/lib/label-templates";
import type { CaptureProgress } from "@/lib/label-progress";
import { MAX_OFFSET_MM, PRINTER_DPIS, type PrinterDpi } from "@/lib/label-print-prefs";
import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import type { PackGroup } from "@/lib/packing-order";
import { Button } from "@/components/ui/button";
import { CalibrationSheet } from "@/components/admin/print/calibration-sheet";
import { UiText } from "@/components/ui/ui-text";

export interface PrintOptions {
  templateId: LabelTemplateId;
  orientation: "portrait" | "landscape";
  marginMm: number;
  copies: number;
  thermal: boolean;
  printerDpi: PrinterDpi;
  offsetXmm: number;
  offsetYmm: number;
  packingOrder: boolean;
  separators: boolean;
  selectedOrderIds: Set<string>;
}

/** How the layout engine fared on this batch (see gradeFit in lib/label-fit.ts). */
export interface FitReport {
  full: number;
  /** Fit by showing fewer item lines / dropping the QR or info table — everything the courier needs is still there. */
  shortened: Order[];
  /** Doesn't fit even at the smallest legible text — would print cut. */
  overflow: Order[];
}

export type CaptureState =
  | { phase: "idle" }
  | { phase: "capturing"; progress: CaptureProgress }
  | { phase: "ready" }
  | { phase: "error"; message: string };

interface PrintLabelOptionsProps {
  orders: Order[];
  options: PrintOptions;
  onOptionsChange: (patch: Partial<PrintOptions>) => void;
  /** The shop's own words for names and colours (Settings › Label names), when it has any: this print's choice. */
  words?: { title: string; on: boolean; onChange: (on: boolean) => void };
  onToggleOrder: (orderId: string) => void;
  onToggleAll: () => void;
  captureState: CaptureState;
  onPrintAllPages: () => void;
  onPrintCurrentPage: () => void;
  onDownload: () => void;
  onPrintTestPage: () => void;
  /** Prints the calibration sticker (lib/label-pdf.ts buildCalibrationPagePdf) with the current offset. */
  onPrintCalibration: () => void;
  fitReport: FitReport | null;
  /** Packing order, separators, one group alone and "not printed yet" (packing programme phase 2). */
  packing?: PackingControls;
}

export interface PackingControls {
  /** Every loaded order, grouped for packing. */
  groups: PackGroup[];
  /** Orders whose courier label was printed before. */
  printedIds: Set<string>;
  printedKnown: boolean;
  onSelectOnly: (orderIds: string[]) => void;
  /** Whether each order's pieces are on the shelf (absent while unknown) — a badge on the orders that aren't ready. */
  stock?: Record<string, OrderPrintReadiness>;
}

const A4_TEMPLATES = LABEL_TEMPLATES.filter((t) => t.kind === "a4");
const STICKER_TEMPLATES = LABEL_TEMPLATES.filter((t) => t.kind === "sticker");

export function PrintLabelOptions({
  orders,
  options,
  onOptionsChange,
  words,
  onToggleOrder,
  onToggleAll,
  captureState,
  onPrintAllPages,
  onPrintCurrentPage,
  onDownload,
  onPrintTestPage,
  onPrintCalibration,
  fitReport,
  packing,
}: PrintLabelOptionsProps) {
  const template = getTemplate(options.templateId);
  const allSelected = orders.length > 0 && options.selectedOrderIds.size === orders.length;
  const busy = captureState.phase === "capturing";
  const actionsDisabled = busy || options.selectedOrderIds.size === 0;

  return (
    <div className="flex flex-col gap-5">
      {words && (
        <div>
          <p id="label-words" className="mb-1 block text-xs font-medium text-ink-500"><UiText>Names on the label</UiText></p>
          <div role="radiogroup" aria-labelledby="label-words" className="grid grid-cols-2 gap-1 rounded-lg bg-surface-muted p-1" data-testid="label-words">
            {[
              { on: false, label: "Original" },
              { on: true, label: words.title },
            ].map((choice) => {
              const active = words.on === choice.on;
              return (
                <button
                  key={String(choice.on)}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={busy}
                  lang={choice.on ? "bn" : undefined}
                  onClick={() => words.onChange(choice.on)}
                  data-testid={choice.on ? "label-words-own" : "label-words-original"}
                  className={`min-h-9 rounded-md px-3 text-sm font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-60 ${active ? "bg-surface text-fg shadow-sm" : "text-fg-muted hover:text-fg"}`}
                >
                  {choice.label}
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-xs text-ink-500">
            {words.on ? "Product names and colours print in your own words." : "Product names print as they are in the shop."}{" "}
            <Link href="/admin/settings?pane=labels" className="underline underline-offset-2"><UiText>Edit the words</UiText></Link>
          </p>
        </div>
      )}
      <div>
        <label htmlFor="label-template" className="mb-1 block text-xs font-medium text-ink-500"><UiText>Label template</UiText></label>
        <Select
          id="label-template"
          value={options.templateId}
          onChange={(e) => onOptionsChange({ templateId: e.target.value as LabelTemplateId })}
        >
          <optgroup label="A4 paper">
            {A4_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Sticker label printers">
            {STICKER_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </optgroup>
        </Select>
      </div>

      {template.orientationSwappable && (
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500"><UiText>Orientation</UiText></label>
          <div className="flex gap-1.5">
            {(["portrait", "landscape"] as const).map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => onOptionsChange({ orientation: o })}
                className={`flex-1 rounded-lg border px-3 py-1.5 text-sm capitalize transition-colors ${
                  options.orientation === o
                    ? "border-brass-400 bg-brass-50 text-brass-700"
                    : "border-ink-200 text-ink-600 hover:bg-ink-50"
                }`}
              >
                {o}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-500"><UiText>Margin (mm)</UiText></label>
          <Input
            type="number"
            min={0}
            max={20}
            step={0.5}
            value={options.marginMm}
            onChange={(e) => onOptionsChange({ marginMm: Math.min(20, Math.max(0, Number(e.target.value) || 0)) })}
          />
        </div>
        <div>
          <label htmlFor="label-copies" className="mb-1 block text-xs font-medium text-ink-500"><UiText>Copies</UiText></label>
          <Input
            id="label-copies"
            type="number"
            min={1}
            max={20}
            value={options.copies}
            onChange={(e) => onOptionsChange({ copies: Math.min(20, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
          />
        </div>
      </div>

      {template.kind === "sticker" && <PrinterSettings options={options} onOptionsChange={onOptionsChange} onPrintTestPage={onPrintTestPage} onPrintCalibration={onPrintCalibration} />}

      {packing && <PackingSettings options={options} onOptionsChange={onOptionsChange} packing={packing} orderCount={orders.length} />}

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label className="text-xs font-medium text-ink-500"><UiText>Print selected orders</UiText></label>
          <button
            type="button"
            onClick={onToggleAll}
            className="text-xs font-medium text-brass-600 hover:underline"
          >
            <UiText>{allSelected ? "Deselect all" : "Select all"}</UiText>
          </button>
        </div>
        <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-ink-200 p-2">
          {orders.map((order) => (
            <label key={order.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-ink-50">
              <Checkbox checked={options.selectedOrderIds.has(order.id)} onChange={() => onToggleOrder(order.id)} />
              <span className="min-w-0 flex-1 truncate">{order.orderNumber}</span>
              {packing?.stock?.[order.id] && packing.stock[order.id]!.state !== "READY" && (
                <span className="shrink-0 rounded bg-warning-50 px-1.5 text-[11px] text-warning-fg">{READINESS_WORD[packing.stock[order.id]!.state]}</span>
              )}
              {packing?.printedIds.has(order.id) && <span className="shrink-0 rounded bg-ink-100 px-1.5 text-[11px] text-ink-500"><UiText>Printed</UiText></span>}
              <span className="shrink-0 text-xs text-ink-400">{order.customerName}</span>
            </label>
          ))}
        </div>
      </div>

      {busy && (
        <div>
          <div className="mb-1 flex items-center justify-between text-xs text-ink-500">
            <span>
              <UiText>Rendering labels… {captureState.progress.done}/{captureState.progress.total}</UiText>
            </span>
            <span>{Math.round((captureState.progress.done / Math.max(1, captureState.progress.total)) * 100)}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-ink-100">
            <div
              className="h-full rounded-full bg-brass-500 transition-[width]"
              style={{ width: `${(captureState.progress.done / Math.max(1, captureState.progress.total)) * 100}%` }}
            />
          </div>
          {captureState.progress.total > 100 && (
            <p className="mt-1 text-[11px] text-ink-400"><UiText>Large batch — this will take a bit.</UiText></p>
          )}
        </div>
      )}

      {captureState.phase === "error" && <p className="text-xs text-danger-600">{captureState.message}</p>}

      {captureState.phase === "ready" && fitReport && <FitSummary report={fitReport} />}

      <div className="flex flex-col gap-2 border-t border-ink-100 pt-4">
        <Button variant="brass" size="sm" disabled={actionsDisabled} onClick={onPrintAllPages}>
          <Printer size={14} /> Print all pages
        </Button>
        <Button variant="outline" size="sm" disabled={actionsDisabled} onClick={onPrintCurrentPage}>
          <FileText size={14} /> Print current page only
        </Button>
        <Button variant="outline" size="sm" disabled={actionsDisabled} onClick={onDownload}>
          <Download size={14} /> Download PDF
        </Button>
      </div>
    </div>
  );
}

/** Thermal mode, printer resolution, and the position nudge the test page measures. Sticker templates only — an A4
 * sheet goes through an ordinary printer that handles greys and has its own margins. */
function PrinterSettings({ options, onOptionsChange, onPrintTestPage, onPrintCalibration }: Pick<PrintLabelOptionsProps, "options" | "onOptionsChange" | "onPrintTestPage" | "onPrintCalibration">) {
  const [calibrating, setCalibrating] = useState(false);
  const clampOffset = (v: string) => Math.round(Math.min(MAX_OFFSET_MM, Math.max(-MAX_OFFSET_MM, Number(v) || 0)) * 2) / 2;
  return (
    <fieldset className="space-y-3 rounded-lg border border-ink-200 p-3">
      <legend className="px-1 text-xs font-medium text-ink-500"><UiText>Sticker printer</UiText></legend>
      <label className="flex items-start gap-2 text-sm text-ink-700">
        <Checkbox checked={options.thermal} onChange={(e) => onOptionsChange({ thermal: e.target.checked })} />
        <span>
          <UiText>Thermal printer</UiText>
          <span className="block text-xs text-ink-500"><UiText>Sharp black and white, no grey dots. Turn off for a colour or inkjet printer.</UiText></span>
        </span>
      </label>
      {options.thermal && (
        <div>
          <label htmlFor="printer-dpi" className="mb-1 block text-xs font-medium text-ink-500">
            <UiText>Printer resolution</UiText>
          </label>
          <Select id="printer-dpi" value={String(options.printerDpi)} onChange={(e) => onOptionsChange({ printerDpi: Number(e.target.value) as PrinterDpi })}>
            {PRINTER_DPIS.map((dpi) => (
              <option key={dpi} value={dpi}>
                <UiText>{dpi} dpi{dpi === 203 ? " (most printers)" : ""}</UiText>
              </option>
            ))}
          </Select>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="offset-x" className="mb-1 block text-xs font-medium text-ink-500">
            <UiText>Move right (mm)</UiText>
          </label>
          <Input id="offset-x" type="number" min={-MAX_OFFSET_MM} max={MAX_OFFSET_MM} step={0.5} value={options.offsetXmm} onChange={(e) => onOptionsChange({ offsetXmm: clampOffset(e.target.value) })} />
        </div>
        <div>
          <label htmlFor="offset-y" className="mb-1 block text-xs font-medium text-ink-500">
            <UiText>Move down (mm)</UiText>
          </label>
          <Input id="offset-y" type="number" min={-MAX_OFFSET_MM} max={MAX_OFFSET_MM} step={0.5} value={options.offsetYmm} onChange={(e) => onOptionsChange({ offsetYmm: clampOffset(e.target.value) })} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="sm" onClick={() => setCalibrating(true)} data-testid="calibrate-printer">
          <Crosshair size={14} /> Calibrate
        </Button>
        <Button variant="outline" size="sm" onClick={onPrintTestPage}>
          <Ruler size={14} /> Test sticker
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-ink-500">
        <UiText>All four edges of the test frame should print. If one side is missing, set the printer&apos;s paper size to this template&apos;s size;
        if the print is shifted, use Calibrate — it works out the move for you.</UiText>
      </p>
      <CalibrationSheet
        open={calibrating}
        onClose={() => setCalibrating(false)}
        offsetXmm={options.offsetXmm}
        offsetYmm={options.offsetYmm}
        onPrintCalibration={onPrintCalibration}
        onApply={(offset) => onOptionsChange(offset)}
      />
    </fieldset>
  );
}

function FitSummary({ report }: { report: FitReport }) {
  const total = report.full + report.shortened.length + report.overflow.length;
  return (
    <div className="space-y-2 rounded-lg border border-ink-200 p-3 text-xs" data-testid="label-fit-report">
      {report.overflow.length === 0 && report.shortened.length === 0 && (
        <p className="flex items-center gap-1.5 text-success-700">
          <CheckCircle2 size={14} /> <UiText>All {total} label{total === 1 ? "" : "s"} fit in full.</UiText>
        </p>
      )}
      {report.shortened.length > 0 && (
        <div>
          <p className="flex items-center gap-1.5 font-medium text-ink-700">
            <CheckCircle2 size={14} className="text-success-700" /> <UiText>{report.shortened.length} label{report.shortened.length === 1 ? "" : "s"} fit with a shorter item list</UiText>
          </p>
          <p className="mt-0.5 text-ink-500"><UiText>Name, phone, full address, COD and the courier note are all there. {orderList(report.shortened)}</UiText></p>
        </div>
      )}
      {report.overflow.length > 0 && (
        <div className="text-danger-600">
          <p className="flex items-center gap-1.5 font-medium">
            <AlertTriangle size={14} /> <UiText>{report.overflow.length} label{report.overflow.length === 1 ? "" : "s"} too long for this size</UiText>
          </p>
          <p className="mt-0.5"><UiText>{orderList(report.overflow)} — pick a bigger label size, or shorten the address on the order.</UiText></p>
        </div>
      )}
    </div>
  );
}

function orderList(orders: Order[]): string {
  const shown = orders.slice(0, 4).map((o) => o.orderNumber);
  return orders.length > 4 ? `${shown.join(", ")} +${orders.length - 4} more` : shown.join(", ");
}

/** Packing order, separators, and quick picks: one group, or only labels not printed yet. */
function PackingSettings({ options, onOptionsChange, packing, orderCount }: Pick<PrintLabelOptionsProps, "options" | "onOptionsChange"> & { packing: PackingControls; orderCount: number }) {
  const notPrinted = packing.groups.flatMap((g) => g.orderIds).filter((id) => !packing.printedIds.has(id));
  const selected = options.selectedOrderIds;
  const isOnly = (ids: string[]) => ids.length > 0 && ids.length === selected.size && ids.every((id) => selected.has(id));
  const chip = (active: boolean) =>
    `inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors ${
      active ? "border-brass-400 bg-brass-50 text-brass-700" : "border-ink-200 text-ink-600 hover:bg-ink-50"
    }`;
  return (
    <fieldset className="space-y-3 rounded-lg border border-ink-200 p-3" data-testid="packing-settings">
      <legend className="px-1 text-xs font-medium text-ink-500"><UiText>Packing</UiText></legend>
      <label className="flex items-start gap-2 text-sm text-ink-700">
        <Checkbox checked={options.packingOrder} onChange={(e) => onOptionsChange({ packingOrder: e.target.checked })} data-testid="packing-order" />
        <span>
          <UiText>Packing order</UiText>
          <span className="block text-xs text-ink-500"><UiText>Same product, colour and size together (M → L → XL); orders with mixed items last.</UiText></span>
        </span>
      </label>
      {options.packingOrder && (
        <label className="flex items-start gap-2 text-sm text-ink-700">
          <Checkbox checked={options.separators} onChange={(e) => onOptionsChange({ separators: e.target.checked })} data-testid="packing-separators" />
          <span>
            <UiText>Separator label before each group</UiText>
            <span className="block text-xs text-ink-500"><UiText>Says what the next labels are, e.g. &ldquo;Black · L — 5 orders&rdquo;.</UiText></span>
          </span>
        </label>
      )}
      <div>
        <p className="mb-1.5 text-xs font-medium text-ink-500"><UiText>Quick pick</UiText></p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick pick">
          <button type="button" className={chip(selected.size === orderCount)} onClick={() => packing.onSelectOnly(packing.groups.flatMap((g) => g.orderIds))}>
            <UiText>All {orderCount}</UiText>
          </button>
          {packing.printedKnown && notPrinted.length > 0 && notPrinted.length < orderCount && (
            <button type="button" className={chip(isOnly(notPrinted))} onClick={() => packing.onSelectOnly(notPrinted)} data-testid="pick-not-printed">
              <UiText>Not printed yet {notPrinted.length}</UiText>
            </button>
          )}
          {packing.groups.length > 1 &&
            packing.groups.map((g) => (
              <button key={g.key} type="button" className={chip(isOnly(g.orderIds))} onClick={() => packing.onSelectOnly(g.orderIds)} title={g.title}>
                <span className="max-w-[12rem] truncate"><UiText>{g.mixed ? "Mixed" : [g.color, g.size].filter(Boolean).join(" ") || g.title}</UiText></span>
                <span className="tabular-nums text-ink-400">{g.orderIds.length}</span>
              </button>
            ))}
        </div>
      </div>
    </fieldset>
  );
}
