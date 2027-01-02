import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { errorPanelShown, errorPanels, failedParts, FRAME_QUERY, type RequestState } from "./load-failures";

const request = (status: string, error: unknown = null, metas: (Record<string, unknown> | undefined)[] = [undefined], fetchStatus = "idle"): RequestState => ({
  state: { status, fetchStatus, error },
  observers: metas.map((meta) => ({ options: { meta } })),
});
const down = { status: 503 };

describe("failedParts", () => {
  it("counts a failed request, a lost connection included", () => {
    const list = [request("error", down), request("error", new TypeError("Failed to fetch")), request("success"), request("pending")];
    expect(failedParts(list)).toEqual(list.slice(0, 2));
  });
  it("leaves out answers: no permission, or a record that is gone", () => {
    expect(failedParts([401, 403, 404].map((status) => request("error", { status })))).toEqual([]);
  });
  it("leaves out one that is being tried again", () => {
    expect(failedParts([request("error", down, [undefined], "fetching")])).toEqual([]);
  });
  it("leaves out the frame's own requests, unless the page shows the same figure", () => {
    expect(failedParts([request("error", down, [FRAME_QUERY])])).toEqual([]);
    expect(failedParts([request("error", down, [FRAME_QUERY, undefined])])).toHaveLength(1);
  });
});

describe("errorPanels", () => {
  it("counts panels while they are on screen", () => {
    const seen = vi.fn();
    const stop = errorPanels.subscribe(seen);
    const gone = errorPanelShown();
    expect(errorPanels.count()).toBe(1);
    gone();
    expect(errorPanels.count()).toBe(0);
    expect(seen).toHaveBeenCalledTimes(2);
    stop();
  });
});

describe("a page's own \"couldn't load\" box", () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : e.name.endsWith(".tsx") ? [`${dir}/${e.name}`] : []));
  it("is marked, so the line above every page doesn't say it a second time", () => {
    const unmarked = [...files("app/admin/(shell)"), ...files("components/admin")]
      .filter((f) => !f.includes("/documents/"))
      .flatMap((f) => (readFileSync(f, "utf8").match(/<Alert[^\n]*refetch\(\)[^\n]*>Retry</g) ?? []).filter((a) => !a.includes("loadFailed")).map((a) => `${f}: ${a.slice(0, 90)}`));
    expect(unmarked).toEqual([]);
  });
});
