import { readBdAddress, type BdPlace } from "@clothing-brand/shared";

/**
 * District and thana from the written address on the staff order forms (2026-12-09). Staff type the address the way the
 * customer said it — "rail gate, demra, dhaka", "ডেমরা, ঢাকা" — and the pickers fill themselves. A value staff picked
 * themselves is never replaced; one this filled follows the address as it changes (and clears when the address no
 * longer names it). The reading is the same readBdAddress the checkout and the server use.
 */

export interface Place {
  district: string;
  area: string;
}

/** Which of the two values were filled from the address (true) rather than picked by staff. */
export interface AutoFlags {
  district: boolean;
  area: boolean;
}

export interface AddressAutofill {
  place: Place;
  auto: AutoFlags;
  /** The address names a thana several districts share ("Kaliganj") and nothing says which: staff pick one. */
  choices: BdPlace[];
  /** A value staff picked that the address contradicts: what the address says instead. */
  conflict: { district: string; area: string | null } | null;
}

export const NO_AUTO: AutoFlags = { district: false, area: false };

export function placeFromAddress(addressLine: string, current: Place, auto: AutoFlags): AddressAutofill {
  const districtLocked = !!current.district && !auto.district;
  const areaLocked = !!current.area && !auto.area;
  const reading = readBdAddress({ addressLine, district: districtLocked ? current.district : null });

  const district = districtLocked ? current.district : (reading.district ?? "");
  const area = areaLocked ? current.area : reading.area && reading.district === district ? reading.area : "";
  const place = { district, area };
  const flags = { district: !districtLocked && !!district, area: !areaLocked && !!area };
  const choices = area ? [] : reading.areaChoices.filter((c) => !district || c.district === district);

  let conflict: AddressAutofill["conflict"] = null;
  if (districtLocked || areaLocked) {
    const checked = readBdAddress({ addressLine, district: district || null, area: area || null });
    for (const issue of checked.issues) {
      if (issue.code === "DISTRICT_MISMATCH") {
        const written = readBdAddress({ addressLine });
        conflict = { district: issue.written, area: written.district === issue.written ? written.area : null };
        break;
      }
      if (issue.code === "AREA_MISMATCH") {
        conflict = { district: issue.written.district, area: issue.written.area };
        break;
      }
    }
  }
  return { place, auto: flags, choices, conflict };
}
