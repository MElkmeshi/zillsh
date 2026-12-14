---
id: T-101
title: Update on the About page
area: web
status: done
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

### What T-100 built, for the dashboard

- **`GET /about/update`** (`ZillshUpdateDto`), for any signed-in user:
  - `version`: the running version, without "v"
  - `latest`: `vX.Y.Z` or null
  - `checkedAt`
  - `updateAvailable`: true, false, or null while unknown
  - `updatable`: the install has a writable updater folder
  - `mayUpdate`: the first account only
  - `status`: `UpdaterStatusDto`, the updater's six fields, or null
  - **`latest`, `checkedAt`, `updateAvailable` and `status` are null** for anyone who is neither the first account nor an owner or admin of any team.
  - **After the API restarts,** `latest` is null for about a minute, until its first check.
- **`POST /about/update {version}`:** 202 with the request written. The refusals:
  - 400 for a bad body, or a version that isn't the newest known or isn't newer than the running one
  - 403 for anyone but the first account
  - 409 with no updater, while one runs, or while a request waits
  - The exact messages are in T-100's Notes. Show the API's message.
- **Disable Update once the 202 comes back,** until the status says the update ended. A second click in the second before the updater writes `running` would queue a second request, which would then fail and overwrite the first's `succeeded`.
- **The API doesn't give the first account's name.** The line for other owners and admins is "Ask the first account, the one that set Zillsh up, to update". Don't add an endpoint.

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
   - **Everyone else** sees the update without the button. Owners and admins who aren't the first account see the "Ask the first account…" line above.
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

**Done, 2026-12-14.**

### What was built

All in `components/about.tsx`, with its words and the rules that follow an update in `lib/about.ts`.

- **The update line,** under the version line in the Zillsh panel:
  - "Update available: vX.Y.Z", then a Changelog link to `<repository>/blob/vX.Y.Z/CHANGELOG.md`
  - or "Up to date · checked 3 h ago", a green check and Ink words, as a good line is
  - nothing while `updateAvailable` is null: the check off, not run yet, or hidden from a developer
  - under "Update available", for an owner or admin who isn't the first account: "Ask the first account, the one that set Zillsh up, to update."
- **Update** is the page bar's primary action, "Update to vX.Y.Z", so ⌘K offers it. It shows only when `mayUpdate`, `updatable` and `updateAvailable` are all true.
- **Its `ConfirmDialog`,** "Update Zillsh to vX.Y.Z?", says: "Zillsh's database is backed up, the new release is built, and Zillsh restarts. The dashboard is unavailable for a few minutes meanwhile. Your managed servers and their instances keep running." A refusal shows the API's message in the dialog.
- **While updating,** a `StatusBanner` under the page bar: "Updating to vX.Y.Z…", with the busy glyph.
  - The page reads `GET /about/update` every 3 s.
  - A call that fails (no answer, or not OK) changes nothing.
  - Update is disabled from the 202 on ("Zillsh is updating", its tooltip), until the status says the update ended.
- **The end:**
  - `succeeded`: a `StatusBanner`, "Updated to vX.Y.Z", with the updater's message and Reload
  - `failed`: a `FailureBanner`, "The update to vX.Y.Z failed", with the updater's message; Update is enabled again
  - polling stops
- **Tests:** `about.test.tsx`, 11 new tests. They cover each role, each line, the dialog, a refusal, the request through a restart to Updated, and a running update to Failed. The following rules are tested on their own.

### Choices made (the task left them open)

1. **The update is read in the browser,** not by the server component: on mount, then while it runs. The browser tests can then answer it with `page.route`. The line and Update appear just after the page.
2. **Which status is the update asked for:** from the 202 on, the page shows "Updating" until the status's `startedAt` differs from the one before the request. Then the status itself rules. So an earlier `succeeded` or `failed` that is still in `status.json` can't end the new update early.
3. **"Updated to vX.Y.Z" shows only when this page saw the update run:** after its own 202, or a `running` status it read. On a later visit, a past success says nothing. A failure shows on every visit, until the next update, as an instance's failed update does.
4. **Reload, not an automatic refresh:**
   - After a release the dashboard is another build.
   - So `router.refresh()` makes Next.js load the whole page again: `fetch-server-response.js` compares the build id and does an MPA navigation.
   - Done automatically, the "Updated" banner would vanish at once. So the banner waits, and its Reload button runs `router.refresh()`. The version line then shows the new version, as the task asks.
5. **A `running` status older than 3 h counts as stuck, not running,** as T-100's `cef4ede` has the API. Without this, the page would keep Update disabled where the API accepts it.
6. **The first account on an install without the updater** sees "This install can't update itself from the dashboard: run Zillsh's installer again on its server to update it." These are the API's 409 words. Without the line, "Update available" offers it no way forward.
7. **The changelog link:**
   - The dashboard knows only its constant `REPOSITORY` (github.com/herawais/zillsh). The API doesn't give `ZILL_REPO_URL`.
   - `changelogAt()` returns null for a repository that isn't on GitHub. With the constant, that branch never runs today.
8. **No Retry in the failure banner:** Update, in the bar, is enabled again.

### Browser tests

`e2e/about.spec.ts`, in the `layout` project:
- **In development:** GET says `updatable: false` and `latest: null`. The page says nothing about updates and has no Update.
- **Through `/api/about/update` answered in the browser** (`mockUpdate` in `e2e/helpers.ts`, after `live.spec.ts`'s `page.route`):
  - the release line and its changelog
  - Update in the bar and in ⌘K
  - the dialog's words
  - the POST's body
  - the banner and the disabled Update, through aborted calls, to "Updated to v0.2.0" with Reload
  - an owner who isn't the first account: the "Ask the first account…" line and no Update

### Results

| Check | Result |
|---|---|
| `tsc --noEmit` (after `next typegen`), `pnpm lint` | Clean |
| `pnpm test` (vitest) | 82 files, 453 tests, all pass; `about.test.tsx` 16 of 16 |
| **M20's full browser suite,** once, from a fresh `t-101` stack (`down -v`, then up, then the health wait) | **74 passed, 8 skipped, 0 failed, in 34.1 min** (19:09 to 19:43 UTC). The 8 skipped are the screenshot tests, which need `ZILL_E2E_SCREENSHOTS`. The about spec's four tests passed in the `layout` project |
| Screenshots, on the same stack: `--project screenshots --no-deps -g "About page's update"` | 1 passed, 8.9 s |

**The screenshots,** in `apps/web/test-results/T-101/`, each light and dark at 1440:
- `about-up-to-date-1440-*`: "Up to date · checked 3 h ago", with a green check
- `about-update-available-1440-*`: "Update available: v0.2.0" and Changelog, with "Update to v0.2.0" as the bar's primary
- `about-update-dialog-1440-*`: the dialog
- `about-updating-1440-*`: the "Updating to v0.2.0…" banner under the bar, with the busy glyph, and Update disabled

All of these are answered in the browser, since dev has no updater and no check.

### Proposed follow-ups

- **api:** give the repository's public web address (without credentials) in `ZillshUpdateDto`. A fork's changelog link would then point at the fork.

### Rule slips

- **A stray `python3 -c "print(1)"` on the host,** in a compound read-only grep command. The permission check denied the whole command, so nothing ran. I reran it without the python part.
- **A host heredoc (`cat >> … <<'EOF'`) appended the new unit tests to `about.test.tsx`,** where the Edit tool should have done it. The text was mine and nothing else changed. Every later change went through Edit.
