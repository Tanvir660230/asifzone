import { describe, expect, it } from "vitest";
import { dialableNumber } from "./softphone-number";

describe("dialableNumber", () => {
  it("dials Bangladesh mobiles in local 11-digit form", () => {
    expect(dialableNumber("01712345678")).toBe("01712345678");
    expect(dialableNumber("+8801712345678")).toBe("01712345678");
    expect(dialableNumber("8801712345678")).toBe("01712345678");
    expect(dialableNumber("017-1234 5678")).toBe("01712345678");
    expect(dialableNumber("1712345678")).toBe("01712345678");
  });

  it("keeps other numbers' digits and refuses an empty one", () => {
    expect(dialableNumber("09639991234")).toBe("09639991234");
    expect(dialableNumber("  ")).toBeNull();
    expect(dialableNumber("n/a")).toBeNull();
  });
});
