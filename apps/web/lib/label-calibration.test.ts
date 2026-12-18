import { describe, expect, it } from "vitest";
import { calibratedOffset, CALIBRATION_MAX_READING } from "./label-calibration";

describe("calibratedOffset", () => {
  it("nothing cut on either side keeps the offset", () => {
    expect(calibratedOffset(0, 0, 0)).toBe(0);
    expect(calibratedOffset(1.5, 0, 0)).toBe(1.5);
  });

  it("the far side cut means the printer pushes right/down: move back by that much", () => {
    expect(calibratedOffset(0, 0, 2)).toBe(-2);
    expect(calibratedOffset(1, 0, 3)).toBe(-2);
  });

  it("the near side cut means it pulls left/up: move forward", () => {
    expect(calibratedOffset(0, 3, 0)).toBe(3);
    expect(calibratedOffset(-1, 2, 1)).toBe(0);
  });

  it("stays within ±5 mm and on half millimetres", () => {
    expect(calibratedOffset(-4, 0, 3)).toBe(-5);
    expect(calibratedOffset(4, 5, 0)).toBe(5);
    expect(calibratedOffset(0.3, 0, 0)).toBe(0.5);
    expect(CALIBRATION_MAX_READING).toBe(5);
  });
});
