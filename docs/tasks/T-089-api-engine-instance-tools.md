---
id: T-089
title: Stop and Start, removal choices, database details and the log's history in the API and engine
area: api, engine
status: done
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

**Times (UTC):** started 2026-12-12 21:57, done 22:55: about one hour.

**Acceptance criteria:**

1. **Pass.** `tsc` and lint (oxlint, 0 warnings): clean. Unit specs, every one that needs no test server: 40 files, 237 tests, 25 s, at 22:24. Six new spec files: `stopped.spec.ts`, `removal.spec.ts`, `sizes.spec.ts` (the 90-day rule), `journal.spec.ts` (query building, no shell, the limits), `instance-stop-start.spec.ts` and `instance-remove.spec.ts`, plus a stopped case in `instance-restart.spec.ts`. After a later change to Start's status rule, its two spec files were rerun: 12 tests, pass.
2. **Pass after one fix.** Every API e2e spec, once, at 22:25: 18 files, 162 tests, 80 s; 4 failed, and the new `instance-tools.e2e-spec.ts` (7 tests: Stop and Start roles and 409s, the stopped rules, the skipped push, removal body rules, the database endpoint, log parameter validation) passed.
   - `destinations.e2e-spec` (2 tests) and `domains.e2e-spec` (1 test) undo migrations from the end and named DomainAlerts as the last one: updated for InstanceSizes.
   - `devtools.e2e-spec`'s caught-mail test needs Mailpit from a bootstrap, and the test server was fresh.
   - Rerun, those three files, at 22:53: 28 tests, pass, 8 s.
3. **Pass after one fix,** on 24.04 with `s3` up. The first run (22:27, 814 s) failed at its own check of the stopped unit: `systemctl is-enabled` as the management user, who has no bus on the test server, printed nothing. Up to there it had passed the deploy, Stop, the `stopped` status and the 503 through Nginx. Fixed with `sudo`, the test server recreated (the failed run's instance was on it), rerun at 22:41: pass, 715 s. Steps: bootstrap 167 s, deploy 526 s, Stop 4 s, Start 5 s, size reading under 1 s, download under 1 s, removal with its final backup 8 s. The backup's two objects are in the store, the database and filestore were kept under the names the playbook reported, and `instance.removed` names both.

**What the dashboard (T-090) uses:**

- **Endpoints** (under `/teams/:teamId/instances/:id`):
  - `POST …/stop`, `POST …/start`: 202 `{runId}`, owners and admins (production included), 403 for developers.
  - `DELETE …`: body `{confirmName?, keepDatabase?, keepFilestore?, finalBackup?, deleteBackups?}`, 202 `{runId, backupId}` (`backupId` null without a final backup).
  - `GET …/database`: `{name, role, postgresVersion, host: "local socket", port: 5432, connectCommand, sizes: [{day, databaseBytes, filestoreBytes}]}`, every role, 30 days oldest first, empty before the first reading.
  - `GET …/log?lines=&before=&grep=`: `{lines, cursor}`; `cursor` null when nothing older is left. `before` must be URL-encoded.
  - `GET …/log/download?range=1h|24h|7d`: `text/plain`, `attachment; filename="<name>-<range>.log"`.
- **Status:** `stopped`, also a filter value of `GET /instances?status=`.
- **409 codes:** `stopped` ("Start the instance first") on Update now, copy, Production switch, repository branch/order/detach, settings save, restart, web shell; on Stop of a stopped instance the message is "This instance is stopped already". Stop and Start also give `busy`, `no_database`, `removing`, `server_not_ready` as Restart does. Removal: `no_database` with `finalBackup` on an instance without a database.
- **400s on removal:** `finalBackup` with `deleteBackups`; `finalBackup` without the team's backup storage.
- **Activity kinds:** `instance.stopped`, `instance.stop_failed`, `instance.started`, `instance.start_failed` (all toasted; messages "Stop of shop succeeded/failed", "Start of shop succeeded/failed"); `update.skipped` (not toasted; "Push to acme/addons (abc1234) skipped: shop is stopped"). `instance.removed` names what was kept and deleted; `instance.removal_failed` "Removal of shop stopped: its final backup failed. It stays as it was"; `backup.queued` "Final backup of shop queued, before its removal".
- **Events:** `changed` `instance` when Stop or Start is queued and when its run ends; `changed` `backup` for each backup a removal deleted.

**Decisions (the safest choice that fits decision 0010):**

- **One run slot for restart, Stop and Start:** they share `restart_run_id`, so each counts as running on the instance and blocks the others, saves, restores and domains runs (`busy`).
- **Status during Stop and Start** stays as it was until the run ends, as for a restart. A failed Stop leaves the status. A failed Start of a stopped instance makes it `running` (instance_start re-enables Odoo before it waits, so it is no longer stopped); an unreachable server leaves it `stopped`; a failed Start of an instance that wasn't stopped leaves its status.
- **Start is allowed on any instance with a database** (not only a stopped one): the playbook doesn't restart a running Odoo, so it is a harmless "make sure it runs".
- **The final backup** is stored by the API with the removal, as a `manual` backup with its own queued run and no job; the removal's job runs it first, in its own turn on the server, so nothing can come between them. If it fails, the instance goes back to its status before (carried in the job as `statusBefore`). Its failure raises the usual `backup_failed` notification, and no `removal_failed` one.
- **`finalBackup` on an instance without a database** is 409 `no_database` (the task names only the two 400s).
- **Backups of a stopped instance** are allowed, by hand and by the schedule, and a restore of a stopped instance leaves it `stopped`, as instance_restore does.
- **Engine defence:** an update, settings run or restart that reaches a stopped instance anyway is skipped, its run failed with "Zillsh: the instance is stopped, so … did not run."
- **`grep` is a regular expression** (journalctl's PCRE2, smart case), as `--grep` is; an invalid one is 400 with journalctl's message. Not escaped into plain text.
- **The download cut** keeps the oldest 50 MB (journalctl prints oldest first); the last line says so and suggests a shorter range.
- **`deleteBackups`** deletes the files first, then the rows, before the instance row goes; a storage refusal keeps both and is named in the log and Activity, and doesn't fail the removal. `deleteBackups` in `storage.ts` now sends at most 1000 objects a request and throws when S3 reports per-object errors (it ignored them before).
- **Size readings** run one instance after another, all servers, in one daily job; `du` gets 15 minutes. A missing filestore reads 0.

**Follow-ups:**

- **The first size reading** comes with the daily job, so a new instance's chart is empty for up to a day. A reading after each successful update would fill it sooner.
- **The download's headers** go out before SSH connects: a server that can't be reached gives a 200 file with only the "stopped" line, not a 503.
- **`--grep` on a very large journal** can pass the 30 s SSH timeout and answer 503.
- **`destinations.e2e-spec` and `domains.e2e-spec`** count migrations from the end; each new migration has to update them (done here for InstanceSizes).

**Rule slips:** early on I ran read-only commands on the host besides `git` (`date -u`, `tail`, `cat`, `head`, `sed -n`) to read files and the time. No repository file was changed by them.
