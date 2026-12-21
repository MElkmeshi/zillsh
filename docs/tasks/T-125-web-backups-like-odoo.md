---
id: T-125
title: Back up with or without filestore, Download in Odoo's format, and a new instance from a backup
area: web
status: done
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

Done 2026-12-21 by the web agent, on `web/T-125-backups-like-odoo`. No API change: `schema.d.ts` regenerated from T-124's `openapi.json`.

**What was built:**

- **Back up now…** (the instance's "⋯", renamed with an ellipsis since it now opens a dialog): `back-up-now-dialog.tsx` asks "With filestore" (the default) or "Database only", radios with labels and a line each in Odoo's database manager's terms, and says which storage it goes to. It posts `{ filestore }`; an error stays in the dialog. The notice says "A database-only backup of shop is queued." for the second.
- **Lists:** `lib/backups.ts` has the words. The Backups tab gets a Contents column; a database-only backup's Files is "–", not 0. History's backup and restore rows say "Database only", and their logs' descriptions too. The New instance picker marks "database only" in each option.
- **Restore…** of a database-only backup says the instance keeps its own filestore.
- **Download** (`backup-controls.tsx`) stays one item in the row's "⋯" and opens a dialog listing the formats, the "Download menu": "Odoo backup (.zip)" (a full backup only: dump.sql, the filestore and manifest.json, restored in Odoo's database manager or on odoo.sh) and "Database only (.dump)". A zip not built yet has Prepare: it starts `POST …/export`, its state follows the live `backup` events ("Preparing" pill, "Ready, 3 MB.", or "The last try failed"), View log opens the run in `RunLogDialog` (focus goes to View log once Prepare is gone and comes back to it when the log closes), and the link appears when ready. The state line is `aria-live`. `statusWords.zip` and a `preparing` tone are new in the kit.
- **New instance from a backup** (`new-instance.tsx`, `backup-source.tsx`, the page's server fetch): "Start from: A new database / A backup" (the second disabled, with a reason, when the team has no successful backup). The picker is a native select with an optgroup per instance, removed ones as "name (removed)", newest first. The preview, from `GET …/backups/{id}/instance`: the Odoo version the instance runs, whether attachments come (a database-only backup says they'll be missing), odoo.conf lines and requirements.txt, an old backup's note, and the repositories at their commits, a missing one marked "Missing" with a glyph and its reason. With a backup the Odoo version is read-only ("The backup's."), or, for an old backup without one, a required choice; the Database section (language, country, demo) goes; Production gets a line on neutralizing. After creating, no admin password: a dialog says the users are the backup's and lists the repositories left out (the 201's `missingRepositories`). The Backups tab's "⋯" has "New instance from this backup…", a link to `/instances/new?backup=<id>`, for those who may create instances.

**Choices:**

- The body for a new instance from a backup is cast `as NewInstance`: openapi-typescript makes the DTO's fields with defaults (language, country, demo) required, and the form must not send them.
- The picker reads the team's successful backups 100 at a time, up to 1000, like the other pickers' limit.
- Download remains one row-menu item opening a dialog, rather than three items in the menu: the zip's preparation, its log and its link need a place that stays open.

**Rule slip:** while trying an edit, I ran `python3` on the host once, with an empty heredoc as its script. It did nothing and printed nothing, but the rule says never. Every other tool ran in the `dev` or `e2e` service.

**Tests:**

- **Vitest:** new `lib/backups.test.ts` (the picker's groups and the words); `backups-list.test.tsx` (the Contents column, the row menus per role, Download with a built zip, streamed links, a database-only backup's .dump alone, the zip prepared live with its log and focus, a failed preparation and a 409, Restore's wording); `new-instance.test.tsx` (Start from, the picker and preview, `?backup=` with a missing repository, an old backup asking for the version, the body sent, the dialog after, a 409 under Backup); `instance-record.test.tsx` (Back up now…'s dialog, both choices, an error kept in it); `history.test.ts`, `status-pill.test.tsx`, `update-view.test.tsx`. The whole suite: 87 files, 546 tests passed (then 88 files with `lib/backups.test.ts`, its 2 tests passed). Lint 0 problems, `tsc` clean.
- **Browser:** `backups.spec.ts`: Back up now… through the dialog; Download gives the .dump (PGDMP), then Prepare → Preparing → View log to Ready and PLAY RECAP → the zip's link, a "PK" file with dump.sql, manifest.json and filestore/. New tests after History's: a database-only backup (marked on Backups and History, Files "–", Restore's wording, the .dump alone); New instance from this backup… (preselected, the version read-only, its repository at a commit, no Demo data) → shop-restored reaches Running, neutralized, with shop's admin login, then removed, so later projects see the instances they did. `storages.spec.ts`, `instance.spec.ts` and `production.spec.ts` follow "Back up now…" and the Download dialog. `helpers.ts` has `backUpNow()`.
- **M29's full browser suite**, from a fresh stack (`dc down -v`, then the AGENTS.md steps), with `ZILL_E2E_SCREENSHOTS=T-125`: **101 passed, 0 failed, 0 skipped, 33.7 min**, in one run.
- **One rerun, after the suite:** its New instance photo had the form's sticky footer over Server and Odoo version, so the test now shoots it in a 1440×1300 window. It also takes shop's path from `e2e/.auth` when run alone (the serial file's first test sets it otherwise). Run alone on the same stack, `--project=backups --no-deps -g "New instance from this backup"`: the first try failed at once, before creating anything, on that missing path (fixed as said); the second, **1 passed, 3.1 min**, shop-restored Running, neutralized and removed again.
- **Screenshots** (light and dark, 1440) in `test-results/T-125/`: `back-up-now-1440`, `download-1440` (the zip ready) and `new-instance-from-a-backup-1440`.
