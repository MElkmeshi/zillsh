---
id: T-094
title: Several backup storages in the dashboard
area: web
status: in_progress
depends_on: [T-093]
---

# T-094: Several backup storages in the dashboard

## Goal

M19 as the owner sees it:
- a list of storages in Settings, of three kinds, with one default
- each instance's storage
- backups that show where they are

## Context

- [Decision 0011](../decisions/0011-backup-storages.md).
- **T-093's endpoints,** in `docs/api/openapi.json`. Regenerate the client types.
- **What T-093 found, for the dashboard:**
  - **The old endpoints are gone:** `GET` and `PUT …/backup-storage`. Until this task lands, today's Settings page answers 404.
  - **A storage's `status`** is `untested`, `setting_up`, `ready`, `failed` or `removing`, and only `ready` takes backups.
    - A server folder is `setting_up` while its `backup_folder` run goes: follow its `runId`, and the live event `changed` of kind `backup_storage`.
    - An SFTP storage records its host key at its first successful `POST …/test`.
  - **A removal's 409s carry a `code`:**
    - `busy`
    - `picked`, with `instances`
    - `default`
    - `has_backups`, with `backups`

    The dialog shows them.
  - **Downloads:** when `DownloadDto.streamed` is true, `database` and `filestore` are API paths (`…/backups/:id/files/:file`). Fetch them through the dashboard's `/api` with the session cookie, rather than as links to the storage.
  - **New fields:**
    - `BackupDto.storageId` and `storageName`
    - `InstanceDetailDto.backupStorageId`, null when the instance follows the default
    - `lastBackup.storage`, now the storage's name
  - **A deploy spec to run with this task's suite:** `instance-tools.spec.ts`. T-093 changed its setup to `POST /backup-storages` but didn't run it.
- **The M15 kit and its rules:** [decision 0007](../decisions/0007-compact-dashboard.md).
- **Today's Settings page** for the team's backup storage, under `settings/backup-storage/`.

## Deliverables

1. **Settings, Backup storages:**
   - **The list:** a row per storage with its name, kind, where it is, its retention and its backup count. The default is marked.
   - **Add storage:** a dialog with the kind first, then its fields:
     - **S3:** as today.
     - **SFTP:** host, port, user, path, and a key or a password. With a key, the public key to copy comes right after saving.
     - **A folder on a server:** the server and the folder.
   - **Test connection.**
   - **The row menu:** Make default, Edit, and Remove, which follows decision 0011's point 9 with "Delete its N backups too".
2. **The instance's Settings:** a storage picker, "Default (<name>)" or a storage.
3. **The Backups tab and the team's backups list:** each backup shows its storage's name.
4. **The removal dialog's final backup** names the storage it goes to.

## Acceptance criteria

1. **`tsc`, lint and unit tests pass.**
2. **New browser tests:**
   - add a server folder storage, and test it
   - make it the default, then back
   - an instance picks it, and a backup lands there
   - remove a storage with and without its backups

   Run them once, then the touched projects once, then **the full browser suite once,** as M19's single full run. Rerun only what fails.
3. **Screenshots** in `test-results/T-094/`, at 1440 and 768 wide, light and dark:
   - the storages list
   - the add dialog for each kind
   - an instance's storage picker

## Out of scope

- The API and the playbooks.

## Notes
