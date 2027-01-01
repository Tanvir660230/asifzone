# Saved views

A saved view is a list's filters, sort and search under a name. Today on Orders, Products and Customers. Code:
`apps/web/components/admin/filters/saved-views.tsx` (the row of views), `apps/api/src/modules/admin-home/saved-views.service.ts`.

- **Save:** filter the list, then Save view. Keep it to yourself or share it with the team.
- **Open first:** a view's menu can make the page open with it. This is per person and follows their login
  (`AdminUser.listPreferences[list].defaultView`). It applies once, on a bare address: a link with its own filters wins.
- **Change:** after changing the filters of your own applied view, "Update" saves them into it. Rename, share and delete
  are in its menu. Only the person who made a view can change it; a shared one changes for everyone.
- Paging is never saved. At most 30 views per person and list.

## Adding it to another list

The list must keep its filters in the URL (`useUrlState` or `useFilterState`). Then render `<SavedViews listKey="…" />`
beside its filters. Pass `keepView` if the list uses the `view` key itself, such as active / trash.
