# Configuration: workflow

1. Owner edits a section in Settings and presses **Save changes**. The section's fields are sent; only real changes are recorded.
2. Settings › **Change history** (`/admin/settings?pane=history`, also in the settings list as "Settings history") shows each
   change: who, when, and each field with its old value struck through → new value. Each field links to its settings page.
3. **Put back** opens a preview: "Now X → back to Y" for every field. Confirm saves the old values.
4. The list refreshes. The put-back appears on top with a "Put back" badge. The settings form reloads with the restored values.
5. Errors (old value no longer allowed, currency locked, nothing restorable) show as a toast with the reason; nothing changes.
