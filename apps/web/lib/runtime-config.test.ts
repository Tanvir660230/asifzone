import { describe, expect, it, vi } from "vitest";

// Server-side behaviour (this suite runs in node, so `window` is undefined).
describe("publicRuntimeConfig on the server", () => {
  it("returns the config <RuntimeConfig> was handed, so client components render with the ids saved in Settings", async () => {
    vi.resetModules();
    const config = await import("./runtime-config");
    const handed = { ...config.publicRuntimeConfig(), googleClientId: "from-settings.apps.googleusercontent.com" };

    // What the root layout passes down after merging the Settings ids — in the client components' copy of this module,
    // which never saw setIntegrationIds.
    config.setPublicRuntimeConfig(handed);

    expect(config.publicRuntimeConfig().googleClientId).toBe("from-settings.apps.googleusercontent.com");
  });

  it("falls back to the environment merged with the Settings ids before anything was handed over", async () => {
    vi.resetModules();
    const config = await import("./runtime-config");
    config.setIntegrationIds({ googleClientId: "layout-ids.apps.googleusercontent.com" });

    expect(config.publicRuntimeConfig().googleClientId).toBe("layout-ids.apps.googleusercontent.com");
  });
});
