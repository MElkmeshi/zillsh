---
id: T-122
title: The Updates tab becomes History
area: web
status: todo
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
