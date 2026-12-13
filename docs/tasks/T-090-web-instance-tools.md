---
id: T-090
title: The Database tab, the log viewer, Stop and Start, and the removal dialog
area: web
status: in_progress
depends_on: [T-089]
---

# T-090: The Database tab, the log viewer, Stop and Start, and the removal dialog

## Goal

M18 as the owner sees it:
- a Database tab with sizes and how to connect
- a log viewer worth reading
- Stop and Start
- a removal dialog that asks what to keep

## Context

- [Decision 0010](../decisions/0010-instance-tools.md): points 2 to 6.
- **T-089's endpoints,** in `docs/api/openapi.json`. Regenerate the client types.
- **The M15 kit and its rules:** [decision 0007](../decisions/0007-compact-dashboard.md) and `components/kit/`.
- **The existing parts:** `components/instance-log.tsx` and `log-panel.tsx`; `remove-instance-dialog.tsx`; `instance-record.tsx`, for its tabs and its "⋯" menu.

## Deliverables

1. **A Database tab,** after Domains:
   - **Size now:** the database and the filestore.
   - **A 30-day chart** of both, in the style of the Metrics tab.
   - **Connection details,** with the connect command in a copy field.
   - **An empty state** before the first daily reading.
2. **The log viewer,** replacing today's Logs tab:
   - **Wrap:** a toggle, remembered in the browser.
   - **Search:** a box that runs the server-side search, with a clear button.
   - **Level filter:** errors, warnings, info and debug, read from Odoo's level word. Each level gets its own color.
   - **Follow:** on by default. Scrolling up pauses it, and "Resume" goes back to the end.
   - **Jump:** previous and next error.
   - **Load older,** at the top.
   - **Download:** a menu with the last hour, 24 hours or 7 days.
   - **Keyboard:**
     - `/` focuses the search, unless the shell shortcut conflicts.
     - `n` and `N` jump between errors.
3. **Stop and Start:**
   - **In the instance's "⋯" menu:** Stop asks first, and Start doesn't.
   - **The status `stopped`** gets its own glyph and word.
   - **While stopped:** a band says the instance is stopped, with Start. Actions the API refuses show as disabled, with the reason.
4. **The removal dialog:**
   - **The four boxes,** with plain explanations: keep the database, keep the filestore, take a final backup first, delete its backups.
   - **The final backup** is on by default for Production. It's disabled without backup storage, and when "Delete its backups" is on.
   - **The confirm button** names what will happen.
   - **After removal,** the toast and Activity show where kept parts went.

5. **Retry on a failed domains run** calls T-086's `POST …/domains/apply`, in place of T-085's "Get certificate" workaround.

## Acceptance criteria

1. **`tsc`, lint and unit tests pass,** including the log's level parsing and the error jumps.
2. **New browser tests:**
   - the Database tab with a reading
   - the log viewer: wrap, search, filter, jump, load older, download
   - Stop, then Start
   - a removal with the boxes

   Run them once, then the projects your change touches once, then **the full browser suite once,** as M18's single full run. Rerun only what fails.
3. **Screenshots** in `test-results/T-090/`, at 1440 and 768 wide, light and dark:
   - the Database tab
   - the log viewer with an error highlighted
   - a stopped instance
   - the removal dialog

## Out of scope

- The API and the playbooks.

## Notes
