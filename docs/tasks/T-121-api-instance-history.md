---
id: T-121
title: An instance's history: its updates, backups and restores in one list
area: api
status: done
depends_on: [T-116]
---

# T-121: An instance's history: its updates, backups and restores in one list

## Goal

The owner, 2026-12-19, while T-116 was under way: "make sure the backup tasks show in the Updates tab also." Asked how, the owner chose **one list, renamed History**: an instance's updates, backups and restores together, newest first, each opening its log. "Update" keeps its meaning (a pull-and-restart), so the tab, not the word, changes.

This task gives the dashboard that list. T-122 turns the Updates tab into History.

## Context

- **Updates today:** `GET /teams/{teamId}/instances/{instanceId}/updates` (paginated 25, search and filters on the server) and each update's page. Unchanged by this task: the update's own page, the Overview and the notifications keep using them.
- **Backups:** `GET …/instances/{instanceId}/backups`, each with `runId`.
- **Restores** leave only an `instance_restore` run and a `restore.queued` activity entry (`modules/backups/backups.service.ts`). A run has a server but no instance (`modules/servers/entities.ts`, `Run`), so today nothing lists an instance's restores.
- **Runs** are read through `GET /teams/{teamId}/servers/{serverId}/runs/{runId}`, which the dashboard already uses for a run's log.
- `docs/architecture/domain-model.md`: Update, Backup, Run.

## Deliverables

1. **The list:** `GET /teams/{teamId}/instances/{instanceId}/history`, 25 a page (`?page=`), newest first, with `?kind=` (`update`, `backup`, `restore`) and `?status=` filters and the Updates list's search, all on the server. Each item has:
   - `kind`, the record's `id`, its `runId` and the `serverId` the run is on, `status`, created, started and finished times, and who queued it;
   - **an update:** its trigger and what it deployed (as the Updates list gives it);
   - **a backup:** manual or scheduled, its storage's name, its sizes;
   - **a restore:** the backup it restored (its id, time and storage's name).
2. **Restores are recorded with their instance and backup,** so the list can show them. How is your call (a small `restores` table beside updates and backups, or columns on `runs`); say why in Notes. Restores from before this task show only if they can be found reliably (from activity, say); otherwise not, and Notes say so.
3. Same rules as every endpoint: the team's own instance only (another team's is a 404), the roles that may see the Updates list today.
4. `docs/api/openapi.json` regenerated; `docs/api/README.md` and the domain model (a **History** term: an instance's updates, backups and restores, newest first) updated.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and the unit tests pass.
2. **The API e2e** passes, run once at the end, with a test of the list: the three kinds in order, the filters, paging, another team's 404.
3. `openapi.json` is regenerated and committed.

## Out of scope

- The dashboard (T-122).
- Other instance runs (settings, domains, stop and start): only updates, backups and restores, as the owner chose.

## Notes

Done 2026-12-19 by the api agent, on `api/T-121-instance-history`.

**The endpoint (for T-122):** `GET /teams/{teamId}/instances/{instanceId}/history`, for every role (as the Updates list; another team's instance or an unknown id is 404). Paged like every list: `?limit=` (25 by default, at most 100), `&offset=`, `&q=`, and `X-Total-Count`. The task's "`?page=`" is this, the API's one way of paging, which the dashboard's `DataList` already speaks. Filters: `kind` (`update`, `backup`, `restore`) and `status` (`queued`, `running`, `success`, `failed`). `q` searches an update's deployed repositories (name, branch, commit, message, as the Updates list), a backup's storage name, and a restore's backup: its storage's and its instance's names. Newest first, by `createdAt` then `id`.

Each item (`HistoryItemDto` in `openapi.json`):

- `kind`, `id` (the update's, backup's or restore's), `status`, `createdAt`, `startedAt`, `finishedAt`, `actor` (`{id, name}`: who queued it; null for pushes, the schedule and removed members);
- `runId`, `serverId`: the run, whose log is `GET /teams/{teamId}/servers/{serverId}/runs/{runId}?logOffset=`. Null only for a backup whose run is gone;
- `update`: an update, exactly as the Updates list gives it (`UpdateDto`: trigger, repositories, `currentStep`…); open its own page by `id`. Null for the others;
- `backup`: a backup, exactly as the Backups list gives it (`BackupDto`: `kind` manual or scheduled, `storageName`, sizes). Null for the others;
- `restoredBackup`: a restore's backup, as a `BackupDto` (`id`, `createdAt`, `storageName`, and `name`, the instance it is a backup of, which differs from this instance when another's backup was restored). **Null once that backup is deleted**: the restore stays, and the dashboard says its backup is gone. Null for the others.

**Paging:** one `UNION ALL` of the instance's updates (with their runs), backups (with their storages) and restores (with their runs, backups and storages), each branch giving kind, id, run, server, status, times, creator and the text `q` reads. Filters and `q` apply to the union; the page is `ORDER BY created_at DESC, id DESC LIMIT/OFFSET` and the count a `count(*)` over the same filtered union, both in Postgres, so every page and the total are right. Then the page's updates (with their runs) and backups (for `backup` and `restoredBackup`) are read by id, at most 25 of each, and shaped by the Updates and Backups lists' own mappers (`toBackup` is now exported from `backups.service.ts`).

**Restores are recorded** in a new small `restores` table (entity `Restore` in `modules/backups/entities.ts`, migration `Restores1797708666675`): instance (`ON DELETE CASCADE`, so it goes with the instance, as its updates do), backup (`ON DELETE SET NULL`, so the restore outlives its backup), run (`ON DELETE CASCADE`, as an update's), created by (`SET NULL`), created at; indexed on (instance, created at). `POST /backups/:backupId/restore` inserts it in the same transaction as its run. A table rather than columns on `runs`: updates and backups are each a record with a run, so a restore as one more keeps the three branches of the union alike, and `runs` stays the generic playbook log without instance or backup columns that only one playbook would fill. No engine change: the job payload is unchanged.

**Older restores** don't show. Nothing recorded which backup they restored: `restore.queued` activity has the instance, server, actor and time but neither the run nor the backup, and the backup id was only in the BullMQ job, which the queue keeps only among its latest 1000 completed (5000 failed) jobs. Matching runs to activity by server and time would be a guess, and the backup would still be unknown, so there is no backfill. Their runs stay in the server's runs, and Activity keeps `restore.*` for 90 days.

**Also:** the specs that undo the newest migrations (`backup-storages`, `destinations` twice, `domains`) now undo `Restores` too. `docs/api/README.md` (the lists table, the filters, an Instances row and a History paragraph) and the domain model (**History** and **Restore** terms, the Restore entity, the diagram, the roles table) are updated. `GET …/updates` and an update's page are unchanged.

**Checks:** lint (0 warnings), `tsc`, `nest build`; the full API suite once, with `testserver` and `s3` up: 92 files passed, 1 skipped (`server-create-cloud.spec.ts`, which runs only with `cloudserver` up), 614 tests passed, 2 skipped, 1752 s. `test/history.e2e-spec.ts` (6 tests): the three kinds in order with their fields, a restore's run and log, the filters and `q`, paging with the count, a restore whose backup was deleted, another team's 404, and restores going with their instance. `openapi.json` regenerated.

**Not done, possible follow-up:** a queued restore still doesn't count as "something runs on the instance" for settings saves, restarts and domain changes (`runsOn`), as before this task; now that restores have a table, it could.
