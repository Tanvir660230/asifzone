import { describe, expect, it } from "vitest";
import { TOAST_GAP_PX, toastTopEdge } from "./toast-position";

describe("toastTopEdge", () => {
  it("drops just under the top bar when nothing else is pinned", () => {
    expect(toastTopEdge({ top: 0, bottom: 93 }, [], 900)).toBe(93 + TOAST_GAP_PX);
  });

  it("goes under a page bar stuck right below the top bar (the Orders filters), not over it", () => {
    expect(toastTopEdge({ top: 0, bottom: 93 }, [{ top: 93, bottom: 235 }], 900)).toBe(235 + TOAST_GAP_PX);
  });

  it("ignores a page bar that has not reached the top yet, or is hidden", () => {
    expect(toastTopEdge({ top: 0, bottom: 93 }, [{ top: 300, bottom: 420 }, { top: 0, bottom: 0 }], 900)).toBe(93 + TOAST_GAP_PX);
  });

  it("stays under the top bar when the pinned bars would push it too far down a short screen", () => {
    expect(toastTopEdge({ top: 0, bottom: 97 }, [{ top: 97, bottom: 420 }], 700)).toBe(97 + TOAST_GAP_PX);
  });

  it("works without a top bar (falls back to the screen's top edge)", () => {
    expect(toastTopEdge(null, [], 800)).toBe(TOAST_GAP_PX);
  });
});
