# Configuration: requirements (W1)

Charter Part 5.2 / 5.7 / 6: version history, change history, safe rollback, change previews, permission checks and audit.

1. Every store-settings save that changes something records which fields changed, their values before and after, who saved
   and when. A save that changes nothing records nothing.
2. History is permanent and append-only (D28).
3. An owner can put back any change: the old values return through the same validation as a manual edit (currency lock,
   at least one payment method, tax/zone authorities stay in step), with a preview first.
4. The put-back is a new history entry that names the change it undid, and it is audited (`settings.restore`).
5. Image fields can't be put back (their old file is deleted on replace); the user is told.
6. Only `settings.manage` (owner) can read the history or put back, checked on the server.
7. The UI handles loading, empty and error states and works at 375 px.
