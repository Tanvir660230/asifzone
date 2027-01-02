"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Check, CheckCircle2, ChevronDown, CloudOff, Flashlight, FlashlightOff, Keyboard, Loader2, X, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LENS_HINTS, LENS_NAMES, chooseLens, lensKind, readScannerPrefs, rearLenses, startZoom, writeScannerPrefs, zoomSteps, type Lens } from "@/lib/scanner/lenses";
import { NO_CHECKSUM_FORMATS, loadDetector, type CodeDetector } from "@/lib/scanner/detector";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

/** Track capabilities iOS Safari / Android Chrome have that TypeScript's DOM types don't list. */
interface ExtendedCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  zoom?: { min: number; max: number; step?: number };
  focusMode?: string[];
}

export interface CameraFeedback {
  tone: "ok" | "warn" | "error" | "waiting" | "busy";
  text: string;
  /** A parcel that must not go on: the answer covers the whole viewfinder for a moment, so it can't be missed. */
  stop?: boolean;
}

export interface CameraScannerProps {
  onCode: (code: string) => void;
  onClose: () => void;
  /** Title shown in the top bar of the viewfinder (e.g. "Dispatch scanner", "Returns in"). */
  title?: string;
  /** Live count of accepted parcels in this session/batch, shown as a pill inside the viewfinder. */
  scannedCount?: number;
  /** Optional live progress label (e.g. "22 / 25 · 3 left") shown in the top bar instead of a plain scanned count. */
  progressLabel?: string;
  /** Highlights the progress pill green when all expected parcels are accounted for. */
  progressComplete?: boolean;
  /** Live feedback from the parent station so operators see Added / Duplicate / Error without closing the camera. */
  feedback?: CameraFeedback | null;
}

type Phase = "starting" | "scanning" | "denied" | "unsupported" | "insecure" | "no-reader" | "stopped";

const SAME_CODE_MS = 1800;
const CONFIRM_MS = 800;
const TIP_AFTER_MS = 7000;

const isIOS = () => typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
const errName = (e: unknown) => (e as { name?: string } | null)?.name ?? "";
const isDenied = (e: unknown) => errName(e) === "NotAllowedError" || errName(e) === "SecurityError";

/**
 * The one camera scanner every scan screen uses (Dispatch scan, Returns in, Pack scan, Stock count, Orders search).
 *
 * Made for iPhone first (owner 2026-12-02):
 * - **Lens.** A Pro iPhone's main lens can't focus closer than ~15 cm, so close codes were a blur. The scanner opens
 *   iOS's lens-switching virtual camera ("Auto", like the Camera app — it drops to macro by itself) at 2×, and lists the
 *   other lenses by plain name (Main, Close-up, Far). The choice and zoom are remembered on the phone (lib/scanner/lenses).
 * - **Reader.** Android's built-in detector, or ZXing-C++ in WebAssembly on iPhone (lib/scanner/detector). It reads the
 *   middle of the frame (the box) at full sharpness, and the whole frame every few tries.
 * - **Safety.** A code type without a check digit must read the same twice before it counts; a code held still counts once.
 * - **Real life.** Light, zoom presets, a keyboard for a code that won't read, the screen kept awake, the camera opened
 *   again when the phone comes back from another app, and after a few seconds with nothing read, a tip.
 */
export function CameraScanner({ onCode, onClose, title = "Scan parcel", scannedCount, progressLabel, progressComplete, feedback }: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const [phase, setPhase] = useState<Phase>("starting");
  const [lenses, setLenses] = useState<Lens[]>([]);
  const [lens, setLens] = useState<Lens | null>(null);
  /** A lens the operator picked; changing it opens the camera again. */
  const [picked, setPicked] = useState<Lens | null>(null);
  const [restart, setRestart] = useState(0);
  /** The page is in the background (another app, the lock screen): the camera is let go until it comes back. */
  const [paused, setPaused] = useState(false);
  /** When the camera stopped by itself, recently — three in a short while means something else holds it. */
  const endedAt = useRef<number[]>([]);
  const [lensMenu, setLensMenu] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zooms, setZooms] = useState<number[]>([]);
  const [zoom, setZoom] = useState(1);
  const [flashTone, setFlashTone] = useState<"ok" | "warn" | "error" | null>(null);
  // A parcel that must not go on (cancelled, not confirmed, unknown): held over the whole viewfinder until it is read.
  const [stopMessage, setStopMessage] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [tip, setTip] = useState(false);
  const lastRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const pendingRef = useRef<{ code: string; at: number } | null>(null);
  const lastReadAt = useRef(0);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  // Reticle flash on each answer, so the operator sees it in peripheral vision.
  useEffect(() => {
    if (!feedback || feedback.tone === "busy" || feedback.tone === "waiting") return;
    setFlashTone(feedback.tone);
    if (feedback.stop) setStopMessage(feedback.text);
    const t = window.setTimeout(() => setFlashTone(null), 550);
    const s = feedback.stop ? window.setTimeout(() => setStopMessage(null), 2200) : undefined;
    return () => {
      window.clearTimeout(t);
      if (s) window.clearTimeout(s);
    };
  }, [feedback]);

  // Lock page scroll; Escape closes.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // Keep the screen on while scanning (iOS 16.4+, Android). Coming back from another app, iOS has stopped the camera:
  // open it again, and take the wake lock again.
  useEffect(() => {
    type WakeLock = { release: () => Promise<void> };
    let lock: WakeLock | null = null;
    const take = async () => {
      try {
        lock = (await (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<WakeLock> } }).wakeLock?.request("screen")) ?? null;
      } catch {
        lock = null;
      }
    };
    void take();
    const onVisible = () => {
      const hidden = document.visibilityState !== "visible";
      setPaused(hidden);
      if (!hidden) void take();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => {});
    };
  }, []);

  const emit = useCallback((raw: string, format: string | null) => {
    const code = raw.trim();
    if (!code) return;
    const now = Date.now();
    lastReadAt.current = now;
    setTip(false);
    // No check digit: wait for a second, equal read before trusting it.
    if (format && NO_CHECKSUM_FORMATS.has(format)) {
      const p = pendingRef.current;
      if (!p || p.code !== code || now - p.at > CONFIRM_MS) {
        pendingRef.current = { code, at: now };
        return;
      }
    }
    pendingRef.current = null;
    // The same code held still counts once; a different one reads at once.
    if (code === lastRef.current.code && now - lastRef.current.at < SAME_CODE_MS) {
      lastRef.current.at = now;
      return;
    }
    lastRef.current = { code, at: now };
    onCodeRef.current(code);
  }, []);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    setPhase("starting");
    setTorchOn(false);
    setTorchSupported(false);
    setZooms([]);
    setTip(false);

    const stop = () => {
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };
    const open = (l: Lens | null) =>
      navigator.mediaDevices.getUserMedia({
        audio: false,
        // No minimum size: a lens that can't do 1080p would refuse outright (OverconstrainedError).
        video: l
          ? { deviceId: { exact: l.deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
    const listLenses = async () => {
      try {
        return rearLenses(await navigator.mediaDevices.enumerateDevices());
      } catch {
        return [];
      }
    };
    const fail = (p: Phase) => {
      stop();
      if (!stopped) setPhase(p);
    };

    (async () => {
      if (paused) return; // let the camera go while the page is hidden; it opens again when shown
      if (!window.isSecureContext) return fail("insecure");
      if (!navigator.mediaDevices?.getUserMedia) return fail("unsupported");
      const detectorP = loadDetector();
      detectorP.catch(() => {}); // handled where it's awaited
      const prefs = readScannerPrefs();

      // Lens names are known before asking only if camera access was given already.
      let known = await listLenses();
      let want = picked ?? chooseLens(known, prefs);
      try {
        stream = await open(want);
      } catch (err) {
        if (isDenied(err)) return fail("denied");
        want = null;
        try {
          stream = await open(null);
        } catch (err2) {
          return fail(isDenied(err2) ? "denied" : "unsupported");
        }
      }
      if (stopped) return stop();

      // First time on this phone: now the lenses have names. If a better one exists (an iPhone's Auto), switch once.
      if (!known.length) known = await listLenses();
      if (!picked && !want) {
        const better = chooseLens(known, prefs);
        if (better && better.label !== (stream.getVideoTracks()[0]?.label ?? "")) {
          stream.getTracks().forEach((t) => t.stop());
          stream = await open(better).catch(() => open(null)).catch(() => null);
          if (!stream) return fail("unsupported");
          if (stopped) return stop();
        }
      }
      setLenses(known);

      const track = stream.getVideoTracks()[0] ?? null;
      trackRef.current = track;
      const label = track?.label ?? "";
      const current = known.find((l) => l.label === label) ?? (label ? { deviceId: track?.getSettings?.().deviceId ?? "", label, kind: lensKind(label) } : null);
      setLens(current);
      // The camera stopped by itself (a call, another app took it): open it again — unless that keeps happening.
      track?.addEventListener("ended", () => {
        if (stopped || document.visibilityState !== "visible") return;
        const now = Date.now();
        endedAt.current = [...endedAt.current.filter((t) => now - t < 20_000), now];
        if (endedAt.current.length >= 3) return fail("stopped");
        setRestart((n) => n + 1);
      });

      // Focus, light, zoom.
      if (track && typeof track.getCapabilities === "function") {
        try {
          const caps = track.getCapabilities() as ExtendedCapabilities;
          if (caps.torch) setTorchSupported(true);
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) {
            await track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
          }
          const range = caps.zoom && caps.zoom.max > caps.zoom.min ? { min: caps.zoom.min, max: caps.zoom.max } : null;
          const steps = zoomSteps(range);
          setZooms(steps);
          const z = current ? startZoom(current.kind, range, prefs.zoom?.[current.label]) : null;
          if (z !== null) {
            await track.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] }).catch(() => {});
            setZoom(z);
          } else {
            setZoom((track.getSettings() as MediaTrackSettings & { zoom?: number }).zoom ?? steps[0] ?? 1);
          }
        } catch {
          // no capabilities here — scanning still works
        }
      }

      const video = videoRef.current;
      if (!video) return stop();
      video.srcObject = stream;
      await video.play().catch(() => {});

      let detector: CodeDetector;
      try {
        detector = await detectorP;
      } catch {
        return fail("no-reader");
      }
      if (stopped) return stop();
      setPhase("scanning");
      lastReadAt.current = Date.now();

      // Read the box (sharp and small, so quick); every 4th try the whole frame, for a code held outside the box.
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      let n = 0;
      const region = () => {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const box = boxRef.current?.getBoundingClientRect();
        const view = video.getBoundingClientRect();
        if (!box || !view.width || ++n % 4 === 0) return { sx: 0, sy: 0, sw: vw, sh: vh };
        // object-cover: the frame is scaled to cover the view, centred.
        const scale = Math.max(view.width / vw, view.height / vh);
        const ox = (view.width - vw * scale) / 2;
        const oy = (view.height - vh * scale) / 2;
        const w = box.width / scale;
        const h = box.height / scale;
        const sx = Math.max(0, (box.left - view.left - ox) / scale - w * 0.2);
        const sy = Math.max(0, (box.top - view.top - oy) / scale - h * 0.2);
        return { sx, sy, sw: Math.min(vw - sx, w * 1.4), sh: Math.min(vh - sy, h * 1.4) };
      };
      const read = async () => {
        if (video.readyState < 2 || !ctx || !video.videoWidth) return;
        const { sx, sy, sw, sh } = region();
        // At most 1280 px on the long side: enough for thin bars, quick for the reader.
        const k = Math.min(1, 1280 / Math.max(sw, sh));
        canvas.width = Math.max(1, Math.round(sw * k));
        canvas.height = Math.max(1, Math.round(sh * k));
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        const hit = (await detector.detect(canvas)).find((f) => f.rawValue?.trim());
        if (hit) emit(hit.rawValue, hit.format);
        else if (Date.now() - lastReadAt.current > TIP_AFTER_MS) setTip(true);
      };
      const loop = () => {
        if (stopped) return;
        read()
          .catch(() => {}) // an unreadable frame — try the next
          .finally(() => {
            if (!stopped) timer = window.setTimeout(loop, 70); // ~10 reads a second at most
          });
      };
      loop();
    })();

    return () => {
      stopped = true;
      trackRef.current = null;
      stop();
    };
  }, [picked, restart, paused, emit]);

  const toggleTorch = useCallback(async () => {
    const track = trackRef.current;
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }, [torchOn, torchSupported]);

  const zoomTo = useCallback(
    async (z: number) => {
      const track = trackRef.current;
      if (!track) return;
      try {
        await track.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] });
        setZoom(z);
        if (lens) writeScannerPrefs({ zoom: { [lens.label]: z } });
      } catch {
        setZooms([]);
      }
    },
    [lens],
  );

  const pickLens = (l: Lens) => {
    setLensMenu(false);
    writeScannerPrefs({ label: l.label });
    setPicked(l);
  };
  const macro = lenses.find((l) => l.kind === "macro");
  const cornerColor = flashTone === "ok" ? "border-success-500" : flashTone === "warn" ? "border-warning-500" : flashTone === "error" ? "border-danger-400" : "border-white";
  const blocked = phase === "denied" || phase === "unsupported" || phase === "insecure" || phase === "no-reader" || phase === "stopped";
  const round = "flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-md transition-colors active:scale-95";

  // Portalled to <body>: a transformed page wrapper would otherwise pin this "fixed" layer inside the page, under the toolbar.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-overlay flex flex-col bg-black text-white sm:items-center sm:justify-center sm:bg-black/80 sm:p-6 sm:backdrop-blur-md">
      <div className="relative flex h-full w-full flex-col overflow-hidden bg-black sm:h-[min(86vh,720px)] sm:max-w-lg sm:rounded-3xl sm:border sm:border-white/15 sm:shadow-2xl">
        {/* Top bar (safe-area aware for the notch / Dynamic Island) */}
        <div className="relative z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 via-black/45 to-transparent px-4 pb-4 pt-[max(0.85rem,env(safe-area-inset-top))]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-base font-semibold tracking-tight">{title}</span>
            {!progressLabel && typeof scannedCount === "number" && (
              <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold tabular-nums backdrop-blur-md">{scannedCount} scanned</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {torchSupported && (
              <button
                type="button"
                onClick={() => void toggleTorch()}
                aria-label={torchOn ? "Turn the light off" : "Turn the light on"}
                aria-pressed={torchOn}
                className={cn(round, torchOn ? "bg-warning-solid text-fg" : "bg-white/15 text-white hover:bg-white/25")}
              >
                {torchOn ? <Flashlight size={19} /> : <FlashlightOff size={19} />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setTyping((v) => !v)}
              aria-label="Type the code"
              aria-pressed={typing}
              className={cn(round, typing ? "bg-white text-fg" : "bg-white/15 text-white hover:bg-white/25")}
            >
              <Keyboard size={19} />
            </button>
            <button type="button" onClick={onClose} aria-label="Close scanner" className={cn(round, "bg-white/15 text-white hover:bg-white/25")}>
              <X size={20} />
            </button>
          </div>
        </div>

        {progressLabel && (
          <div className="pointer-events-none relative z-20 -mt-1 flex justify-center px-4 pb-2">
            <span className={cn("rounded-full px-3 py-1 text-xs font-semibold tabular-nums shadow-sm backdrop-blur-md", progressComplete ? "bg-success-600/90 text-white" : "bg-black/65 text-white ring-1 ring-white/20")} data-testid="camera-progress">
              {progressLabel}
            </span>
          </div>
        )}

        {/* Camera */}
        <div className="relative flex-1 overflow-hidden">
          {blocked ? (
            <BlockedHelp
              phase={phase}
              onClose={onClose}
              onRetry={() => {
                endedAt.current = [];
                setRestart((n) => n + 1);
              }}
              onType={() => setTyping(true)}
            />
          ) : (
            <>
              {/* muted + playsInline: required on iPhone so the video plays here, never in the full-screen player. */}
              <video ref={videoRef} className="absolute inset-0 h-full w-full object-cover" muted playsInline autoPlay aria-label="Camera preview" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 max-sm:px-4">
                <div
                  ref={boxRef}
                  className={cn(
                    "relative aspect-[16/10] w-full max-w-[340px] rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.48)] transition-colors duration-150",
                    flashTone === "ok" && "bg-success-solid/15",
                    flashTone === "warn" && "bg-warning-solid/15",
                    flashTone === "error" && "bg-danger-solid/15",
                  )}
                >
                  <span className={cn("absolute -left-0.5 -top-0.5 h-7 w-7 rounded-tl-2xl border-l-[3.5px] border-t-[3.5px] transition-colors", cornerColor)} />
                  <span className={cn("absolute -right-0.5 -top-0.5 h-7 w-7 rounded-tr-2xl border-r-[3.5px] border-t-[3.5px] transition-colors", cornerColor)} />
                  <span className={cn("absolute -bottom-0.5 -left-0.5 h-7 w-7 rounded-bl-2xl border-b-[3.5px] border-l-[3.5px] transition-colors", cornerColor)} />
                  <span className={cn("absolute -bottom-0.5 -right-0.5 h-7 w-7 rounded-br-2xl border-b-[3.5px] border-r-[3.5px] transition-colors", cornerColor)} />
                  <div className="absolute inset-x-4 top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-danger-solid shadow-[0_0_12px_rgb(var(--color-danger-500)/0.85)]" />
                </div>
              </div>

              {stopMessage && (
                <button
                  type="button"
                  onClick={() => setStopMessage(null)}
                  className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-danger-700/85 px-8 text-center text-white backdrop-blur-sm"
                  data-testid="camera-stop"
                >
                  <XCircle size={56} strokeWidth={1.75} aria-hidden="true" />
                  <span className="text-xl font-semibold leading-snug">{stopMessage}</span>
                  <span className="text-sm text-white/80"><UiText>Tap to keep scanning</UiText></span>
                </button>
              )}

              {/* Lens and zoom, where the Camera app keeps them: just above the bottom controls. */}
              {phase === "scanning" && (lenses.length > 1 || zooms.length > 1) && (
                <div className="absolute inset-x-0 bottom-3 z-10 flex items-center justify-center gap-2 px-4" data-testid="camera-lens-zoom">
                  {lenses.length > 1 && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setLensMenu((v) => !v)}
                        aria-haspopup="menu"
                        aria-expanded={lensMenu}
                        aria-label={`Lens: ${lens ? LENS_NAMES[lens.kind] : "choose"}`}
                        className="flex h-9 items-center gap-1 rounded-full bg-black/55 px-3 text-xs font-semibold ring-1 ring-white/20 backdrop-blur-md active:scale-95"
                      >
                        {lens ? LENS_NAMES[lens.kind] : "Lens"} <ChevronDown size={13} aria-hidden="true" />
                      </button>
                      {lensMenu && (
                        <div role="menu" aria-label="Camera lens" className="absolute bottom-11 left-0 w-64 overflow-hidden rounded-2xl bg-accent/95 p-1 shadow-2xl ring-1 ring-white/15 backdrop-blur-xl">
                          {lenses.map((l) => {
                            const on = l.label === lens?.label;
                            return (
                              <button key={l.deviceId} type="button" role="menuitemradio" aria-checked={on} onClick={() => pickLens(l)} className="flex w-full items-start gap-2 rounded-xl px-3 py-2.5 text-left hover:bg-white/10">
                                <Check size={15} className={cn("mt-0.5 shrink-0", !on && "opacity-0")} aria-hidden="true" />
                                <span className="min-w-0">
                                  <span className="block text-sm font-semibold">{LENS_NAMES[l.kind]}</span>
                                  <span className="block text-xs text-white/65">{LENS_HINTS[l.kind] || l.label}</span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                  {zooms.length > 1 && (
                    <div role="group" aria-label="Zoom" className="flex items-center gap-1 rounded-full bg-black/55 p-1 ring-1 ring-white/20 backdrop-blur-md">
                      {zooms.map((z) => {
                        const on = Math.abs(z - zoom) < 0.05;
                        return (
                          <button
                            key={z}
                            type="button"
                            aria-pressed={on}
                            aria-label={`Zoom ${z}×`}
                            onClick={() => void zoomTo(z)}
                            className={cn("flex h-8 min-w-8 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums transition-colors", on ? "bg-white text-fg" : "text-white")}
                          >
                            {on ? `${z}×` : z}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {phase === "starting" && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-sm">
                  <div className="flex items-center gap-2.5 rounded-full bg-black/75 px-4 py-2 text-sm font-medium">
                    <Loader2 size={16} className="animate-spin" /> <UiText>Starting camera…</UiText>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom: typing a code, the answer, Done */}
        <div className="relative z-20 space-y-3 bg-gradient-to-t from-black/90 via-black/70 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
          {typing && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const code = typed.trim();
                if (!code) return;
                lastRef.current = { code: "", at: 0 }; // a typed code always counts
                onCodeRef.current(code);
                setTyped("");
              }}
            >
              <input
                autoFocus
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="Type the code under the bars"
                aria-label="Code"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                className="h-12 min-w-0 flex-1 rounded-2xl bg-white/15 px-4 text-base text-white placeholder:text-white/55 focus:bg-white/20 focus:outline-none"
              />
              <button type="submit" disabled={!typed.trim()} className="h-12 shrink-0 rounded-2xl bg-white px-4 text-sm font-semibold text-fg disabled:opacity-50">
                <UiText>Add</UiText>
              </button>
            </form>
          )}
          {feedback ? (
            <div
              role="status"
              aria-live="assertive"
              className={cn(
                "flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-sm font-medium backdrop-blur-md",
                feedback.tone === "ok" && "bg-success-600/90 text-white",
                feedback.tone === "warn" && "bg-warning-solid/95 text-fg",
                feedback.tone === "error" && "bg-danger-600/90 text-white",
                (feedback.tone === "waiting" || feedback.tone === "busy") && "bg-white/15 text-white",
              )}
            >
              {feedback.tone === "ok" && <CheckCircle2 size={17} className="shrink-0" aria-hidden="true" />}
              {feedback.tone === "warn" && <AlertTriangle size={17} className="shrink-0" aria-hidden="true" />}
              {feedback.tone === "error" && <XCircle size={17} className="shrink-0" aria-hidden="true" />}
              {feedback.tone === "waiting" && <CloudOff size={17} className="shrink-0" aria-hidden="true" />}
              {feedback.tone === "busy" && <Loader2 size={17} className="shrink-0 animate-spin" aria-hidden="true" />}
              <span className="min-w-0 flex-1 truncate">{feedback.text}</span>
            </div>
          ) : tip && phase === "scanning" ? (
            <div className="flex items-center gap-2 rounded-2xl bg-white/15 px-3.5 py-2.5 text-xs text-white/90" role="status">
              <span className="min-w-0 flex-1">
                Not reading? Move back a little until it&apos;s sharp{torchSupported && !torchOn ? ", turn on the light" : ""} — or type the code.
              </span>
              {macro && lens?.kind !== "macro" && lens?.kind !== "auto" && (
                <button type="button" onClick={() => pickLens(macro)} className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-fg">
                  <UiText>Try Close-up</UiText>
                </button>
              )}
            </div>
          ) : (
            <p className="text-center text-xs text-white/80" aria-live="polite">
              <UiText>Hold the barcode or QR code inside the box — about 15–25 cm away.</UiText>
            </p>
          )}

          <button type="button" onClick={onClose} className="flex h-12 w-full items-center justify-center rounded-2xl bg-white text-base font-semibold text-fg shadow-lg transition active:scale-[0.99]">
            {typeof scannedCount === "number" && scannedCount > 0 ? `Done (${scannedCount} scanned)` : "Done"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Why the camera can't open here, and what to do about it on this phone. */
function BlockedHelp({ phase, onClose, onRetry, onType }: { phase: Phase; onClose: () => void; onRetry: () => void; onType: () => void }) {
  const ios = isIOS();
  const text =
    phase === "denied"
      ? {
          title: "Camera access is off for this site",
          body: ios
            ? "On iPhone: tap “aA” in Safari's address bar › Website Settings › Camera › Allow (or Settings › Apps › Safari › Camera). Then try again."
            : "Tap the lock or settings icon in the address bar › Permissions › Camera › Allow, then try again.",
        }
      : phase === "insecure"
        ? { title: "The camera needs a secure page", body: "Open the site with https:// — or type the code instead." }
        : phase === "stopped"
          ? { title: "The camera keeps stopping", body: "Another app (a call, the Camera app) may be using it. Close that, then try again — or type the code." }
          : phase === "no-reader"
          ? { title: "The barcode reader didn't load", body: "Check the internet and try again — or type the code instead." }
          : { title: "No camera found", body: "This browser or device has no camera we can use. Type the code instead." };
  const ghost = "border-white/25 bg-white/10 text-white hover:bg-white/20";
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center max-sm:px-4">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10">
        <AlertTriangle size={26} className="text-warning-fg" />
      </div>
      <p className="mt-4 text-base font-semibold">{text.title}</p>
      <p className="mt-1.5 max-w-xs text-sm text-white/75">{text.body}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {phase !== "insecure" && (
          <Button variant="outline" className={ghost} onClick={onRetry}>
            Try again
          </Button>
        )}
        <Button variant="outline" className={ghost} onClick={onType}>
          <Keyboard size={16} aria-hidden="true" /> Type the code
        </Button>
        <Button variant="ghost" className="text-white/80 hover:bg-white/10" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}
