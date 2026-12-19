---
id: T-122
title: The Updates tab becomes History
area: web
status: done
depends_on: [T-116, T-121]
---

# T-122: The Updates tab becomes History

## Goal

The owner, 2026-12-19: backups should show where updates do. The owner chose **one list, renamed History**: an instance's updates, backups and restores together, newest first, each opening its log. T-121 gives the API's list; this task shows it.

## Context

- **T-121:** `GET …/instances/{instanceId}/history` in `docs/api/openapi.json`; its Notes.
- **T-116:** a backup's log on the Backups tab: reuse its log view for backup and restore rows here.
- **The Updates tab today:** `components/updates-list.tsx`, `update-view.tsx` (one update, its commits and log), the instance's tabs in `instance-record.tsx`, and every link to the tab (the Overview, ⌘K, notifications).
- `apps/web/AGENTS.md`: lists, record tabs, statuses, ⌘K and shortcuts, the Playwright project order.

## Deliverables

1. **The tab is "History",** at `…/instances/{id}/history`, in the Updates tab's place. The old `…/updates` address goes there. An update's own page keeps its address and its back link says History.
2. **The list:** one `DataList`, newest first, with the toolbar's search and filters for kind and status: when, what (Update, Backup or Restore, each with its glyph), its details (an update's trigger and commits; a backup's kind and storage; a restore's backup), status and how long it took.
3. **A row opens:**
   - an update: its page, as today;
   - a backup or a restore: its run's log, as T-116 opens a backup's, at the error when it failed, live while it runs.
4. **Every link and word** that named the Updates tab now names History: ⌘K, the Overview, notifications' links.
5. **Tests:**
   - Vitest: the three kinds' rows, the filters, what a row opens.
   - The browser specs that used the Updates tab use History; one checks a backup and a restore appear there and open their logs.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and vitest pass.
2. **M28's full browser suite** runs once at the end, from a fresh stack. Record the result in Notes.
3. **Screenshots** in `test-results/T-122/`, light and dark at 1440: History with the three kinds, and a backup's log opened from it.

## Out of scope

- The API (T-121).

## Notes

Done 2026-12-19 by the web agent, on `web/T-122-history-tab`. No API change: `schema.d.ts` regenerated from T-121's `openapi.json`.

**What was built:**

- **The History tab** (`…/instances/{id}/history`), in the Updates tab's place. `history/page.tsx` renders `instance-history.tsx` (server), which reads `GET …/history` with the page's `?page=`, `?q=`, `?kind=` and `?status=`. `lib/history.ts`'s `historyRows()` turns the items into rows, words included, so the server's HTML and the browser's first render agree. `history-list.tsx` (client) shows them as one `DataList` under a `ListToolbar`: the search, then Kind (All kinds, Updates, Backups, Restores) and Status (All statuses, Queued, In progress, Succeeded, Failed: a run's words, the same for the three kinds).
- **Columns:** When ("2 h ago", the exact moment on hover), What (each kind a lucide glyph and its word: Update ↻, Backup, Restore; never color alone), Details, Status (the kit's `StatusPill`, in each kind's words: Updating, Backing up, Restoring), Took. Details: an update's trigger, then its short commit and message (as the Updates list had them); a backup's kind and storage ("Manual backup to Backups"); a restore's backup ("From the backup of Dec 19, 2026, 8:42 PM UTC, in Backups", or "From prod's backup of …" when another instance's backup was restored). A restore whose backup was deleted says "Its backup has been deleted since".
- **A row opens:** an update, its page (`rowHref`), as before. A backup or a restore opens its run's log in T-116's `RunLogDialog` (`rowOpen`). The dialog is titled "Log of the backup of <moment>" or "Log of the restore of <moment>", with a description such as "Manual backup to Backups, run on build-server." It follows the log live while it runs and opens at the error when the run failed. The first cell is a button, so Enter opens it, and focus comes back to it when the log closes. A backup whose run is gone opens nothing.
- **An update's page keeps its address**, `…/updates/{id}`, and belongs to the History tab: `RecordTab` takes `also`, other URLs whose pages are that tab's (kit, tested). Its Update card has a "Back to History" link. Its not-found page links to History.
- **The old `…/updates` address redirects** (307) to `…/history`, in `next.config.ts` beside T-043's redirects, so it works before any page renders. An update's own page is not redirected.
- **Words and links:** the instance Overview's "Last update" panel links to History, named "History" (it said "All updates"). ⌘K had no entry naming the Updates tab, so nothing changed there. Notifications' links come from the API: they go to an update's page (unchanged address) or to Backups, never to the old tab. `updates-list.tsx` and `instance-updates.tsx` are gone. `statusWords.restore` is new in the kit. The Backups tab stays as it was (Download, Restore…).

**Choices:**

- The Upgrade column is gone from the list: the task names an update's trigger and commits, and a row stays one line. The update's page still shows the upgrade.
- The list shows no "By" column. T-121 gives `actor`, but the task doesn't list it; it's a small addition if wanted.
- Status filter: one set of words for three kinds, taken from the run's words ("In progress") rather than one kind's ("Updating").

**Tests:**

- **Vitest:**
  - `lib/history.test.ts`: the three kinds' rows, a backup without a run, another instance's backup, and a deleted backup.
  - `history-list.test.tsx`, 7 tests: the columns and three kinds with their glyphs and status words; an update opens its page and a backup or a restore its log; a failed backup's log opens at the error; a running restore's log follows live, in a restore's words, and Escape gives focus back; a backup without a run opens nothing; the Kind and Status filters go through the URL; the empty states.
  - Also updated: `record-tabs.test.tsx` (`also`), `instance-record.test.tsx` (the tabs) and `update-view.test.tsx` (the back link).
  - The whole suite: 87 files, 534 tests passed. Lint 0 problems, `tsc` clean.
- **Browser:**
  - The specs that used the Updates tab use History: `instances.spec.ts` (creation, the three updates), `production.spec.ts` (`history?kind=update` for the newest update) and `instance.spec.ts`. `instance.spec.ts` also checks the tabs, that the old `…/updates` address lands on History, the Overview's History link, and an update's page under the History tab. `e2e/pages.ts` takes its update from `history?kind=update`.
  - **New in `backups.spec.ts`**, where a backup and a restore exist: History lists the restore, the backup and the update that made shop production, newest first. The restore's log opens by a click on its row, with Succeeded, its description and PLAY RECAP, and Escape gives focus back to the row. The backup's log opens with Enter. An update's row opens its page under History, and its link comes back. Kind = Restores keeps only the restore. With `ZILL_E2E_SCREENSHOTS` set it photographs History and the backup's log. Nothing changes for later projects: it only reads.
- **M28's full browser suite**, from a fresh stack (`dc down -v`, then the AGENTS.md steps), with `ZILL_E2E_SCREENSHOTS=T-122`, so the `screenshots` project ran too:
  - **Run 1:** 29 passed, 1 failed, 69 did not run, 7.4 min. The failure was `instances.spec.ts:274`, "New instance keeps every letter of a name typed a key at a time" (T-119's), which T-122 didn't touch. Right after clicking Instances, it clicked "New instance" before the list showed. The click found the team Overview's own "New instance" link (no production instance yet), which then hid, and Playwright waited on it until the timeout. Fixed in the spec, per AGENTS.md's rule: wait for the Instances heading first.
  - **Run 2**, on a new fresh stack: **99 passed, 0 failed, 0 skipped, 29.9 min.**
- **Screenshots** (copied to the worktree's `screenshots-T-122/`, not committed): `history-1440-{light,dark}.png` shows History with a restore, a backup and updates; `history-backup-log-1440-{light,dark}.png` shows the backup's log opened from it. The suite's walk added `instance-history-1440-*` and `instance-an-update-1440-*`, the update's page with "Back to History".
