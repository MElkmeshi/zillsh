---
id: T-113
title: A failed run's step and error in the API, and one time per log line
area: api, engine
status: todo
depends_on: []
---

# T-113: A failed run's step and error in the API, and one time per log line

## Goal

The owner's items 12 and 13 ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M24 points 2 and 3):

- **Item 13:** the API gives a failed run's step and error, so the dashboard stops reading them from the end of the log.
- **Item 12:** the instance's log stops carrying journald's prefix before Odoo's own timestamp.

## Context

- **The roadmap follow-ups:** "A failed run's step and error aren't in the API", and "The log viewer shows journald's prefix before Odoo's own timestamp" (`2026-12-13T08:43:11+00:00 testserver python[84446]:`).
- **Runs:**
  - `UpdateDto` (an instance's update), `RunDto` (a server's runs), the domains run (T-085), and how the engine records a run's end
  - the dashboard's `apps/web/src/lib/run-failure.ts`, which finds the step and error in the log today. Read it to see what the API must give.
- **The log:** `apps/api/src/modules/devtools/journal.ts` and `devtools.controller.ts`.
  - They run journalctl with `short-iso` today, with a cursor for Load older, `--grep` for search, and Odoo's levels read by the dashboard (`lib/odoo-log.ts`).
  - Lines that aren't Odoo's (systemd's start and stop messages, Python tracebacks' continuation lines) must still read well.

## Deliverables

1. **`failedStep` and `error`** on `UpdateDto`, `RunDto` and the domains run's DTO, `null` unless failed:
   - **`failedStep`** is the playbook task's name where it failed.
   - **`error`** is the error's first line, without secrets, as `run-failure.ts` shows it today.
   - **The engine records both** when a run fails. Existing failed runs get them on read from their log, or stay `null`; say which in Notes.
2. **The log, one time per line:**
   - Odoo's own lines drop journald's prefix.
   - Lines without Odoo's timestamp keep journald's time in Odoo's format, so every line starts the same way.
   - Search, the level filter, Load older and download keep working.
   - Pick the smallest way: `-o cat` with the time added where missing, or trimming. Say which in Notes.
3. **openapi.json** is regenerated.
4. **Tests:** unit tests for the failure fields (playbook output with a failing task, an unreachable host, a failed certbot that doesn't fail the run) and for log lines of each kind.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and unit tests pass.
2. **The API e2e** passes. Run it once at the end.
3. **The engine's deploy spec** `instance-tools.spec.ts`, which reads the log, passes once.

## Out of scope

- The dashboard's use of the new fields (T-114).

## Notes
