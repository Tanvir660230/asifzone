import { describe, expect, it } from "vitest";
import {
  bdMobileOperator,
  bdPhoneProblemMessage,
  bdPhonesIn,
  checkoutRequestSchema,
  phoneSearchDigits,
  searchTextForms,
  moveSecondPhoneToAlt,
  normalizeBdPhone,
  parseBdPhone,
  PHONE_REGEX,
  toAsciiDigits,
} from "@clothing-brand/shared";

// The phone rule every module shares (packages/shared/src/country/bd.ts). Cases are the 37 inputs of the 2026-12-03
// simulation (docs: "কলার স্ক্রিন, কাস্টমার হিস্ট্রি ও ফোন নম্বর ঠিক করার প্ল্যান").

/** The rule as it was before 2026-12: ASCII digits only. */
function legacyNormalize(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("880")) digits = digits.slice(3);
  if (!digits.startsWith("0")) digits = `0${digits}`;
  return digits;
}

const N = "01712345678";
const M = "01812345678";

describe("normalizeBdPhone", () => {
  it.each([
    ["plain", N],
    ["spaces", "017 1234 5678"],
    ["dashes", "017-1234-5678"],
    ["dots", "017.123.456.78"],
    ["+880", "+8801712345678"],
    ["+880 spaced", "+880 1712-345678"],
    ["880", "8801712345678"],
    ["00880", "008801712345678"],
    ["+88 0", "+88 01712345678"],
    ["(+880)", "(+880) 1712345678"],
    ["no leading 0", "1712345678"],
    ["Bangla digits", "০১৭১২৩৪৫৬৭৮"],
    ["Bangla +৮৮০", "+৮৮০১৭১২৩৪৫৬৭৮"],
    ["Bangla spaced", "০১৭১২ ৩৪৫৬৭৮"],
    ["mixed scripts", "০১7১২345678"],
    ["Arabic digits", "٠١٧١٢٣٤٥٦٧٨"],
    ["full-width digits", "０１７１２３４５６７８"],
    ["zero-width space", "017​12345678"],
    ["no-break space", "017 12345678"],
    ["label", "Mobile: 01712345678"],
    ["Bangla label", "নাম্বার ০১৭১২৩৪৫৬৭৮"],
    ["emoji", "📞 017-12345678 ✅"],
    ["two, comma", `${N}, ${M}`],
    ["two, slash", `${N}/${M}`],
    ["two, or", `${N} or ${M}`],
    ["two, অথবা", "০১৭১২৩৪৫৬৭৮ অথবা ০১৮১২৩৪৫৬৭৮"],
    ["two, glued", `${N}${M}`],
  ])("%s → 01712345678", (_name, input) => {
    expect(normalizeBdPhone(input)).toBe(N);
  });

  it("never changes a number the old rule already read", () => {
    const samples = [
      N, "+8801999454749", "01999454749", "8801812345678", "০১৭১২৩৪৫৬৭৮", "017 1234 5678 (bkash)", "Call 01712345678 now",
      "+88 01712345678", "O1712345678", "01712345678²", "tel:+8801712345678",
    ];
    // and a spread of random ASCII strings built around a valid number
    for (let i = 0; i < 500; i++) {
      const junk = () => String.fromCharCode(32 + Math.floor(Math.random() * 95));
      samples.push(`${junk()}${junk()}${N.slice(0, 5)}${junk()}${N.slice(5)}${junk()}`);
    }
    for (const s of samples) {
      const before = legacyNormalize(s);
      if (PHONE_REGEX.test(before)) expect(normalizeBdPhone(s), s).toBe(before);
    }
  });

  it("leaves a number that is not a mobile as its folded digits", () => {
    expect(normalizeBdPhone("0171234567")).toBe("0171234567");
    expect(normalizeBdPhone("02-9123456")).toBe("029123456");
    expect(PHONE_REGEX.test(normalizeBdPhone(""))).toBe(false);
  });
});

describe("bdPhonesIn", () => {
  it("finds every number, in order, without repeats", () => {
    expect(bdPhonesIn(`${N}, ${M}`)).toEqual([N, M]);
    expect(bdPhonesIn(`${N}/${N}`)).toEqual([N]);
    expect(bdPhonesIn("০১৭১২৩৪৫৬৭৮ বা ০১৮১২৩৪৫৬৭৮")).toEqual([N, M]);
    expect(bdPhonesIn("01712345678\n+8801812345678")).toEqual([N, M]);
    expect(bdPhonesIn("nothing here")).toEqual([]);
    expect(bdPhonesIn(null)).toEqual([]);
  });
});

describe("parseBdPhone", () => {
  it("reads one or two numbers", () => {
    expect(parseBdPhone(N)).toEqual({ phone: N, alt: null, problem: null, suggestion: null });
    expect(parseBdPhone(`${N} or ${M}`)).toEqual({ phone: N, alt: M, problem: null, suggestion: null });
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["0171234567", "short"],
    ["017123456789", "long"],
    ["01212345678", "operator"],
    ["02-9123456", "landline"],
    ["+971501234567", "foreign"],
    ["hello", "empty"],
  ])("%j → %s", (input, problem) => {
    const r = parseBdPhone(input);
    expect(r.phone).toBeNull();
    expect(r.problem).toBe(problem);
  });

  it("suggests, never saves, a number typed with letters for digits", () => {
    expect(parseBdPhone("0l712345678")).toMatchObject({ phone: null, suggestion: N });
    expect(parseBdPhone("017123o5678")).toMatchObject({ phone: null, suggestion: "01712305678" });
    expect(parseBdPhone("hello").suggestion).toBeNull();
  });
});

describe("messages and helpers", () => {
  it("says what is wrong in English and in Bangla", () => {
    expect(bdPhoneProblemMessage(N)).toBeNull();
    expect(bdPhoneProblemMessage("0171234567")).toMatch(/missing a digit/);
    expect(bdPhoneProblemMessage("0171234567", "bn")).toMatch(/কম/);
  });

  it("names the operator", () => {
    expect(bdMobileOperator(N)).toBe("Grameenphone");
    expect(bdMobileOperator("০১৮১২৩৪৫৬৭৮")).toBe("Robi");
    expect(bdMobileOperator("0171234567")).toBeNull();
  });

  it("reads a searched number however it is written", () => {
    for (const typed of [N, "+88 01712-345678", "+8801712345678", "008801712345678", "০১৭১২-৩৪৫৬৭৮", "+৮৮ ০১৭১২ ৩৪৫৬৭৮", "\u202a+88 01712\u2011345678\u202c", "+881712345678"]) {
      expect(phoneSearchDigits(typed), typed).toEqual([typed === "+881712345678" ? "1712345678" : N]);
    }
    expect(phoneSearchDigits("+880 17")).toEqual(["017"]);
    expect(phoneSearchDigits("345-678")).toEqual(["345678"]);
    // Could be the country code or the middle of a number.
    expect(phoneSearchDigits("88012")).toEqual(["012", "88012"]);
    for (const typed of ["Rahim", "TH-1024", "রহিম", "+", ""]) expect(phoneSearchDigits(typed), typed).toEqual([]);
  });

  it("searches a Bangla name in both spellings of the same letter", () => {
    expect(searchTextForms("\u09B9\u09C3\u09A6\u09AF\u09BC")).toContain("\u09B9\u09C3\u09A6\u09DF");
    expect(searchTextForms("\u09B9\u09C3\u09A6\u09DF")).toContain("\u09B9\u09C3\u09A6\u09AF\u09BC");
    expect(searchTextForms(" Rahim ")).toEqual(["Rahim"]);
  });

  it("converts digits of every script", () => {
    expect(toAsciiDigits("৳১২৩ ٤٥ ۶۷ ８９")).toBe("৳123 45 67 89");
  });
});

describe("moveSecondPhoneToAlt", () => {
  it("moves the second number into a blank alt field", () => {
    expect(moveSecondPhoneToAlt({ customerPhone: `${N}, ${M}`, altPhone: "" })).toEqual({ customerPhone: N, altPhone: M });
    expect(moveSecondPhoneToAlt({ customerPhone: `${N}, ${M}` })).toEqual({ customerPhone: N, altPhone: M });
  });

  it("never overwrites an alt number the customer gave", () => {
    expect(moveSecondPhoneToAlt({ customerPhone: `${N}, ${M}`, altPhone: "01912345678" })).toEqual({
      customerPhone: N,
      altPhone: "01912345678",
    });
  });

  it("leaves one number, and anything else, alone", () => {
    const one = { customerPhone: N, altPhone: null };
    expect(moveSecondPhoneToAlt(one)).toBe(one);
    expect(moveSecondPhoneToAlt(null)).toBeNull();
  });

  it("is applied by the checkout request schema", () => {
    const parsed = checkoutRequestSchema.safeParse({
      items: [{ variantId: "cjld2cjxh0000qzrmn831i7rn", quantity: 1 }],
      customerName: "Rahim",
      customerPhone: "০১৭১২৩৪৫৬৭৮ অথবা ০১৮১২৩৪৫৬৭৮",
      shippingAddressLine: "House 1, Road 2, Mirpur",
      paymentMethod: "COD",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.customerPhone).toBe(N);
      expect(parsed.data.altPhone).toBe(M);
    }
  });
});
