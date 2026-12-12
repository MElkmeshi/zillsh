---
id: T-089
title: Stop and Start, removal choices, database details and the log's history in the API and engine
area: api, engine
status: in_progress
depends_on: [T-088]
---

# T-089: Stop and Start, removal choices, database details and the log's history in the API and engine

## Goal

The API and engine behind M18:
- Stop and Start, with the status `stopped`
- removal that keeps what's asked, takes a final backup first or deletes the instance's backups
- the database's daily size readings and connection details
- the log's older lines, server-side search and download

## Context

- [Decision 0010](../decisions/0010-instance-tools.md): all of it, except point 1.
- **T-088's playbooks:** `instance_stop`, `instance_start`, and `instance_remove`'s `zill_keep_database` and `zill_keep_filestore`, in `docs/architecture/playbook-contract.md`.
- `apps/api/src/modules/instances/`: statuses, the restart endpoint and its rules, and removal.
- `apps/api/src/modules/devtools/devtools.service.ts`: `log()` runs `journalctl` over SSH.
- `apps/api/src/modules/backups/`: `storage.ts` deletes objects, and backups are taken by jobs.
- `apps/api/src/engine/`: `jobs.ts`, the processors and the metrics collection.
- **This task touches both areas,** api and engine, as T-084 did.

## Deliverables

1. **Stop and Start:**
   - **`POST …/instances/:id/stop` and `POST …/start`,** with the same roles as restart. Each queues a run (new jobs `instance.stop` and `instance.start`).
   - **The status `stopped`.** While stopped, these get a 409 with the code `stopped` and "Start the instance first": updates (pushes included, which are skipped with an Activity line), settings, restart and the web shell.
   - **What still works:** backups, restores, domain changes and removal.
   - **Domains runs** of a stopped instance tell the playbook to keep it stopped.
   - **Activity and events** for stopped, started and failed.
2. **Removal choices:** `DELETE …/instances/:id` takes a body of `{keepDatabase?, keepFilestore?, finalBackup?, deleteBackups?}`, all false by default.
   - **`finalBackup`:**
     - **First:** the removal queues a backup, waits for it, and stops with a plain failure if the backup fails. The instance then stays, as it was.
     - **Refusals:** a 400 when the team has no backup storage, or when combined with `deleteBackups`.
   - **`deleteBackups`:** after a successful removal, delete the instance's backups from storage, and their records.
   - **The kept names and path** from the result go into Activity and the removal's log.
   - **Defaults:** the dashboard defaults `finalBackup` on for Production. The API doesn't.
3. **The database details:** `GET …/instances/:id/database` returns:
   - `name`, `role`, `postgresVersion` (the server's facts), `host` (`local socket`) and `port` (5432)
   - `connectCommand` (`sudo -u zill_<id> psql zill_<id>`)
   - `sizes`: daily readings for the last 30 days, `{day, databaseBytes, filestoreBytes}`
4. **Daily readings:**
   - **A job once a day:** for each instance with a database, over SSH, run `pg_database_size` as the instance's role, and `du -sb` the filestore with `ionice` and `nice`.
   - **Stored in `instance_sizes`,** one row per instance per day, and kept for 90 days.
   - **A failed reading** is skipped and logged, never a notification.
5. **The log:** `GET …/log` gains:
   - **`before=<cursor>`:** 2000 lines before it, using journalctl's cursor. Each response returns its oldest line's cursor.
   - **`grep=<text>`:** server-side `journalctl --grep`, at most 200 characters, passed as an argument and never through a shell.
   - **A new `GET …/log/download?range=1h|24h|7d`:** streams `journalctl --since` as `text/plain`, with `Content-Disposition`, capped at 50 MB, with a final line saying it was cut.
   - **The same roles** as today's log.
6. **The contract:** `openapi.json`, `docs/api/README.md`, `domain-model.md` (the status `stopped`, InstanceSize), and the events doc.

## Acceptance criteria

1. **`tsc`, lint and unit tests pass,** covering:
   - the stopped rules
   - the removal choices' rules
   - the readings' 90-day rule
   - the log's query building, with no shell and the length limits
2. **API e2e specs, run once at the end:**
   - stop/start roles and 409s
   - the removal body's rules
   - the database endpoint
   - the log parameters' validation
3. **One deploy spec, once, on 24.04:**
   - deploy, stop (503 through Nginx), start
   - read the database details, with a reading taken
   - fetch older log lines and a download
   - remove with `keepDatabase`, `keepFilestore` and `finalBackup` (`s3` up): the backup exists, and the kept names are in Activity

   Rerun only what fails.

## Out of scope

- The dashboard (T-090).
- Logging in as a user (decision 0010, point 1).

## Notes
