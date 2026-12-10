# Print & Packing Programme — overview

Owner request 2026-12-11 (Tahafi, all stores share the code): print settings that remember themselves, one-tap packing,
stickers from stock, two-scan pack check, and printing from the phone to the shop printer. Owner: "shob gula kore felo".

Each phase is its own plan file, branch and PR. CI green → merge. Live only on the owner's go-live word
(memory: feedback-continuous-improve-hold-live). Every phase must leave Asif Zone / Nasihamart behaviour unchanged unless
someone there uses the new option.

| Phase | Branch | What | Plan |
|---|---|---|---|
| 1 | feat/print-settings-sync | Print settings per account + device, shop default, last-3 setups, offset calibration wizard — shipping labels, product stickers, pick list | 2026-12-11-print-settings-sync.md |
| 2 | feat/packing-run | "Start packing": shortage check before print (order units vs on-shelf), labels sorted product → colour → size with group separator labels and mixed orders last, only-not-yet-printed filter, one group alone; pack-scan list in the same order; optional shelf location per product for pick order | written when phase 1 is merged |
| 3 | feat/sticker-queue | Sticker queue: RESTOCK / goods receipt adds units, printing removes them; "fill from stock" (on-shelf, filter by product/colour, skip ≤0); count session "needs sticker" | — |
| 4 | feat/two-scan-pack | Pack scan optional second scan of the product sticker; match → PACKED; mismatch → red, "send this instead" applies an order modification (same total) with reason; permission-gated; store setting on/off | — |
| 5 | feat/print-agent | Print agent on the shop PC (small Node app, outbound poll to the store API with a device token, prints PDF to a named printer); phone "Print at shop"; scheduled auto-print (e.g. daily 16:00 booked orders' labels + pick list) | needs owner answer: printer model + connected to which PC |

Open owner questions: printer count/model and the PC it is attached to (phase 5); shelf/rack names (phase 2, optional).
