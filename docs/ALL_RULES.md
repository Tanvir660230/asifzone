# All rules

**Settings › All rules** (whoever can manage settings): every store rule on one page with its value now.

- **Changed** lists only the rules that differ from what a new store starts with, each with its first value, who changed it last and when.
- **Put back** sets one rule to its first value after showing both. It is a normal save, so it is in Settings history and can be undone there.
- A rule opens at its own card. Online payment and label names are changed there only.
- Rules kept as lists (Rules, zones, price approvals, reasons, tags, fields, SMS) are linked at the bottom with their last change.

Names, texts and pictures are not rules and are not listed. Changes made before the settings history existed have no name.

A new store setting shows up by itself once it has a label and one of the rule pages in `apps/web/lib/admin/settings-fields.ts`; a test fails when a
setting has no label. Its first value is the database column's default.

Code: `apps/api/src/modules/settings/settings-overview.ts` (`GET /api/settings/overview`), `apps/web/lib/admin/all-rules.ts`,
`apps/web/components/admin/settings/all-rules-pane.tsx`.
