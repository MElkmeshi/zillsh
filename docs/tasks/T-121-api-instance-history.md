---
id: T-121
title: An instance's history: its updates, backups and restores in one list
area: api
status: todo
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
