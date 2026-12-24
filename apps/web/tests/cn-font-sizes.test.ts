import { describe, expect, it } from "vitest";
import tokens from "@clothing-brand/ui-tokens";
import { cn, TOKEN_FONT_SIZES } from "@/lib/utils";

// Tailwind's own sizes tailwind-merge already knows; every other key of the tokens' fontSize must be in TOKEN_FONT_SIZES.
const TAILWIND_SIZES = new Set(["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl", "7xl", "8xl", "9xl"]);

describe("cn and the token font sizes", () => {
  it("knows every font size the tokens add", () => {
    const custom = Object.keys((tokens as { fontSize: Record<string, unknown> }).fontSize).filter((k) => !TAILWIND_SIZES.has(k));
    expect([...TOKEN_FONT_SIZES].sort()).toEqual(custom.sort());
  });

  it("keeps a token size beside a text colour", () => {
    expect(cn("text-figure-md", "text-fg")).toBe("text-figure-md text-fg");
    expect(cn("text-ios-body text-accent", "text-fg")).toBe("text-ios-body text-fg");
  });

  it("still lets a later size win over an earlier one", () => {
    expect(cn("text-figure-md", "text-sm")).toBe("text-sm");
    expect(cn("text-sm", "text-figure-lg")).toBe("text-figure-lg");
  });
});
