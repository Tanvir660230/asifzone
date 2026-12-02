/**
 * Which camera to scan with (owner 2026-12-02: "iPhone uses several lenses and causes trouble").
 *
 * A Pro iPhone has three rear lenses, and its main (wide) lens cannot focus closer than about 15 cm — a barcode held at a
 * normal scanning distance is a blur. The Camera app switches to the ultra-wide (macro) lens by itself; a web page only
 * does when it asks for one of iOS's *virtual* cameras ("Back Triple Camera", "Back Dual Wide Camera"), which switch
 * lenses on their own like the Camera app. Asking for just "the back camera" (facingMode) gets the main lens, which is
 * why close scans failed. So: prefer a virtual camera, then the main lens; offer the others by name.
 *
 * Android labels its cameras "camera2 0, facing back" — there the browser's own choice is right, so nothing is forced.
 */

export type LensKind = "auto" | "main" | "macro" | "tele" | "other";

export interface Lens {
  deviceId: string;
  label: string;
  kind: LensKind;
}

export const LENS_NAMES: Record<LensKind, string> = {
  auto: "Auto",
  main: "Main",
  macro: "Close-up",
  tele: "Far",
  other: "Camera",
};
export const LENS_HINTS: Record<LensKind, string> = {
  auto: "Switches lenses by itself, like the Camera app — best for most codes",
  main: "The main lens — sharp from about 15 cm away",
  macro: "Ultra wide — for small stickers held close",
  tele: "Telephoto — for a code a bit far away",
  other: "",
};

const FRONT = /front|user|facetime|selfie/i;

export function lensKind(label: string): LensKind {
  if (/triple|dual wide|dual camera/i.test(label)) return "auto";
  if (/ultra ?wide/i.test(label)) return "macro";
  if (/tele/i.test(label)) return "tele";
  if (/back|rear|environment/i.test(label)) return "main";
  return "other";
}

/** Rank among virtual cameras: the triple covers every lens, the dual wide has the macro, the dual (wide + tele) doesn't. */
function autoRank(label: string): number {
  return /triple/i.test(label) ? 0 : /dual wide/i.test(label) ? 1 : 2;
}
const KIND_RANK: Record<LensKind, number> = { auto: 0, main: 1, other: 2, macro: 3, tele: 4 };

/** The rear cameras, best first. Labels are empty until camera permission is granted — then this returns []. */
export function rearLenses(devices: Array<Pick<MediaDeviceInfo, "deviceId" | "kind" | "label">>): Lens[] {
  return devices
    .filter((d) => d.kind === "videoinput" && d.label && d.deviceId && !FRONT.test(d.label))
    .map((d) => ({ deviceId: d.deviceId, label: d.label, kind: lensKind(d.label) }))
    .sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || (a.kind === "auto" ? autoRank(a.label) - autoRank(b.label) : 0) || a.label.localeCompare(b.label));
}

/**
 * The lens to open: the one picked last time on this phone (matched by label — Safari may change device ids), else an
 * iPhone virtual camera. Null = let the browser choose (Android, a laptop, or labels not known yet).
 */
export function chooseLens(lenses: Lens[], saved: { label?: string } | null): Lens | null {
  const remembered = saved?.label ? lenses.find((l) => l.label === saved.label) : undefined;
  if (remembered) return remembered;
  return lenses.find((l) => l.kind === "auto") ?? null;
}

/** Zoom presets the lens can do, as the Camera app shows them. */
export function zoomSteps(range: { min: number; max: number } | null): number[] {
  if (!range) return [];
  const steps = [1, 1.5, 2, 3].filter((z) => z >= range.min - 0.01 && z <= range.max + 0.01);
  return steps.length > 1 ? steps : [];
}

/**
 * The zoom to start at. A virtual iPhone camera starts at its widest view (zoom 1 is the ultra-wide's field), where a
 * label is a speck — 2× frames it like the main lens, and the camera still drops to macro when it comes close. Apple's
 * own advice for scanning is the same: zoom in so the phone is held a little further away, inside the focus range.
 */
export function startZoom(kind: LensKind, range: { min: number; max: number } | null, saved?: number): number | null {
  const steps = zoomSteps(range);
  if (!steps.length) return null;
  if (saved && steps.includes(saved)) return saved;
  return kind === "auto" && steps.includes(2) ? 2 : null;
}

// ── Remembered per phone ──────────────────────────────────────────────────────────────────────────────────────────

const KEY = "scanner.camera.v1";

export interface ScannerPrefs {
  label?: string;
  /** Zoom per lens label. */
  zoom?: Record<string, number>;
}

export function readScannerPrefs(): ScannerPrefs {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as ScannerPrefs) : {};
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function writeScannerPrefs(patch: ScannerPrefs): void {
  try {
    const cur = readScannerPrefs();
    localStorage.setItem(KEY, JSON.stringify({ ...cur, ...patch, zoom: { ...cur.zoom, ...patch.zoom } }));
  } catch {
    // Private mode / storage full: the scanner just won't remember.
  }
}
