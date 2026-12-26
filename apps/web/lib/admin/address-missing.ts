import type { AddressReading } from "@clothing-brand/shared";

/** What the courier still needs, in the order staff would ask for it. Null: nothing to ask. */
export function missingFromAddress(reading: AddressReading): string | null {
  const ask = [
    ...(!reading.district ? ["the district"] : []),
    ...(!reading.area ? ["the thana"] : []),
    ...(reading.issues.some((i) => i.code === "ADDRESS_SHORT") ? ["the house, road or a landmark"] : []),
  ];
  if (!ask.length) return null;
  return `Ask for ${ask.length > 1 ? `${ask.slice(0, -1).join(", ")} and ${ask.at(-1)}` : ask[0]}`;
}
