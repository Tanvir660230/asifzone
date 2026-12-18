import { describe, expect, it } from "vitest";
import { matchAreas, pathaoStatusToCourierStatus, redxStatusToCourierStatus } from "./alternate-courier";

describe("Pathao and RedX statuses speak the same words as Steadfast's", () => {
  it("maps Pathao's order statuses", () => {
    expect(pathaoStatusToCourierStatus("Pending")).toBe("pending");
    expect(pathaoStatusToCourierStatus("Pickup_Requested")).toBe("pending");
    expect(pathaoStatusToCourierStatus("In_Transit")).toBe("pending");
    expect(pathaoStatusToCourierStatus("Delivered")).toBe("delivered");
    expect(pathaoStatusToCourierStatus("Partial_Delivery")).toBe("partial_delivered");
    expect(pathaoStatusToCourierStatus("Return")).toBe("cancelled");
    expect(pathaoStatusToCourierStatus("Delivery_Failed")).toBe("hold");
    expect(pathaoStatusToCourierStatus("On_Hold")).toBe("hold");
    expect(pathaoStatusToCourierStatus("Something_New")).toBe("unknown");
  });

  it("maps RedX's parcel statuses", () => {
    expect(redxStatusToCourierStatus("ready-for-delivery")).toBe("pending");
    expect(redxStatusToCourierStatus("delivery-in-progress")).toBe("pending");
    expect(redxStatusToCourierStatus("delivered")).toBe("delivered");
    expect(redxStatusToCourierStatus("partial-delivery")).toBe("partial_delivered");
    expect(redxStatusToCourierStatus("agent-returning")).toBe("cancelled");
    expect(redxStatusToCourierStatus("returned")).toBe("cancelled");
    expect(redxStatusToCourierStatus("agent-hold")).toBe("hold");
    expect(redxStatusToCourierStatus("")).toBe("unknown");
  });
});

describe("matchAreas: the courier's area list, best match for the order's thana and district first", () => {
  const areas = [
    { id: 1, name: "Mirpur 10" },
    { id: 2, name: "Mirpur DOHS" },
    { id: 3, name: "Dhanmondi" },
    { id: 4, name: "Savar" },
    { id: 5, name: "Mirpur" },
  ];

  it("an exact thana name comes first, then names that contain it", () => {
    const hits = matchAreas(areas, { thana: "Mirpur", district: "Dhaka" });
    expect(hits.map((a) => a.id).slice(0, 3)).toEqual([5, 1, 2]);
  });

  it("ignores case, spaces and punctuation", () => {
    expect(matchAreas(areas, { thana: "  dhan-mondi " })[0]?.id).toBe(3);
  });

  it("falls back to the district when the thana matches nothing, and returns nothing when neither does", () => {
    expect(matchAreas([...areas, { id: 9, name: "Gazipur Sadar" }], { thana: "Tongi West", district: "Gazipur" })[0]?.id).toBe(9);
    expect(matchAreas(areas, { thana: "Nowhere", district: "Nowhere" })).toEqual([]);
  });
});
