import { describe, expect, it } from "vitest";
import { defaultLandingSection, landingPageContentSchema, landingSectionSchema } from "@clothing-brand/shared";

// A landing page's video section: a YouTube (or Vimeo / .mp4) link the owner pastes, so an ad visitor can watch the
// product being shown before ordering. Only links toVideoEmbed can embed safely are accepted.

const video = (url: string, extra: Record<string, unknown> = {}) => ({ id: "video-1", type: "video", url, ...extra });

describe("landing video section", () => {
  it("accepts YouTube, YouTube Shorts, Vimeo and direct video links", () => {
    for (const url of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://www.youtube.com/shorts/aBcD3fGh1jK",
      "https://vimeo.com/123456789",
      "https://cdn.example.com/haven.mp4",
    ]) {
      expect(landingSectionSchema.safeParse(video(url)).success, url).toBe(true);
    }
  });

  it("refuses a link it cannot embed safely", () => {
    for (const url of ["https://www.facebook.com/reel/1134650319039476", "http://youtu.be/dQw4w9WgXcQ", "javascript:alert(1)", "https://www.youtube.com.evil.com/shorts/aBcD3fGh1jK"]) {
      expect(landingSectionSchema.safeParse(video(url)).success, url).toBe(false);
    }
  });

  it("a page refuses a switched-on video section without a link, but keeps a switched-off one as a draft", () => {
    const order = defaultLandingSection("order");
    const page = (enabled: boolean) => ({ productId: "p1", sections: [video("", { enabled }), order] });
    expect(landingPageContentSchema.safeParse(page(true)).success).toBe(false);
    expect(landingPageContentSchema.safeParse(page(false)).success).toBe(true);
  });

  it("fills in its defaults: shown, on the page background, orientation read from the link", () => {
    const parsed = landingSectionSchema.parse(video("https://youtu.be/dQw4w9WgXcQ"));
    expect(parsed).toMatchObject({ enabled: true, background: "canvas", orientation: "auto" });
  });

  it("may appear more than once on a page", () => {
    const order = defaultLandingSection("order");
    const content = {
      productId: "p1",
      sections: [video("https://youtu.be/dQw4w9WgXcQ"), { ...video("https://www.youtube.com/shorts/aBcD3fGh1jK"), id: "video-2" }, order],
    };
    expect(landingPageContentSchema.safeParse(content).success).toBe(true);
  });

  it("a fresh video section waits for its link: it is off until the owner pastes one", () => {
    const fresh = defaultLandingSection("video");
    expect(fresh).toMatchObject({ type: "video", enabled: false, url: "" });
  });
});
