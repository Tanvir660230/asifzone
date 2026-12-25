import { Banknote, RotateCcw, Truck, type LucideIcon } from "lucide-react";
import type { StorePolicy, StoreSettings } from "@clothing-brand/shared";

/* Copy a landing page builds from the store's own settings and policy — shared by the product's automatic page and the
   campaign pages, so neither promises anything the store hasn't set. */

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
export const bn = (value: number | string) => String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)]!);
/** A product type's own option word when it is Bangla ("রং"), else the plain Bangla word: a landing page never shows
 * the English "Color" from the type settings. */
export const banglaLabel = (label: string | null | undefined, fallback: string) => (label && /[\u0980-\u09FF]/.test(label) ? label : fallback);
export const bnRange = ([a, b]: readonly [number, number]) => (a === b ? bn(a) : `${bn(a)}-${bn(b)}`);

export function landingPromises(
  settings: Pick<StoreSettings, "shippingFeeDhaka" | "shippingFeeOutsideDhaka">,
  policy: StorePolicy,
  money: (v: string | number) => string,
): { icon: LucideIcon; title: string; text: string }[] {
  return [
    // The charge, not the days: it is what a Cash on Delivery shopper asks first; the days are in the delivery section.
    { icon: Truck, title: "সারা দেশে হোম ডেলিভারি", text: `ঢাকায় ${money(settings.shippingFeeDhaka)}, বাইরে ${money(settings.shippingFeeOutsideDhaka)}` },
    { icon: Banknote, title: "ক্যাশ অন ডেলিভারি", text: "পণ্য হাতে পেয়ে দাম দিন" },
    ...(policy.returns
      ? [{ icon: RotateCcw, title: `${bn(policy.returns.days)} দিনের সহজ রিটার্ন`, text: "পছন্দ না হলে বদলে নিন" }]
      : policy.exchange
        ? [{ icon: RotateCcw, title: "সাইজ এক্সচেঞ্জ সুবিধা", text: "ডেলিভারি চার্জ আপনার" }]
        : []),
  ];
}

export function standardLandingFaqs(settings: Pick<StoreSettings, "shippingFeeDhaka" | "shippingFeeOutsideDhaka">, policy: StorePolicy, money: (v: string | number) => string) {
  const { insideDhaka, outsideDhaka } = policy.deliveryDays;
  return [
    { q: "অর্ডার করলে কত দিনে হাতে পাব?", a: `ঢাকার ভেতরে ${bnRange(insideDhaka)} দিনে, ঢাকার বাইরে ${bnRange(outsideDhaka)} দিনে।` },
    {
      q: "ডেলিভারি চার্জ কত?",
      a: `ঢাকার ভেতরে ${money(settings.shippingFeeDhaka)}, ঢাকার বাইরে ${money(settings.shippingFeeOutsideDhaka)}। অর্ডার ফর্মে ঠিকানা দিলেই ডেলিভারিসহ মোট দাম দেখতে পাবেন, অর্ডারের পরে বাড়তি কোনো চার্জ নেই।`,
    },
    { q: "আগে টাকা দিতে হবে কি?", a: "না। অর্ডার করতে কোনো অগ্রিম টাকা লাগবে না। ডেলিভারিম্যানের কাছ থেকে পণ্য হাতে পেয়ে তারপর মূল্য পরিশোধ করবেন।" },
    ...(policy.returns
      ? [
          {
            q: "পণ্য পছন্দ না হলে বা সাইজ না মিললে?",
            a: `ডেলিভারির ${bn(policy.returns.days)} দিনের মধ্যে রিটার্ন বা সাইজ বদল করতে পারবেন।${policy.returns.conditions ? ` শর্ত: ${policy.returns.conditions}।` : ""}`,
          },
        ]
      : policy.exchange
        ? [{ q: "সাইজ না মিললে কী হবে?", a: EXCHANGE_ANSWER }]
        : []),
    { q: "অর্ডার করার পর কী হবে?", a: "অর্ডার পাওয়ার পর আমাদের প্রতিনিধি আপনার নম্বরে ফোন করে সাইজ ও ঠিকানা নিশ্চিত করবেন, তারপর পণ্যটি পাঠিয়ে দেওয়া হবে।" },
  ];
}

/** Exchange-only stores (returnPolicyKind EXCHANGE): what the store promises, in the landing page's Bangla. No refund. */
export const EXCHANGE_ANSWER =
  "সাইজ না মিললে এক্সচেঞ্জ করে দেওয়া হবে, আসা-যাওয়ার ডেলিভারি চার্জ আপনার। তৈরিতে কোনো ত্রুটি থাকলে পুরো খরচে আমরা বদলে দেব।";
export const EXCHANGE_SHORT = "সাইজ এক্সচেঞ্জ সুবিধা · তৈরির ত্রুটিতে আমাদের খরচে বদল";
