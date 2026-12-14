---
id: T-093
title: Several backup storages in the API and engine
area: api, engine
status: in_progress
depends_on: [T-092]
---

# T-093: Several backup storages in the API and engine

## Goal

A team has several backup storages of three kinds, with one default. Each instance backs up to the storage it follows or picks, and each backup remembers its storage.

## Context

- [Decision 0011](../decisions/0011-backup-storages.md): all of it.
- **T-092's playbooks:** `zill_storage_kind`, the `zill_sftp_*` variables and `backup_folder`, in `docs/architecture/playbook-contract.md`.
- **What T-092 found, for the engine:**
  - pass `zill_sftp_port` as a number, and `zill_sftp_host_key` as `<type> <key>`
  - take a server folder's `zill_sftp_path` from `backup_folder`'s result `path` (`/backups`)
  - every instance's server reaches the folder's server on its SSH port: a firewall that admits only the control plane blocks those backups, so the failure message should say so
- **T-091:** rclone 1.76.0 is in the API and dev images.
- `apps/api/src/modules/backups/`:
  - `entities.ts`: `backup_storages`, keyed by team
  - `storage.ts`: the AWS SDK's prune, delete and presign
  - the controller's `GET` and `PUT …/backup-storage`
- `apps/api/src/engine/`: the backup, restore and schedule jobs, and the removal's final backup (T-089).
- **This task touches both areas,** api and engine, as T-089 did.

## Deliverables

1. **The migration:**
   - **`backup_storages`** gets its own id, a `name`, a `kind` (`s3`, `sftp` or `server_folder`) and `is_default`, with at most one default per team, enforced by the database.
   - **The kind's fields:**
     - for `s3`, today's columns
     - for `sftp`, host, port, user, path, host key, and an encrypted key or password
     - for `server_folder`, the server and the folder
   - **`instances.backup_storage_id`** is null when the instance follows the default.
   - **`backups.storage_id`.**
   - **Today's storage** becomes "Backups", the default, followed by every instance. Every existing backup points to it.
   - **The down migration** works.
2. **Endpoints** under `/teams/:teamId/backup-storages`:
   - `GET`, `POST`, `PATCH /:id` (name, fields, retention, `isDefault`), and `DELETE /:id` with `{deleteBackups?}`, following decision 0011's point 9 and its 409s
   - `POST /:id/test`, which checks the connection and records the host key on first use
   - `GET /:id/public-key`
   - **Owners and admins** change storages. Every role reads them.
   - **Secrets are never returned.**
   - **The old `GET` and `PUT …/backup-storage`** are removed. The dashboard moves in T-094.
3. **SFTP keys:** an ed25519 key is generated when an SFTP storage or a server folder is added, and stored encrypted. A password may be set instead, for `sftp` only.
4. **A server folder:**
   - **Adding one** queues `backup_folder` present on its server, and the storage is usable once that run succeeds.
   - **Removing one** queues it absent.
   - **The server must be ready.** Removing the server is refused while a server folder storage lives on it.
5. **The instance's storage:**
   - `PATCH …/instances/:id` takes `{backupStorageId: id|null}`.
   - Backups, scheduled, manual and the removal's final one, go to the instance's storage.
   - **Restores** read from the backup's own storage.
6. **Retention and deletion work per storage.**
   - **S3** keeps the AWS SDK code.
   - **SFTP and server folders** use rclone, with a config written to a 0600 file in a temporary folder that's removed after. Secrets never go on a command line.
   - **The download of an SFTP backup** streams through the API, as T-089's log download does.
7. **The contract:** `openapi.json`, `docs/api/README.md` and `domain-model.md` (BackupStorage, its kinds, the default).

## Acceptance criteria

1. **`tsc`, lint and unit tests pass,** covering the default rules, the removal rules, the rclone config, with no secret on a command line, and the migration of one storage.
2. **API e2e specs, run once at the end:**
   - storages CRUD with roles and 409s
   - the default's rules
   - an instance picking a storage
   - the migration from one storage
3. **One deploy spec, once, on 24.04:**
   - a server folder on the test server
   - an instance picking it
   - a backup over SFTP, then a restore from it
   - pruning there
   - the default still on S3 (`s3` up), with an old backup still restorable

   Rerun only what fails.

## Out of scope

- The dashboard (T-094).
- A second copy of each backup (decision 0011, point 7).

## Notes
