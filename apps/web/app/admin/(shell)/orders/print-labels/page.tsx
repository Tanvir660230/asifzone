"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Info, Loader2, Printer } from "lucide-react";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import * as settingsApi from "@/lib/api/settings";
import { labelWordingTitle, readLabelWording } from "@clothing-brand/shared";
import * as warehouseApi from "@/lib/api/warehouse";
import { groupForPacking, isSeparatorId, packingSequence, separatorId } from "@/lib/packing-order";
import { renderSeparatorImage } from "@/lib/label-separator";
import { DEFAULT_TEMPLATE_ID, getTemplate, resolveGeometry } from "@/lib/label-templates";
import {
  buildPageLayout,
  buildTestPagePdf,
  buildCalibrationPagePdf,
  captureOrderImages,
  assemblePdf,
  assembleSinglePagePdf,
  pixelRatioFor,
  printPdf,
  downloadPdf,
  resolveLogoDataUrl,
  type PageLayout,
} from "@/lib/label-pdf";
import { LABEL_RENDER_SCALE, gradeFit, type FitResult } from "@/lib/label-fit";
import { LabelCaptureHost } from "@/components/orders/label-capture-host";
import { PrintLabelPreview } from "@/components/orders/print-label-preview";
import { PrintLabelOptions, type PrintOptions, type CaptureState, type FitReport } from "@/components/orders/print-label-options";
import {
  applyPrintPrefs,
  clearStoredPrintPrefs,
  describeShippingLabelPrefs,
  loadStoredPrintPrefs,
  toShippingLabelPrefs,
  validatePrintPrefs,
} from "@/lib/label-print-prefs";
import { usePrintPreferences } from "@/hooks/use-print-preferences";
import { PrintPrefsBar } from "@/components/admin/print/print-prefs-bar";
import { Button } from "@/components/ui/button";
import { countLabel } from "@/lib/format";
import { ordersListHref } from "@/lib/admin/orders-return";
import { useLabelPrintLog } from "@/components/orders/use-label-print-log";
import { PrintStockSplit } from "@/components/admin/print/print-stock-split";
import { firstSelection } from "@/lib/print-readiness";
import { UiText } from "@/components/ui/ui-text";

function buildFilename(orderCount: number): string {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 5).replace(":", "-");
  return `Shipping-Labels_${dateStr}_${timeStr}_${orderCount}orders.pdf`;
}

export default function PrintLabelsPage() {
  const [ids, setIds] = useState<string[] | null>(null);
  // Back to the Orders list as it was left (page, filters, sort), not page 1 of everything.
  const [backHref, setBackHref] = useState("/admin/orders");

  useEffect(() => {
    setBackHref(ordersListHref());
    const raw = sessionStorage.getItem(adminOrdersApi.PRINT_LABEL_ORDER_IDS_KEY);
    try {
      const parsed = raw ? JSON.parse(raw) : [];
      setIds(Array.isArray(parsed) ? parsed : []);
    } catch {
      setIds([]);
    }
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: ["admin-orders-bulk", ids],
    queryFn: () => adminOrdersApi.bulkGetOrders(ids!),
    enabled: Boolean(ids?.length),
  });
  const { data: settingsData } = useQuery({ queryKey: ["settings"], queryFn: settingsApi.getSettings });

  const orders = useMemo(() => data?.orders ?? [], [data]);

  const [options, setOptions] = useState<PrintOptions>(() => ({
    templateId: DEFAULT_TEMPLATE_ID,
    orientation: "portrait",
    marginMm: getTemplate(DEFAULT_TEMPLATE_ID).defaultMarginMm,
    copies: 1,
    thermal: true,
    printerDpi: 203,
    offsetXmm: 0,
    offsetYmm: 0,
    packingOrder: false,
    separators: true,
    selectedOrderIds: new Set<string>(),
  }));

  // The settings follow the person (docs/superpowers/plans/2026-12-11-print-settings-sync.md): this device's last,
  // else their last anywhere, else the shop default. They are applied once when known; after that every change the
  // admin makes is saved (a change, not the page merely opening — so opening on a phone never pins that phone to
  // another device's settings).
  const printPrefs = usePrintPreferences("shipping-labels", { legacy: loadStoredPrintPrefs, clearLegacy: clearStoredPrintPrefs });
  const prefsKey = JSON.stringify(toShippingLabelPrefs(options));
  const lastSavedKey = useRef<string | null>(null);
  const [openedWithKey, setOpenedWithKey] = useState<string | null>(null);
  useEffect(() => {
    if (!printPrefs.initial || lastSavedKey.current !== null) return;
    const next = applyPrintPrefs(options, validatePrintPrefs(printPrefs.initial.prefs));
    lastSavedKey.current = JSON.stringify(toShippingLabelPrefs(next));
    setOpenedWithKey(lastSavedKey.current);
    setOptions(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applied once, when the stored settings are known
  }, [printPrefs.initial]);
  useEffect(() => {
    if (lastSavedKey.current === null || lastSavedKey.current === prefsKey) return;
    lastSavedKey.current = prefsKey;
    printPrefs.save(JSON.parse(prefsKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save reacts to the settings only
  }, [prefsKey]);

  function applySetup(raw: unknown) {
    setOptions((prev) => applyPrintPrefs(prev, validatePrintPrefs(raw)));
  }
  const recentSetups = printPrefs.recent
    .filter((r) => JSON.stringify(toShippingLabelPrefs(applyPrintPrefs(options, validatePrintPrefs(r)))) !== prefsKey)
    .map((r) => ({ summary: describeShippingLabelPrefs(r), apply: () => applySetup(r) }));
  const shopDefault = printPrefs.storeDefault;
  const onShopDefault =
    shopDefault && JSON.stringify(toShippingLabelPrefs(applyPrintPrefs(options, validatePrintPrefs(shopDefault)))) !== prefsKey
      ? () => applySetup(shopDefault)
      : undefined;
  const shopDefaultKey = shopDefault ? JSON.stringify(toShippingLabelPrefs(applyPrintPrefs(options, validatePrintPrefs(shopDefault)))) : null;
  const onMakeShopDefault =
    printPrefs.canMakeShopDefault && shopDefaultKey !== prefsKey ? () => void printPrefs.makeShopDefault(toShippingLabelPrefs(options)) : undefined;

  // Print in-stock orders first (docs/WAREHOUSE_OPERATIONS.md §3.5): which orders have every piece on the shelf.
  const readinessQuery = useQuery({
    queryKey: ["warehouse-print-readiness", ids],
    queryFn: ({ signal }) => warehouseApi.getPrintReadiness(ids!.slice(0, 300), { signal }),
    enabled: Boolean(ids?.length),
    retry: 1,
  });

  // Open on the ready orders (every order if the check failed) exactly once — a ref guard (not a size===0 check) so
  // intentionally deselecting everything later doesn't get silently re-selected on the next render.
  const didInitSelection = useRef(false);
  useEffect(() => {
    if (orders.length === 0 || didInitSelection.current) return;
    const first = firstSelection(
      orders.map((o) => o.id),
      readinessQuery.isSuccess ? { status: "success", orders: readinessQuery.data.orders } : readinessQuery.isError ? { status: "error" } : { status: "pending" },
    );
    if (!first) return;
    didInitSelection.current = true;
    setOptions((prev) => ({ ...prev, selectedOrderIds: new Set(first) }));
  }, [orders, readinessQuery.isSuccess, readinessQuery.isError, readinessQuery.data]);

  const selectedOrders = useMemo(
    () => orders.filter((o) => options.selectedOrderIds.has(o.id)),
    [orders, options.selectedOrderIds],
  );

  // Packing order (docs/superpowers/plans/2026-12-11-print-packing-programme.md, phase 2): one-item orders grouped by
  // product → colour → size, mixed orders last; the chips pick one group of everything loaded.
  const allGroups = useMemo(() => groupForPacking(orders), [orders]);
  const packGroups = useMemo(() => (options.packingOrder ? groupForPacking(selectedOrders) : []), [options.packingOrder, selectedOrders]);
  const queryClient = useQueryClient();
  const printedQuery = useQuery({
    queryKey: ["warehouse-printed", ids],
    queryFn: ({ signal }) => warehouseApi.getPrinted(ids!.slice(0, 300), { signal }),
    enabled: Boolean(ids?.length),
  });
  const printedIds = useMemo(
    () => new Set(Object.entries(printedQuery.data?.printed ?? {}).filter(([, s]) => (s.counts.COURIER_LABEL ?? 0) > 0).map(([id]) => id)),
    [printedQuery.data],
  );
  function selectOnly(orderIds: string[]) {
    setOptions((prev) => ({ ...prev, selectedOrderIds: new Set(orderIds) }));
  }
  function leaveOut(orderIds: string[]) {
    setOptions((prev) => ({ ...prev, selectedOrderIds: new Set([...prev.selectedOrderIds].filter((id) => !orderIds.includes(id))) }));
  }

  const template = getTemplate(options.templateId);
  const geometry = useMemo(
    () => resolveGeometry(template, options.orientation, options.marginMm),
    [template, options.orientation, options.marginMm],
  );

  // Identifies a capture "generation" — LabelCaptureHost is mounted under this key (see its own doc
  // comment for why a key-based remount, not an internal reset effect, is what makes resets race-free).
  // The cell size is in it because every label lays itself out for its cell (margin and orientation
  // change the layout, not just the scale); thermal/dpi are in it because they change the image.
  // Offsets and copies are not: they only move or repeat finished images in the PDF.
  // The shop's own words for names and colours (Settings › Label names): offered here, used only when picked. Every
  // visit starts on the shop's names, so a label never prints reworded by accident. In the key: it changes the image.
  const wording = useMemo(() => readLabelWording(settingsData?.settings.labelWording), [settingsData]);
  const wordingOffered = wording.on && wording.rules.length > 0;
  const [ownWords, setOwnWords] = useState(false);
  const useOwnWords = wordingOffered && ownWords;
  const captureKey = useMemo(
    () =>
      `${template.id}:${geometry.cellWmm.toFixed(2)}x${geometry.cellHmm.toFixed(2)}:${options.thermal}:${options.printerDpi}:${useOwnWords}:${selectedOrders.map((o) => o.id).join(",")}`,
    [template.id, geometry.cellWmm, geometry.cellHmm, options.thermal, options.printerDpi, useOwnWords, selectedOrders],
  );
  // One "Printed …" time per batch, fixed for the generation so a recapture can't print two different times.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new time per capture generation, on purpose
  const printedAt = useMemo(() => new Date(), [captureKey]);
  const mono = template.kind === "sticker" && options.thermal;
  const offset = useMemo(
    () => (template.kind === "sticker" ? { xMm: options.offsetXmm, yMm: options.offsetYmm } : { xMm: 0, yMm: 0 }),
    [template.kind, options.offsetXmm, options.offsetYmm],
  );

  function handleOptionsChange(patch: Partial<PrintOptions>) {
    setOptions((prev) => {
      const next = { ...prev, ...patch };
      if (patch.templateId && patch.templateId !== prev.templateId) {
        const nextTemplate = getTemplate(patch.templateId);
        next.marginMm = nextTemplate.defaultMarginMm;
        if (!nextTemplate.orientationSwappable) next.orientation = "portrait";
      }
      return next;
    });
  }

  function handleToggleOrder(orderId: string) {
    setOptions((prev) => {
      const next = new Set(prev.selectedOrderIds);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return { ...prev, selectedOrderIds: next };
    });
  }

  function handleToggleAll() {
    setOptions((prev) => ({
      ...prev,
      selectedOrderIds: prev.selectedOrderIds.size === orders.length ? new Set() : new Set(orders.map((o) => o.id)),
    }));
  }

  // Logo pre-fetch — resolved once per settings load into a data URL so the off-screen capture never
  // touches a cross-origin <img> (see resolveLogoDataUrl's own doc comment). Falls back to null (text
  // wordmark) on any failure rather than blocking generation.
  const [logo, setLogo] = useState<{ resolved: boolean; dataUrl: string | null }>({ resolved: false, dataUrl: null });
  useEffect(() => {
    if (!settingsData) return;
    let cancelled = false;
    setLogo({ resolved: false, dataUrl: null });
    resolveLogoDataUrl(settingsData.settings.logoUrl ?? null).then((dataUrl) => {
      if (!cancelled) setLogo({ resolved: true, dataUrl });
    });
    return () => {
      cancelled = true;
    };
  }, [settingsData]);

  const storeForRender = useMemo(() => {
    if (!settingsData) return undefined;
    return { ...settingsData.settings, logoUrl: logo.dataUrl, labelWording: { ...wording, on: useOwnWords } };
  }, [settingsData, logo.dataUrl, wording, useOwnWords]);

  const readyToCapture = Boolean(settingsData) && logo.resolved && selectedOrders.length > 0;

  const [captureState, setCaptureState] = useState<CaptureState>({ phase: "idle" });
  const [imagesByOrderId, setImagesByOrderId] = useState<Map<string, string>>(new Map());
  const [pages, setPages] = useState<PageLayout[]>([]);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);

  // The true recapture triggers — anything that changes what the off-screen labels look like or how
  // big they render. Sets an optimistic "capturing" state immediately so the copies-only rebuild
  // effect below can't act on stale images while this is in flight. `copies` is deliberately absent:
  // it only affects how the *existing* captured images get laid out, not their content/size.
  useEffect(() => {
    if (selectedOrders.length === 0) {
      setCaptureState({ phase: "idle" });
      setPages([]);
      return;
    }
    setCaptureState({ phase: "capturing", progress: { done: 0, total: selectedOrders.length } });
    setFitReport(null);
  }, [captureKey, selectedOrders.length]);

  function buildLayoutFor(copies: number): PageLayout[] {
    const orderIdSequence = options.packingOrder
      ? packingSequence(packGroups, { copies, separators: options.separators })
      : selectedOrders.flatMap((o) => Array<string>(copies).fill(o.id));
    return buildPageLayout({ orderIds: orderIdSequence, template, orientation: options.orientation, marginMm: options.marginMm });
  }

  // A capture finishes later than the click that started it: lay it out with the options as they are now (copies,
  // packing order, separators), not as they were when the capture began.
  const latestLayout = useRef(() => buildLayoutFor(options.copies));
  latestLayout.current = () => buildLayoutFor(options.copies);

  const [fitReport, setFitReport] = useState<FitReport | null>(null);
  // The generation a capture belongs to — a capture that finishes after the options changed is dropped, not shown.
  const generation = useRef(captureKey);
  generation.current = captureKey;

  async function handleHostReady(nodes: Map<string, HTMLElement>, fits: Map<string, FitResult>) {
    if (nodes.size === 0) {
      setImagesByOrderId(new Map());
      setPages([]);
      setCaptureState({ phase: "idle" });
      return;
    }
    const startedFor = captureKey;
    try {
      const images = await captureOrderImages(nodes, {
        // The labels are laid out at LABEL_RENDER_SCALE× (see label-fit.ts) — divide it back out of the pixel ratio.
        pixelRatio: pixelRatioFor(template.kind, options.printerDpi) / LABEL_RENDER_SCALE,
        mono,
        onProgress: (progress) => generation.current === startedFor && setCaptureState({ phase: "capturing", progress }),
      });
      if (generation.current !== startedFor) return;
      const report: FitReport = { full: 0, shortened: [], overflow: [] };
      for (const order of selectedOrders) {
        const fit = fits.get(order.id);
        const grade = fit ? gradeFit(fit, order.items.length) : "overflow";
        if (grade === "full") report.full++;
        else report[grade].push(order);
      }
      setFitReport(report);
      setImagesByOrderId(images);
      setPages(latestLayout.current());
      setCurrentPageIndex(0);
      setCaptureState({ phase: "ready" });
    } catch (err) {
      if (generation.current !== startedFor) return;
      setCaptureState({ phase: "error", message: err instanceof Error ? err.message : "Failed to render labels" });
    }
  }

  function handlePrintTestPage() {
    printPdf(buildTestPagePdf(geometry.pageWmm, geometry.pageHmm, offset));
  }

  // Copies-only rebuild — reuses whatever's already captured; only proceeds once a real capture has
  // actually settled ("ready"), so a copies edit that lands mid-recapture doesn't lay out stale images.
  useEffect(() => {
    if (captureState.phase !== "ready") return;
    const layout = buildLayoutFor(options.copies);
    setPages(layout);
    setCurrentPageIndex((idx) => Math.min(idx, Math.max(0, layout.length - 1)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the layout options should trigger this rebuild
  }, [options.copies, options.packingOrder, options.separators]);

  // Separator labels are drawn, not captured: they need no recapture when switched on or off.
  const separatorImages = useMemo(() => {
    if (!options.packingOrder || !options.separators || typeof document === "undefined") return new Map<string, string>();
    const dpi = template.kind === "sticker" ? options.printerDpi : 200;
    return new Map(packGroups.map((g) => [separatorId(g.key), renderSeparatorImage(g, { wMm: geometry.cellWmm, hMm: geometry.cellHmm, dpi })]));
  }, [options.packingOrder, options.separators, options.printerDpi, template.kind, packGroups, geometry.cellWmm, geometry.cellHmm]);
  const labelImages = useMemo(
    () => (separatorImages.size ? new Map([...imagesByOrderId, ...separatorImages]) : imagesByOrderId),
    [imagesByOrderId, separatorImages],
  );

  // Every print (or saved PDF) of real labels goes in the print log — after the paper, never before it.
  const { logPrint, dialog: reprintDialog } = useLabelPrintLog();
  // The print log is written in the background; read the marks again once it has had time to land.
  function refreshPrinted() {
    // A printed label keeps its piece on the shelf ahead of older orders, so the stock check is read again too.
    window.setTimeout(() => {
      void queryClient.invalidateQueries({ queryKey: ["warehouse-printed"] });
      void queryClient.invalidateQueries({ queryKey: ["warehouse-print-readiness"] });
    }, 1500);
  }

  function handlePrintAllPages() {
    if (pages.length === 0) return;
    printPdf(assemblePdf(pages, labelImages, offset));
    logPrint(selectedOrders.map((o) => o.id), options.copies);
    printPrefs.markUsed(toShippingLabelPrefs(options));
    refreshPrinted();
  }

  function handlePrintCurrentPage() {
    const page = pages[currentPageIndex];
    if (!page) return;
    printPdf(assembleSinglePagePdf(page, labelImages, offset));
    logPrint([...new Set(page.slots.map((s) => s.orderId).filter((id) => !isSeparatorId(id)))], 1);
    printPrefs.markUsed(toShippingLabelPrefs(options));
    refreshPrinted();
  }

  function handleDownload() {
    if (pages.length === 0) return;
    downloadPdf(assemblePdf(pages, labelImages, offset), buildFilename(selectedOrders.length));
    logPrint(selectedOrders.map((o) => o.id), options.copies);
    printPrefs.markUsed(toShippingLabelPrefs(options));
    refreshPrinted();
  }

  if (ids === null || (ids.length > 0 && isLoading)) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-fg-subtle">
        <Loader2 size={28} className="animate-spin" />
        <p className="text-sm"><UiText>Loading labels…</UiText></p>
      </div>
    );
  }

  if (ids.length === 0 || !data?.orders.length) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-8 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-hover text-fg-subtle">
          <Printer size={22} />
        </div>
        <h1 className="text-lg font-semibold text-fg"><UiText>No orders selected for printing</UiText></h1>
        <Link
          href={backHref}
          className="inline-flex items-center gap-1 text-sm font-medium text-fg-muted hover:underline"
        >
          <ArrowLeft size={14} /> <UiText>Back to Orders</UiText>
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface-muted/60">
      {reprintDialog}
      {/* Fully opaque, not `.glass` — same reasoning as notification-bell.tsx: this floats over the
          scrolling label list, and translucency there let row text visibly bleed/cut through the
          bar's bottom edge as it scrolled underneath. */}
      <div className="sticky top-14 z-10 border-b border-line bg-white">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-6 py-4 sm:px-10 max-sm:px-4">
          <Link
            href={backHref}
            aria-label="Back to Orders"
            data-testid="print-labels-back"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-fg-muted transition hover:bg-surface-hover hover:text-fg"
          >
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-fg"><UiText>Print shipping labels</UiText></h1>
            <p className="text-xs text-fg-muted">
              <UiText>{orders.length} order{orders.length === 1 ? "" : "s"} loaded</UiText>
            </p>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl p-6 sm:p-10 max-sm:px-4 max-sm:pb-28 max-sm:pt-5">
        <PrintStockSplit
          orders={orders}
          check={{
            status: readinessQuery.isSuccess ? "success" : readinessQuery.isError ? "error" : "pending",
            data: readinessQuery.data,
            retry: () => void readinessQuery.refetch(),
          }}
          selected={options.selectedOrderIds}
          onSelectOnly={selectOnly}
          onLeaveOut={leaveOut}
        />

        {/* Read once, then out of the way: on a phone the tips used to push the order list a screen down. */}
        <details className="ui-card group my-6 text-xs text-fg-muted">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 px-4 text-sm text-fg [&::-webkit-details-marker]:hidden">
            <Info size={15} className="shrink-0 text-fg-subtle" />
            <span className="flex-1"><UiText>Printing tips — print at actual size{template.kind === "sticker" ? `, paper ${geometry.pageWmm} × ${geometry.pageHmm} mm` : ""}</UiText></span>
          </summary>
          <div className="border-t border-line-subtle px-4 py-3">
            <p>
              <UiText>This generates a real, exact-size PDF — in the print dialog it opens, confirm{" "}
              <strong className="text-fg"><UiText>Actual size / 100%</UiText></strong> is selected (not &ldquo;Fit to page&rdquo;), so every
              label prints at its true physical dimensions.</UiText>
            </p>
            {template.kind === "sticker" && (
              <p className="mt-1.5">
                <UiText>Printing on a thermal sticker printer: set the printer&apos;s own paper size to{" "}
                <strong className="text-fg">
                  <UiText>{geometry.pageWmm} × {geometry.pageHmm} mm</UiText>
                </strong>{" "}
                in Windows (Printer Properties → Advanced → Paper Size) to match this template — a
                mismatch here is the usual cause of a cropped or cut-off side. If a side is still
                cut after that, recalibrate the printer&apos;s gap sensor for the current roll
                (hold the Feed button while powering the printer on).</UiText>
              </p>
            )}
          </div>
        </details>

        <PrintPrefsBar
          className="mb-6"
          source={!printPrefs.initial ? null : openedWithKey === prefsKey ? printPrefs.initial.source : "device"}
          summary={describeShippingLabelPrefs(JSON.parse(prefsKey))}
          recent={recentSetups}
          onUseShopDefault={onShopDefault}
          onMakeShopDefault={onMakeShopDefault}
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_1fr] max-sm:gap-4">
          <div className="ui-card p-4 lg:sticky lg:top-32 lg:self-start">
            <PrintLabelOptions
              orders={orders}
              options={options}
              onOptionsChange={handleOptionsChange}
              words={wordingOffered ? { title: labelWordingTitle(wording), on: ownWords, onChange: setOwnWords } : undefined}
              onToggleOrder={handleToggleOrder}
              onToggleAll={handleToggleAll}
              captureState={captureState}
              onPrintAllPages={handlePrintAllPages}
              onPrintCurrentPage={handlePrintCurrentPage}
              onDownload={handleDownload}
              onPrintTestPage={handlePrintTestPage}
              onPrintCalibration={() => printPdf(buildCalibrationPagePdf(geometry.pageWmm, geometry.pageHmm, offset))}
              fitReport={fitReport}
              packing={{
                groups: allGroups,
                printedIds,
                printedKnown: printedQuery.isSuccess,
                onSelectOnly: selectOnly,
                stock: readinessQuery.data?.orders,
              }}
            />
          </div>

          <div className="ui-card p-4">
            {pages.length > 0 ? (
              <PrintLabelPreview
                pages={pages}
                imagesByOrderId={labelImages}
                currentPageIndex={currentPageIndex}
                onPageChange={setCurrentPageIndex}
              />
            ) : (
              <div className="flex min-h-[40vh] flex-col items-center justify-center gap-2 text-sm text-fg-subtle">
                <Loader2 size={22} className={captureState.phase === "capturing" ? "animate-spin" : "opacity-0"} />
                <p><UiText>{captureState.phase === "capturing" ? "Rendering preview…" : "Select at least one order to preview."}</UiText></p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Phones: the Print button lived under every setting, a long scroll away (audit 2026-12-24). Kept here, above the tab
          bar, so printing is one tap; the full set (current page, PDF) stays in the options card. */}
      <div className="fixed inset-x-0 bottom-[calc(var(--admin-tab-bar-h,0px)+var(--call-lift,0px))] z-dock flex items-center gap-3 border-t border-line bg-white px-4 py-3 sm:hidden" data-hide-on-keyboard="">
        <p className="min-w-0 flex-1 truncate text-sm text-fg-muted" aria-live="polite">
          <UiText>{captureState.phase === "capturing" ? "Getting labels ready…" : options.selectedOrderIds.size ? countLabel(options.selectedOrderIds.size, "order") + " selected" : "Select orders to print"}</UiText>
        </p>
        <Button variant="brass" size="sm" disabled={captureState.phase === "capturing" || options.selectedOrderIds.size === 0} onClick={handlePrintAllPages} data-testid="print-labels-phone-print">
          <Printer size={14} aria-hidden="true" /> Print
        </Button>
      </div>

      {readyToCapture && (
        <LabelCaptureHost
          key={captureKey}
          orders={selectedOrders}
          store={storeForRender}
          geometry={geometry}
          printedAt={printedAt}
          onReady={handleHostReady}
        />
      )}
    </div>
  );
}
