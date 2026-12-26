# Phone rules for the Store Console

Target: Android phones 360–430 px wide, one hand, often on mobile data. The full design rules are in
`docs/DESIGN_SYSTEM.md`; this page is the short list a change is checked against. Measured state and open problems:
`docs/project/ERP_AUDIT_2026-12-26.md`.

| Rule | How it is met | How it is checked |
|---|---|---|
| No page scrolls sideways | Lists become cards; wide tables get a column picker | `e2e/admin-phone-clipping.spec.ts` |
| Daily work is one tap away | Bottom bar: Home, Orders, Inbox, Stock, More | `e2e/admin-mobile-shell.spec.ts` |
| Fields are 44 px tall with 16 px text; label 15 px | `--density-control` on phones (globals.css) | `e2e/admin-field-states.spec.ts` |
| Typed text is regular weight, never tinted | Field recipe + autofill override | `e2e/admin-field-states.spec.ts` |
| Anything tappable has a 44 px hit area | One rule in globals.css ("Touch targets") gives every button, switch, tab, row icon and table link an invisible 44 px area on touch screens; `ui-hit` / `tap-target` for a plain text link | `e2e/admin-touch-targets.spec.ts` |
| Dialogs are bottom sheets; menus are action sheets | `.ui-modal-panel` phone rules | `e2e/admin-mobile-shell.spec.ts` |
| Sticky bars step aside for the keyboard | `data-hide-on-keyboard` | Manual |
| The right keyboard opens | `inputMode="tel" / "decimal" / "numeric" / "email"` on the field | Manual, per form |
| A long page has a way to jump | `JumpChips` (components/admin/jump-chips.tsx) pinned under the top bars, sections marked `ui-jump-section`; a search box where rows have names | `e2e/admin-jump-chips.spec.ts`. Done: Account mapping. Still to do: Books health check, Page sections, Activity log, Reports › Customers, Dashboard, Stock, Operations |
| Loading, empty and error states on every page | `ListPage` / `RecordPage` / `FormPage` | Review |

Known gaps (from the audit, in roadmap order): row checkboxes are 24 px (the WCAG minimum, not 44); a few plain text
links outside tables still need `tap-target`; long pages without a jump; finance tables on a phone.
