---
id: T-101
title: Update on the About page
area: web
status: todo
depends_on: [T-100]
---

# T-101: Update on the About page

## Goal

M20's dashboard part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M20 points 3 to 5):

- The About page says when a newer release exists.
- The first account can press Update and follow it to the end.

## Context

- **The API:** T-100's endpoints, in `docs/api/openapi.json`. T-100's Notes give their paths, fields and refusals.
- **The About page:** `components/about.tsx`, `lib/about.ts` (its words) and `lib/about-server.ts` (its data), from T-096. It exists outside a team (`/about`) and in one (`/teams/[teamId]/about`).
- **An update restarts Zillsh itself.** While the dashboard and the API restart, calls fail for a while. The page must ride that out, not show an error, and pick up the finished status when Zillsh answers again.
- **apps/web/AGENTS.md:**
  - the layout kit
  - the page bar's actions
  - `ConfirmDialog`
  - the status glyphs and words: a good word is Ink since T-098
  - the command menu (a page action is offered there automatically)

## Deliverables

1. **The version line:**
   - With a newer release, the About page shows "Update available: vX.Y.Z", with a link to the changelog at that tag: `<repository>/blob/vX.Y.Z/CHANGELOG.md` for a GitHub repository, else no link.
   - Without one, "Up to date", with when it was last checked.
   - With the check off, it says nothing about updates.
2. **Update:**
   - **Only for the first account,** and only when the install can update. It's a page bar action, so ⌘K offers it too.
   - **A `ConfirmDialog`** says:
     - what happens: Zillsh's database is backed up, the new release is built, and Zillsh restarts
     - that the dashboard is unavailable for a few minutes
     - that the managed servers and instances keep running
   - **Everyone else** sees the update without the button. Owners and admins who aren't the first account see one line: "Ask <the first account's name> to update". Don't show their email unless the API gives it.
3. **While updating:**
   - **A `StatusBanner`** under the page bar: "Updating to vX.Y.Z…". The page polls the state every few seconds.
   - **Failed calls during the restart** keep the banner as it is.
   - **When the state ends:**
     - **`succeeded`:** "Updated to vX.Y.Z", and the version line shows it after a refresh.
     - **`failed`:** a `FailureBanner` with the updater's `message`.
4. **Tests:** unit tests for each state and each role, as `about.test.tsx` does today.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and vitest pass.
2. **The About browser tests** pass. Updating can't run in the dev stack, so test what can be tested:
   - the version line
   - Update shown to the first account only
   - the dialog
   - the update path, through a mocked API route, if the existing specs have a pattern for it
3. **M20's full browser suite** runs once, as the milestone's last task, from a fresh stack. Record the result in Notes.
4. **Screenshots** in `test-results/T-101/`, light and dark at 1440: the About page up to date, with an update available, and updating.

## Out of scope

- The API and the updater (T-099, T-100).

## Notes
