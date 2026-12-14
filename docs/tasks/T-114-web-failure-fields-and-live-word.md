---
id: T-114
title: The failure banner from the API, and the Live word in Ink
area: web
status: todo
depends_on: [T-113]
---

# T-114: The failure banner from the API, and the Live word in Ink

## Goal

The owner's items 11 and 13, dashboard side ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M24 points 1 and 3):

- The `FailureBanner` takes its step and error from T-113's `failedStep` and `error`.
- The top bar's "Live" word is Ink with its green glyph, like every good word since T-098.

## Context

- **T-113's Notes and openapi.json:** `failedStep` and `error` on `UpdateDto`, `RunDto` and the domains run.
- **`lib/run-failure.ts`:** read by `instance-record.tsx`, `server-view.tsx` and `lib/instance.ts` today.
- **"Live":** `live/live-indicator.tsx`, still `text-status-good-text`. Read apps/web/AGENTS.md's Statuses convention: a good word is Ink.
- **The log viewer:** T-113 changed the log's lines to one time each. Check the viewer still reads levels and looks right (`lib/odoo-log.ts`).

## Deliverables

1. **The failure fields:**
   - Every `FailureBanner` uses `failedStep` and `error`.
   - `lib/run-failure.ts` and its test go, or shrink to what still has no API field. Say which in Notes.
   - **Both fields `null` on a failed run** (an old one): the banner shows "The run failed" and its log link.
2. **Live:** its word is Ink and its glyph stays green, in both themes.
3. **The log viewer:** fix anything T-113's new line format broke.
4. **Tests:** unit tests for the banner from the fields and from `null`, and for Live's classes.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and vitest pass.
2. **M24's full browser suite** runs once at the end, from a fresh stack. Record the result in Notes.
3. **Screenshots** in `test-results/T-114/`, light and dark at 1440: a failed update's banner, the top bar, and the Logs tab.

## Out of scope

- The API (T-113).

## Notes
