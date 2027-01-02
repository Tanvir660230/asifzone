# Own roles

Team › Roles lists the built-in roles and the store's own. A store makes its own by copying a role, or starting from nothing, and
ticking what it may do. Only the owner can do this.

- **Needed powers come along.** Ticking "change orders" also ticks "see orders". Unticking "see orders" unticks everything that needs it.
- **Never more than a manager.** The team, store settings, permanent deletes, pay and the other owner-only powers can't be ticked.
  The form lists them.
- **Changes apply at once**, to everyone who has the role, from their next click. They don't have to sign in again.
- **A role somebody has can't be deleted.** Give those people, and any open invitation, another role first.
- An owner can't be given an own role. A store can have 20.
- The built-in roles can't be changed.
- Creating, changing and deleting a role, and giving one to a person, are in the activity log.

A person with an own role keeps the built-in role it was copied from underneath. It decides one thing: whose shared tasks they see on
My work. What they may open and do comes from the ticks alone.

## Where it lives

- `packages/shared/src/own-roles.ts`: what may be ticked, what each power needs, and `permissionsForAdmin`, the only place that turns a
  person into a list of powers. The API and the web both use it.
- `OwnRole`, and `ownRoleId` on `AdminUser` and `AdminInvite`. The database refuses an owner with an own role and refuses to delete a
  role in use.
- `apps/api/src/modules/auth/own-roles.service.ts`: making, changing, deleting.
- `apps/web/lib/admin/permission-words.ts`: every power in plain words, grouped by job. A test fails when a new power has no words.

## Adding a power

1. Add it to `packages/shared/src/permissions.ts`.
2. If it is useless without another, add that to `PERMISSION_NEEDS`.
3. Give it words and a group in `permission-words.ts`.

A page that shows something from another area must ask for that only when the person may see it (`useCapability`). Otherwise a role
without that area gets refused calls and empty boxes.
