---
id: T-108
title: "Log in as…" on the instance page
area: web
status: done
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

Done 2026-12-17 on `web/T-108-log-in-as`, from main at 1dc3658 (T-106 and T-107 merged).

**Choices**

- **A secondary action, not a split of Open Odoo.** The header reads Update now, Log in as…, Open Odoo (still the primary), ⋯. Owners and admins only (`canLogInAs` in `lib/roles.ts`, the same as T-107's `rolesFor('login')`), in the header and ⌘K alike.
- **On a phone it is the first item of ⋯.** The four buttons need about 378px and the header has 358px at 390. The kit's `Action` gets `menuOnPhone`: below 640px the header moves it into ⋯, and ⌘K still offers it once. The kit uses a JS media query here, because hiding with CSS would break the menu's keyboard navigation.
- **A disabled header button now says why, by mouse, keyboard and screen reader.**
  - Before, the reason was a `title` on a `disabled` button with `pointer-events-none`, so neither the mouse nor the keyboard could reach it.
  - Now the kit's `ActionButton` is `aria-disabled` and stays focusable. It shows a Base UI tooltip on hover and focus, and the reason is its description through a hidden `aria-describedby` span. The header's buttons share one `TooltipProvider`, and a disabled one gets no hover color.
  - ⌘K shows a disabled action's reason after its label. Search matches the label only.
  - This also changes Update now's "Start the instance first" and About's "Zillsh is updating". Their tests now check the description: `about.test.tsx`, and `instance-tools.spec.ts`'s stopped test.
- **The dialog** (`components/login-as-dialog.tsx`):
  - It reads the users each time it opens. On failure it shows the API's message with Try again.
  - It is cmdk through `ui/command`, with `shouldFilter={false}`. The search matches name or login. The first user is selected. Arrow keys and Enter work, and Enter logs in.
  - Names and logins are `<bdi>` text, cut with their full text in a `title`. Portal users carry a neutral "Portal" tag. The list is 288px high (`max-h-72`).
  - When `truncated` is true it says so. The Activity line is one sentence with the History icon.
- **The new tab:**
  - It is opened blank inside the click, with `opener` set to null, and `location.replace(url)` sends it on once the link arrives. The URL lives only in that function, never in state, the query cache, a toast or the console.
  - A busy ref stops a double click from making a second link.
  - If the browser blocks the tab, the dialog says so and asks for no link.
  - If the request fails, or the link is not `http:` or `https:`, or the tab was closed meanwhile, the tab is closed and the dialog shows the message. On 400 the dialog reads the users again.
- **Activity:** "Ada Admin logged in to shop as demo" with the neutral dot reads well, so nothing changed there.

**Browser project.** `login-as` (`e2e/login-as.spec.ts`) runs after `tools`, and `layout` now runs after it. Only this project maps `shop.zill.test` to the test server (`--host-resolver-rules`) and accepts its certificate (`ignoreHTTPSErrors`). It covers:
- admin listed first and selected, and portal marked;
- logging in as admin (session `uid` 2, `username` admin) and, from ⌘K, as demo, each tab landing in `/web` as that user;
- no `token` in the dashboard's URL or console;
- both Activity lines, linking to shop;
- the ⋯ placement at 390, with no overflow;
- a developer with no action in the header or ⌘K, and the API's 403;
- watch, whose last update failed (`not_ready`), with the button disabled and its reason as its description, its tooltip shown by hover and by Tab, and clicking or pressing Enter opening nothing.

The project order is documented in `playwright.config.ts` and `apps/web/AGENTS.md`.

**Results**

- **Fast checks:** `tsc` and eslint clean. vitest: 85 files, 496 tests passed. `pnpm --filter @zill/web build` succeeded.
- **M22's full browser suite**, once, from a fresh stack (`dc down -v`, `dc up -d --wait postgres redis testserver s3`, `dc up -d api web`, then `dc run --rm e2e npx playwright test`):
  - Result: 95 tests, 83 passed, 0 failed, 12 skipped, in 34.0 min.
  - The 12 skipped are the screenshots tests, which are skipped without `ZILL_E2E_SCREENSHOTS`.
  - `login-as`'s 4 tests passed: 6.5s, 2.0s, 3.1s and 2.4s.
  - One edit landed mid-run. The watch test as committed in d407177 checked the keyboard before the mouse, and a scratch run had shown that this order fails. I reordered it to mouse first (40955c1) while the run was still in `chromium`, before `login-as` loaded the file, so the run used the fixed spec.
- **Screenshots:** `ZILL_E2E_SCREENSHOTS=T-108 … --project screenshots --no-deps -g "Log in as"` on the stack the suite left. The first try failed: the watch step looked for the team at 390, where the team switcher is hidden (fixed in 329c27a). The second try passed.
  - 26 shots in `apps/web/test-results/T-108/`, each in light and dark: header, dialog, reading, failed and many at 1440 and 768; phone menu and dialog at 390; disabled at 1440.
  - At 1440, the header reads Update now, Log in as…, Open Odoo, ⋯ on the title's line.
  - At 768, the actions sit on their own line under the title, which is the kit's existing wrap; nothing overflows.
  - With 1000 users the list keeps its height, cuts long names and logins with an ellipsis, and shows the truncated line.
  - At 390, ⋯ opens with Log in as… first, and the dialog's buttons stack.
  - Watch shows the dimmed button with its focus ring and the reason in a tooltip below it.

**Follow-ups**

- **Above 1000 users the search covers only the first 1000.** A server-side search would need a `q` parameter on T-107's users endpoint. This is a task for api.
- **The kit's disabled-reason tooltip is new for every header button,** so other pages' disabled actions now show their reasons the same way. Worth a look in the next design review.
