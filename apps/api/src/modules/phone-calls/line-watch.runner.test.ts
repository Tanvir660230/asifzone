import { afterEach, describe, expect, it } from "vitest";
import { overrideIntegrationsForTests } from "../../config/integration-overrides";
import { lineToWatch } from "./line-watch.runner";

describe("the line the server listens on", () => {
  let restore: (() => void) | null = null;
  afterEach(() => restore?.());

  const store = { IPCALL_SERVER: "", IPCALL_EXTENSION: "84904", IPCALL_PASSWORD: "store-pw", IPCALL_SERVER_WATCH: "" };

  it("is the store line when no call-log line is set", () => {
    restore = overrideIntegrationsForTests({ ...store, IPCALL_WATCH_EXTENSION: "", IPCALL_WATCH_PASSWORD: "" });
    expect(lineToWatch()).toMatchObject({ extension: "84904", password: "store-pw", domain: "talk.ipcall.bd" });
  });

  it("is its own call-log extension when one is set, so it never pushes the staff browsers off the store line", () => {
    restore = overrideIntegrationsForTests({ ...store, IPCALL_WATCH_EXTENSION: " 84908 ", IPCALL_WATCH_PASSWORD: "log-pw" });
    expect(lineToWatch()).toMatchObject({ extension: "84908", password: "log-pw", websocketUrl: "wss://talk.ipcall.bd/ws" });
  });

  it("works with only the call-log extension set (no store line yet)", () => {
    restore = overrideIntegrationsForTests({ ...store, IPCALL_EXTENSION: "", IPCALL_PASSWORD: "", IPCALL_WATCH_EXTENSION: "84908", IPCALL_WATCH_PASSWORD: "log-pw" });
    expect(lineToWatch()).toMatchObject({ extension: "84908" });
  });

  it("ignores a call-log extension without its password", () => {
    restore = overrideIntegrationsForTests({ ...store, IPCALL_WATCH_EXTENSION: "84908", IPCALL_WATCH_PASSWORD: "" });
    expect(lineToWatch()).toMatchObject({ extension: "84904" });
  });

  it("is nothing when listening is switched off", () => {
    restore = overrideIntegrationsForTests({ ...store, IPCALL_SERVER_WATCH: "off", IPCALL_WATCH_EXTENSION: "84908", IPCALL_WATCH_PASSWORD: "log-pw" });
    expect(lineToWatch()).toBeNull();
  });
});
