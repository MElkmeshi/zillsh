---
id: T-108
title: "Log in as…" on the instance page
area: web
status: todo
depends_on: [T-107]
---

# T-108: "Log in as…" on the instance page

## Goal

M22's dashboard part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M22): owners and admins pick one of the instance's active Odoo users, admin by default, and open Odoo as them in a new tab.

## Context

- **The API:** T-107's endpoints in `docs/api/openapi.json`; its Notes give the fields and refusals.
- **The instance page:** `instance-record.tsx`, which has the page bar with Open Odoo, the "⋯" menu, and ⌘K's actions through `usePageActions`. Read apps/web/AGENTS.md's Commands section.
- **The dialogs:** the kit's dialogs, and `copy-database-dialog.tsx` as an example of a choice in a dialog.

## Deliverables

1. **"Log in as…"** in the instance's page bar, beside Open Odoo: a secondary action or a split of Open Odoo, your choice, said in Notes.
   - It's offered to owners and admins only, so ⌘K offers it too, with the same check.
   - It's disabled with the API's reason while the instance isn't ready for it.
2. **The dialog:**
   - **The users:** a searchable list of the active users (login and name, portal users marked), with admin selected first. It shows "Reading the users…" while loading, and the API's error if that fails.
   - **"Log in"** gets the link, opens it in a new tab, and closes the dialog. The new tab is opened directly from the click, so browsers don't block it.
   - **A short line** says the login is recorded in Activity.
3. **Tests:**
   - **Unit:** the roles, the states and the new tab.
   - **Browser:** a spec in its own Playwright project, after `tools`, which:
     - opens shop's dialog
     - sees admin first
     - logs in as admin, and as a second user if the fixture has one
     - sees the new tab land in Odoo's `/web` logged in as that user
     - sees the Activity line
   - Keep `apps/web/AGENTS.md`'s project order current.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and vitest pass.
2. **The new spec passes** with its dependencies, from a fresh stack.
3. **M22's full browser suite** runs once at the end, from a fresh stack. Record the result in Notes.
4. **Screenshots** in `test-results/T-108/`, light and dark at 1440: the dialog, and the page bar with the action.

## Out of scope

- The API and the module (T-106, T-107).

## Notes
