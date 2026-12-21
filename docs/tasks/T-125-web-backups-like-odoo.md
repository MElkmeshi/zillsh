---
id: T-125
title: Back up with or without filestore, Download in Odoo's format, and a new instance from a backup
area: web
status: todo
depends_on: [T-124]
---

# T-125: Back up with or without filestore, Download in Odoo's format, and a new instance from a backup

## Goal

[Decision 0015](../decisions/0015-backups-like-odoo.md), the dashboard's part, on T-124's API. It ends M29 with the full browser suite.

## Context

- Decision 0015, T-124's Notes, and `docs/api/openapi.json`.
- `apps/web/AGENTS.md`: forms, dialogs, lists, `rowOpen`, the Playwright project order.
- `components/backups-list.tsx`, `instance-backups.tsx` (Back up now, Download, Restore…), `run-log-dialog.tsx`, `history-list.tsx` and `lib/history.ts`, the New instance form.

## Deliverables

1. **Back up now** asks: with filestore (the default) or database only, in a few words saying what each holds, as Odoo's database manager does.
2. **Lists say which:** the Backups tab, History and the backup pickers mark a database-only backup; its filestore size is empty, not 0.
3. **Restore…** of a database-only backup says the instance keeps its own filestore.
4. **Download:**
   - A full backup offers "Odoo backup (.zip)" and "Database only (.dump)"; a database-only backup offers the `.dump`.
   - The zip, when not yet built, is prepared first: the menu item starts it, its log can be opened (`RunLogDialog`), and the link appears when it's ready. A short line says it can be restored in Odoo's database manager or odoo.sh.
5. **A new instance from a backup:**
   - New instance gets "Start from: a new database / a backup". A backup is picked from the team's backups, grouped by instance, removed instances included, newest first.
   - With a backup: the Odoo version is shown, not chosen; the repositories it brings are listed, a missing one marked; language, country and demo go; Production stays, with a line saying a non-production instance is neutralized and its mail caught. A database-only backup says attachments will be missing. An old backup without a version asks for one.
   - No admin password is shown after creating from a backup: its users are the backup's.
   - A backup's "⋯" on the Backups tab gets "New instance from this backup…", opening the form with it chosen.
6. **Tests:** Vitest for each piece; browser tests for a database-only backup, the zip prepared and offered, and a new instance from a backup reaching Running, placed so later projects are unaffected.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and vitest pass.
2. **M29's full browser suite** runs once at the end, from a fresh stack. Record the result in Notes.
3. **Screenshots** in `test-results/T-125/`, light and dark at 1440: Back up now's choice, the Download menu, and New instance from a backup.

## Out of scope

- The API (T-124).

## Notes
