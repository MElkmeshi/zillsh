---
id: T-124
title: A backup's choice and record, Odoo's zip to download, and a new instance from a backup
area: api
status: todo
depends_on: [T-123]
---

# T-124: A backup's choice and record, Odoo's zip to download, and a new instance from a backup

## Goal

[Decision 0015](../decisions/0015-backups-like-odoo.md), the API's and the engine's part, on T-123's playbooks. This task is api and engine together, as T-110 was: one agent owns both `apps/api/` and `apps/api/src/engine/`.

## Context

- Decision 0015, all of it, and T-123's Notes and the playbook contract it changed.
- `modules/backups/` (backups, storages, restore, download), `modules/instances/` (create, updates, settings, repositories, `copy`), `engine/processors/backup-jobs.ts`, `engine/jobs.ts`.
- `docs/architecture/domain-model.md`, `docs/api/README.md`.

## Deliverables

1. **The choice:** `POST …/instances/{id}/backups` takes `filestore` (default `true`). A backup records its kind of contents (full or database only); scheduled backups are full. `BackupDto` says which.
2. **The record:** each backup, when queued, keeps the instance's Odoo version, its repositories in order (repository, branch, last deployed commit), and its `odoo.conf` lines (encrypted, as the instance's) and `requirements.txt`. Older backups have none.
3. **Restore** of a database-only backup passes its kind to `instance_restore`; nothing else changes.
4. **Odoo's zip:**
   - `POST …/backups/{backupId}/export` queues a `backup_export` run, on the server decision 0015 point 5 names, and returns its `runId`. Asking again while one is queued or running returns that one; once built, nothing is queued.
   - `GET …/backups/{backupId}/download` also gives the zip's link once built (`null` before), and whether it is being built. A database-only backup has no zip: `export` answers 409.
   - The zip is deleted with its backup.
5. **A new instance from a backup:** `POST /teams/{teamId}/instances` takes `backupId`.
   - The Odoo version is the backup's (refused if the request names another). The new instance gets the backup's repositories at its commits (a repository removed from the team is left out and named in the response), its `odoo.conf` lines and `requirements.txt`.
   - Its create update has database `restore`; no admin password is made, so `adminPassword` is `null`. Neutralized unless `production`.
   - For a backup with no record (point 14 of the decision): the source instance's version, repositories at their deployed commits and settings if it still exists, else the request's `odooVersion` and no repositories.
   - A preview for the form: `GET …/backups/{backupId}/instance` gives what a new instance from it would get (version, repositories with which are missing, whether it has settings, full or database only).
   - Rules: those who may create instances, a backup of the team's own (another's is 404), a successful backup only.
6. **Docs:** `openapi.json` regenerated; the API's README and the domain model (a backup's contents and record, database `restore`) updated.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and the unit tests pass.
2. **The API e2e** passes once at the end, with tests of: the choice, the record, export's run and link (and 409 for database only), a new instance from a backup (with a missing repository, and from an old backup), roles and another team's 404.
3. **The engine's deploy spec** `backup-jobs.spec.ts`, with new cases run once: a database-only backup and restore; an export whose zip holds `dump.sql`, `filestore/` and `manifest.json`; a new instance from a full backup (neutralized) and one marked production (not neutralized), each answering `/web/login`.
4. `openapi.json` regenerated and committed.

## Out of scope

- The dashboard (T-125).
- Removing old zips to save space (decision 0015, point 6).

## Notes

**From T-123, for whoever takes T-124 (the coordinator, 2026-12-21):**

- Add `odoo.zip` to `BACKUP_FILES` in `apps/api/src/modules/backups/storage.ts`: S3's `deleteBackups` would otherwise leave the zip in the bucket, and the SFTP download route allows only `BACKUP_FILES`.
- Pass the backup's recorded kind as `zill_backup_filestore` to `instance_backup`, `instance_restore` and a deploy's `restore`.
- A deploy from a backup: `zill_database: restore`, `zill_upgrade: none`, `zill_mail_catcher: !production`, `zill_backup_key` and the storage's variables, and the repositories at the backup's commits.
- The playbook checks the backup's Odoo version only after building the code and venv: the API refuses a backup of another version up front.
- A failed deploy from a backup leaves the instance with no database: its retry is `restore` again, never `keep`.
- An export of a very large backup could pass the 60-minute playbook timeout.
