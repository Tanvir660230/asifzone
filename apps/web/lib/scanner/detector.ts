/**
 * The barcode reader behind every camera scanner. Android Chrome has a built-in BarcodeDetector (fast, on the phone's
 * own hardware); iPhone Safari has none, so there the same API comes from ZXing-C++ compiled to WebAssembly — several
 * times faster and better at faint, bent or tiny codes than the pure-JavaScript ZXing used before. The .wasm file is
 * served by this site (public/vendor/zxing-wasm-<version>/), never a CDN, so the CSP stays closed ('wasm-unsafe-eval'
 * only lets WebAssembly compile; it doesn't allow eval).
 */

export const SCAN_FORMATS = ["code_128", "code_39", "code_93", "codabar", "ean_13", "ean_8", "itf", "upc_a", "upc_e", "qr_code", "data_matrix", "pdf417"] as const;

/** Formats with no check digit: one misread frame can produce a wrong code, so the scanner wants two equal reads. */
export const NO_CHECKSUM_FORMATS = new Set(["code_39", "codabar", "itf"]);

/** Bump together with the barcode-detector / zxing-wasm package (a unit test checks the file is there). */
export const ZXING_WASM_VERSION = "3.1.8";
export const ZXING_WASM_URL = `/vendor/zxing-wasm-${ZXING_WASM_VERSION}/zxing_reader.wasm`;

export interface DetectedCode {
  rawValue: string;
  format: string;
  boundingBox?: DOMRectReadOnly;
}
export interface CodeDetector {
  /** "native" = the phone's own, "wasm" = ZXing-C++ in WebAssembly. */
  engine: "native" | "wasm";
  detect: (source: CanvasImageSource | ImageData) => Promise<DetectedCode[]>;
}

type DetectorCtor = {
  new (opts: { formats: string[] }): { detect: (s: unknown) => Promise<DetectedCode[]> };
  getSupportedFormats?: () => Promise<string[]>;
};

let loading: Promise<CodeDetector> | null = null;

export function loadDetector(): Promise<CodeDetector> {
  loading ??= create().catch((err) => {
    loading = null; // a failed load (network) is retried next time
    throw err;
  });
  return loading;
}

async function create(): Promise<CodeDetector> {
  const Native = (globalThis as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  if (Native) {
    try {
      const supported = (await Native.getSupportedFormats?.()) ?? [];
      const formats = SCAN_FORMATS.filter((f) => supported.includes(f));
      // Some desktop builds expose the API with no formats (or no 1D ones) — then use ours.
      if (formats.includes("code_128") && formats.includes("qr_code")) {
        const d = new Native({ formats });
        return { engine: "native", detect: (s) => d.detect(s) };
      }
    } catch {
      // fall through to WebAssembly
    }
  }
  const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill");
  prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? ZXING_WASM_URL : prefix + path) },
    fireImmediately: true,
  });
  const d = new BarcodeDetector({ formats: [...SCAN_FORMATS] });
  return { engine: "wasm", detect: (s) => d.detect(s as ImageBitmapSource) as Promise<DetectedCode[]> };
}
