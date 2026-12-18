"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { NO_AUTO, placeFromAddress, type AddressAutofill, type AutoFlags, type Place } from "@/lib/admin/address-autofill";

/**
 * District and thana that fill themselves from the address staff type (lib/admin/address-autofill.ts), for a form that
 * keeps them in its own state. `pick` is for a place staff (or a past order) chose: from then on the address only warns,
 * never moves it. `enabled` false (an edit form not open) forgets which values were filled.
 */
export function useAddressAutofill(addressLine: string, place: Place, setPlace: (place: Place) => void, enabled = true) {
  const auto = useRef<AutoFlags>(NO_AUTO);
  const [read, setRead] = useState<AddressAutofill | null>(null);
  const debounced = useDebouncedValue(addressLine, 300);
  const latest = useRef({ place, setPlace });
  latest.current = { place, setPlace };

  useEffect(() => {
    if (!enabled) {
      auto.current = NO_AUTO;
      setRead(null);
      return;
    }
    const current = latest.current.place;
    const r = placeFromAddress(debounced, current, auto.current);
    auto.current = r.auto;
    if (r.place.district !== current.district || r.place.area !== current.area) latest.current.setPlace(r.place);
    setRead(r);
  }, [enabled, debounced, place.district, place.area]);

  const pick = useCallback((next: Place) => {
    auto.current = NO_AUTO;
    latest.current.setPlace(next);
  }, []);

  return { read, pick };
}
