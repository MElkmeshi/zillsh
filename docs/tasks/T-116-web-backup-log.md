---
id: T-116
title: A backup's log
area: web
status: todo
depends_on: []
---

# T-116: A backup's log

## Goal

The owner, 2026-12-14, on their own install: two manual backups show "Failed" on the instance's Backups tab, and nothing says why. "We need to see backup logs also."

A backup is an engine run with a log, like a deploy. The dashboard just doesn't open it from the Backups tab. This task makes **each backup's log one click away**:

- A row on the instance's Backups tab opens its run's log, the way a server folder's log opens on Settings → Backup storage.
- The log is live while the backup runs.
- For a failed backup, the log's end, with the error, is in view when it opens.

## Context

- **The API already has it:**
  - `BackupDto.runId` (`GET /teams/{teamId}/instances/{instanceId}/backups`).
  - The run with its log: `GET /teams/{teamId}/servers/{serverId}/runs/{runId}`.
  - The instance page knows its server.
- **The dashboard:**
  - `components/instance-backups.tsx` is the Backups tab.
  - `hooks/use-run-log.ts` (`useRunLog`) reads a run's log, and polls until it is done.
  - `components/backup-storages.tsx` already opens a run's log this way, as do `components/instance-domains.tsx` and `components/settings-file.tsx`. Reuse the same pattern and log view.
- **Restores** are runs too. If the tab lists them with a `runId`, they open the same way.
- **apps/web/AGENTS.md:** the layout kit, tables (a row opens its detail), and the log view.

## Deliverables

1. A backup's row, or a "Log" action on it, opens its run's log on the Backups tab. A failed backup opens at the error.
2. A row with no run (`runId` null) offers no log.
3. Vitest: a failed backup opens its log at the error; no run means no log.
4. A browser test: a backup whose storage refuses it fails, its log opens, and the log names the reason.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and vitest pass.
2. **The backups browser specs** pass. The full suite runs at the end of the milestone this task belongs to.
3. **Screenshots** in `test-results/T-116/`, light and dark at 1440: a failed backup's log open.

## Out of scope

- The team-wide backups list: `BackupDto` has no server for its run.
- Any change to the API.

## Notes
