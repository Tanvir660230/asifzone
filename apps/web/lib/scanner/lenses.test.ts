import { describe, expect, it } from "vitest";
import { chooseLens, lensKind, rearLenses, startZoom, zoomSteps } from "./lenses";

const IPHONE_15_PRO = [
  { deviceId: "f", kind: "videoinput", label: "Front Camera" },
  { deviceId: "w", kind: "videoinput", label: "Back Camera" },
  { deviceId: "u", kind: "videoinput", label: "Back Ultra Wide Camera" },
  { deviceId: "t", kind: "videoinput", label: "Back Telephoto Camera" },
  { deviceId: "d", kind: "videoinput", label: "Back Dual Camera" },
  { deviceId: "dw", kind: "videoinput", label: "Back Dual Wide Camera" },
  { deviceId: "tr", kind: "videoinput", label: "Back Triple Camera" },
  { deviceId: "mic", kind: "audioinput", label: "iPhone Microphone" },
] as const;

describe("scanner lenses", () => {
  it("names iPhone lenses", () => {
    expect(lensKind("Back Triple Camera")).toBe("auto");
    expect(lensKind("Back Dual Wide Camera")).toBe("auto");
    expect(lensKind("Back Ultra Wide Camera")).toBe("macro");
    expect(lensKind("Back Telephoto Camera")).toBe("tele");
    expect(lensKind("Back Camera")).toBe("main");
    expect(lensKind("camera2 0, facing back")).toBe("main");
  });

  it("puts the virtual (lens-switching) camera first on a Pro iPhone, and drops the front camera", () => {
    const lenses = rearLenses([...IPHONE_15_PRO]);
    expect(lenses.map((l) => l.deviceId)).toEqual(["tr", "dw", "d", "w", "u", "t"]);
    expect(chooseLens(lenses, null)?.label).toBe("Back Triple Camera");
  });

  it("a non-Pro iPhone gets its dual wide; Android and a laptop are left to the browser", () => {
    const iphone13 = rearLenses([
      { deviceId: "w", kind: "videoinput", label: "Back Camera" },
      { deviceId: "u", kind: "videoinput", label: "Back Ultra Wide Camera" },
      { deviceId: "dw", kind: "videoinput", label: "Back Dual Wide Camera" },
    ]);
    expect(chooseLens(iphone13, null)?.deviceId).toBe("dw");
    const android = rearLenses([
      { deviceId: "a", kind: "videoinput", label: "camera2 0, facing back" },
      { deviceId: "b", kind: "videoinput", label: "camera2 2, facing back" },
    ]);
    expect(chooseLens(android, null)).toBeNull();
    expect(rearLenses([{ deviceId: "x", kind: "videoinput", label: "" }])).toEqual([]);
  });

  it("remembers the lens picked last time by its label", () => {
    const lenses = rearLenses([...IPHONE_15_PRO]);
    expect(chooseLens(lenses, { label: "Back Ultra Wide Camera" })?.deviceId).toBe("u");
    expect(chooseLens(lenses, { label: "Gone Camera" })?.deviceId).toBe("tr");
  });

  it("zoom presets and the starting zoom", () => {
    expect(zoomSteps({ min: 1, max: 15 })).toEqual([1, 1.5, 2, 3]);
    expect(zoomSteps({ min: 1, max: 1 })).toEqual([]);
    expect(zoomSteps(null)).toEqual([]);
    expect(startZoom("auto", { min: 1, max: 15 })).toBe(2);
    expect(startZoom("main", { min: 1, max: 10 })).toBeNull();
    expect(startZoom("main", { min: 1, max: 10 }, 1.5)).toBe(1.5);
  });
});
