---
id: T-116
title: A backup's log
area: web
status: done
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

**Done 2026-12-19 (web agent).** No API change.

What was built:

- **A row opens its backup's log** on the Backups tab, for every role (the run endpoint is open to all members). A click anywhere on the row, or its Time cell, which is a button named "Log of the backup of <time>" for the keyboard. A backup with `runId` null has no button and its row opens nothing.
- **`RunLogDialog`** (`components/run-log-dialog.tsx`), reusable as the coordinator asked, for T-122's History: it takes the team and `{ serverId, runId, title, description?, words? }`, nothing Backups-specific. It shows the run's status (the backup's words: Backing up, Failed…) beside the title, the log followed live through `useRunLog` until the run ends, and keeps showing the last run while it fades out.
- **Opens at the error:** `failureStart(log)` in `lib/run-failure.ts` finds the line of the task that failed (the last fatal not followed by `...ignoring`), else the fatal line, else Zillsh's last line of its own. `LogPanel` takes `start` and opens with that line at its top, once per value, instead of following the end; when what follows it fits, the browser stops at the end, so the whole failure shows. It measures with `offsetTop` (the panel is `relative` now), which the dialog's opening zoom doesn't distort. `useRunLog` now also returns the run's `status`.
- **Kit:** `DataList`'s `rowOpen` and `ClickableRow`'s `onOpen`, for a row whose detail is a dialog. Its first cell is a button with the link's look and the same green focus ring. A click elsewhere on the row first focuses that button, so the dialog gives focus back there when it closes (checked in Vitest and in the browser).
- The dialog is `sm:max-w-4xl`, its panel up to `min(65vh, 42rem)`: at 1440×900 the failed task, `[ERROR]`, the fatal line, PLAY RECAP and Zillsh's hint all fit (see the screenshots). Its title wraps on a phone.

Choices:

- Row click rather than a "Log" item in the "⋯": the owner wanted the log one click away, and the list rule is that a row opens its detail. The ⋯ keeps only Download and Restore….
- Restores aren't listed on the tab, so nothing changed for them (left to T-122).

Tests:

- **Vitest:** new tests in `run-failure.test.ts`, `kit/data-list.test.tsx` and `backups-list.test.tsx` cover these cases:
  - a failed backup opens at the error, from the run on the instance's server;
  - a running one follows live, asking again from the log's offset;
  - a backup without a run opens nothing;
  - the dialog opens from the keyboard, and Escape gives focus back.
  The whole suite: 86 files, 525 tests passed.
- **Browser:** a new test in `e2e/storages.spec.ts`.
  - It moves the folder's `backups` directory aside on the test server (put back in a `finally`), so the backup fails with "Could not reach SFTP storage zillsh-backup@127.0.0.1:22: zillsh-backup can't write to /backups".
  - It opens the log while the backup runs and follows it to Failed.
  - Then from the keyboard it reopens the log and checks the failed task's line is scrolled into view, past the log's top. Escape gives focus back.
  - With `ZILL_E2E_SCREENSHOTS` set, it photographs that log in light and dark at 1440.
  - `e2e/backups.spec.ts`'s developer test also opens a backup's log.
  - The spec's last test removes the folder with its backups, the failed one included, so later projects see shop's backups as before.
  - The run: `--project storages` with its dependencies, on a fresh stack, `ZILL_E2E_SCREENSHOTS=T-116`: 54 passed (21.7 min).

Left for later: the failed backup adds a "Backup of shop failed" notification and Activity entry to Ops. No later project checks for their absence, as far as I read, but the full suite (`layout`, `overview`, `screenshots`) wasn't run here. It runs at the end of the milestone.
