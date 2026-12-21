---
id: T-124
title: A backup's choice and record, Odoo's zip to download, and a new instance from a backup
area: api
status: done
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

**From T-124, for T-125 (the dashboard):**

Every path is under `/teams/:teamId`; `openapi.json` has every field.

- **Back up now** — `POST /instances/:id/backups` `{"filestore": false}` (owners, admins; `true` when left out). The 202 and every backup in the lists now carry `filestore` (`false`: database only) and `odooVersion` (`"17.0"`, null for an old backup without one). Show "Database only" where `filestore` is false; `filestoreBytes` is null for those.
- **Download** — `GET /backups/:id/download` adds `zip` (link or null), `zipBytes`, `zipRunId`, `zipServerId`, `zipBuilding`. `filestore` is null for a database-only backup. Example after an export: `{"database":"https://…/database.dump?…","filestore":"https://…/filestore.tar.gz?…","zip":"https://…/odoo.zip?…","zipBytes":48213,"zipRunId":"5b0c…","zipServerId":"8e1f…","zipBuilding":false,"expiresInSeconds":900,"streamed":false}`. For SFTP and server folders the links are `/teams/:teamId/backups/:id/files/odoo.zip` etc., fetched with the session.
- **Odoo's zip** — `POST /backups/:id/export` (owners, admins): 202 `{"runId":"…","built":false}` while it is to be built (the same run while queued or running), 200 `{"runId":"…","built":true}` once built. Follow `zipRunId`'s run as any run (`GET /servers/:serverId/runs/:runId`, `zipServerId`); `changed backup` is sent when it is queued and when it ends, then `GET …/download` gives `zip`. 409 for a database-only backup (show "download its .dump"), an unfinished one, a storage not ready, no ready server.
- **New instance from a backup** — preview `GET /backups/:id/instance` (owners, admins): `{"backupId":"…","odooVersion":"17.0","filestore":true,"recorded":true,"repositories":[{"name":"acme/addons","url":"git@github.com:acme/addons.git","kind":"addons","branch":"main","commit":"c0ffee…","missing":false}],"settings":true}`. `recorded` false: an old backup, filled from its instance today (or empty when that is removed, `odooVersion` null: then the form must ask for a version). `missing` true: that repository will be left out. Create with `POST /instances` `{"name","serverId","backupId","production"?,"domain"?,"odooVersion"?}`; no `language`, `country`, `demo` (400). 201 `{instance, update, adminPassword: null, missingRepositories: [{name,url,kind,branch,commit,missing:true}]}`; `update.database` is `"restore"` and `update.backupId` the backup. Show that the users and passwords are the backup's, and that it is neutralized unless Production is on.
- **Retry** — a failed creation from a backup: `POST /instances/:id/updates` restores the same backup again (`database: "restore"`); 409 "The backup this instance starts from was deleted…" once it is gone.

**How it works:**

- **The record** is written by `recordOf` (`apps/api/src/modules/backups/record.ts`) inside the transaction that queues a backup (Back up now, the schedule and a removal's final backup): Odoo version, the current update's deployed repositories joined to the attached rows (URL, kind; a repository detached since is left out), the applied odoo.conf version's ciphertext copied as is (never decrypted; column `odoo_conf` is `select: false`), and requirements.txt. Columns on `backups`: `filestore`, `odoo_version`, `repositories` (jsonb), `odoo_conf`, `requirements`, `zip_bytes`, `export_run_id`; `updates.backup_id`. Migration `BackupsLikeOdoo1797879184704`; it fills `odoo_version` of old successful backups from their run's result.
- **The export** is a `backup.export` job (`BackupExport` in `apps/api/src/engine/processors/backup-jobs.ts`) running `backup_export` with `zill_backup_key` and the storage's variables; on success it stores `zip_bytes`. The backup is row-locked while queueing, so two clicks give one run. `odoo.zip` is in `BACKUP_FILES`, so S3 deletion and the SFTP route know it.
- **Create from a backup** (`InstancesService.create` → `fromBackup`, `bringFromBackup`): the plan (`planOf`) resolves each recorded repository by its id among the team's repositories, else by the same URL anywhere in the team, copying that repository's deploy key ciphertext (already on the git host); an HTTPS one with no source gets a new key; an SSH one with none is missing. Each new repository's `target` is the recorded commit and the update has `toHeads: false`, so `instance_deploy` checks out those commits. Settings go in as `applied` versions. The update is `trigger: create`, `database: restore`, `upgrade: none`, with `backupId`; the job adds `zill_backup_key`, `zill_backup_filestore` and the storage's variables; `zill_mail_catcher` (not production) neutralizes. The version is checked in the API before anything is stored.

**What older backups do:** no record. `GET …/instance` and a creation use their instance's version, repositories and settings as they are now, if that instance still exists; else none, and the request must give `odooVersion`. Their `odooVersion` in lists comes from their run's result (null if their run never reported one). They are all full backups.

**Open:**

- An export of a very large backup can pass the playbooks' 60-minute timeout (as T-123 said); nothing splits it.
- Removing a backup storage checks for backups and the storage's own runs queued or running, not for an export or a creation from one of its backups that is running: removing it then would fail those runs.
- An S3 zip link downloads as `odoo.zip` (no `Content-Disposition` naming the instance and time), unlike the SFTP route's attachment name.
