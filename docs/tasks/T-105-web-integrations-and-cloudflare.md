---
id: T-105
title: Settings → Integrations, and Cloudflare in the Domains tab
area: web
status: done
depends_on: [T-104]
---

# T-105: Settings → Integrations, and Cloudflare in the Domains tab

## Goal

M21's dashboard part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M21):

- A team adds, tests and removes its Cloudflare token in a new Settings tab, Integrations.
- The Domains tab says how each certificate is proven, and shows Check DNS's new answer, "Behind Cloudflare's proxy".

## Context

- **The API:** T-104's endpoints and fields in `docs/api/openapi.json`; its Notes give the details.
- **The closest examples:**
  - **Settings → Notifications** (`notification-settings.tsx`, `destination-dialog.tsx`) and **Backup storages** (`backup-storages.tsx`, `storage-dialog.tsx`): a list of things with Test, Edit and Remove, and write-only secrets ("Stored").
  - **The Domains tab:** `instance-domains.tsx`, `lib/` words.
- **apps/web/AGENTS.md:** the layout kit, the settings tabs (a `RecordPage` without a record header), forms, `ConfirmDialog`, the status glyphs and words, and ⌘K's Go to entries.

## Deliverables

1. **Settings → Integrations,** a tab after Backup storages:
   - **One section per provider.** Cloudflare now; M23 adds Hetzner and DigitalOcean.
   - **Without a token,** Cloudflare's section says what it's for: certificates for domains behind Cloudflare's proxy. It says which permission the token needs ("Zone → DNS → Edit", for the zones you use), and links to Cloudflare's token page.
   - **With one:** "Stored", the last test's result and time, the zones it found, Test, Replace token…, and Remove….
   - **The token field** is a password field. Its value is never shown again.
   - **Only those who may change team settings** see the controls. Others see the state.
2. **The Domains tab:**
   - **Each certificate** says how it was proven: "via Cloudflare DNS" for `cloudflare`.
   - **"Behind Cloudflare's proxy"** shows Check DNS's addresses and hint. When the hint says to add a token, it links to Settings → Integrations.
   - **"Points here" through the proxy** gets "(through Cloudflare)".
3. **⌘K:** Integrations among the team's Go to entries, filtered by role like the tab's link.
4. **Tests:**
   - **Unit:** the Integrations states and roles, and the Domains tab's new answers.
   - **Browser:** a spec in its own Playwright project, after `domains`, which:
     - adds the dev token (the e2e service has `ZILL_DEV_CLOUDFLARE_TOKEN`)
     - sees `cf.zill.test` listed
     - adds a `cf.zill.test` domain to shop, and sees its certificate issued "via Cloudflare DNS"
     - removes the token
   - Keep `apps/web/AGENTS.md`'s project order and description current.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and vitest pass.
2. **The new spec passes,** with its dependencies, from a fresh stack.
3. **M21's full browser suite** runs once at the end, from a fresh stack. Record the result in Notes.
4. **Screenshots** in `test-results/T-105/`, light and dark at 1440:
   - Integrations without a token, and with one
   - the add dialog
   - the Domains tab with a Cloudflare certificate

## Out of scope

- Hetzner and DigitalOcean (M23).

## Notes

### What was built

- **The client:** `schema.d.ts` regenerated from T-104's `openapi.json` (`api:generate`).
- **Settings → Integrations** (`settings/integrations/page.tsx`, `components/integrations.tsx`): a tab after Backup storages, one `FormSection` per provider, Cloudflare's today.
  - **Without a token:** what it's for (certificates for domains behind Cloudflare's proxy, through its DNS, renewals included), the one permission, "Zone → DNS → Edit", for the zones you use, a link to Cloudflare's API Tokens page (`https://dash.cloudflare.com/profile/api-tokens`, new tab), and Add token.
  - **With one:** Token "Stored", Last test (Passed or Failed, as a status pill, and when), and the Zones the last test found; a failed test also shows Cloudflare's words in an alert. Then Test, Replace token… and a "⋯" with Remove….
  - **The dialog** (Add a Cloudflare token / Replace the Cloudflare token): one password field, `autoComplete="new-password"`, empty on every opening, never filled from anything stored. The API's refusals, its 422 ("Cloudflare refused the token"…) and its 400 on the token's form, show under the field, as the API words them. Its button reads "Testing…" while the API tests the token.
  - **Test** toasts the result ("The Cloudflare token works: it sees 1 zone.", or the API's `testError` as it is) and refreshes the tab. **Remove…** asks in a `ConfirmDialog` ("Remove the Cloudflare token?", Remove token), whose refusal shows in it.
- **The Domains tab** (`instance-domains.tsx`):
  - An issued certificate with `certificateChallenge: "cloudflare"` reads "via Cloudflare DNS" after its expiry, a failed renewal's too.
  - **"Behind Cloudflare's proxy"** (`statusWords.check.behind_cloudflare`, a warning with the attention glyph) shows the addresses, then "Next step", which opens the hint in a popover, with the check's message under it; then "checked … ago".
  - **The hint's "Settings → Integrations"** is a link to the tab for owners and admins (`canSeeIntegrations`), and the same sentence as text for developers (`HintText`).
  - **"Points here"** with `proxied` reads "Points here (through Cloudflare)".
- **⌘K:** Integrations in Go to, between Backup storages and Notifications, for owners and admins.
- **Roles:** `canManageIntegrations` in `lib/roles.ts` (owners and admins), used by the tab, its page, ⌘K and the Domains tab's link.
- **The browser spec** `e2e/integrations.spec.ts`, in a new project `integrations`, after `domains` and before `tools` (which now depends on it), so no two playbooks run on the test server at once. `playwright.config.ts`, the `chromium` project's ignore list, and `apps/web/AGENTS.md` (the layout tree and the project order) say so.
- **Screenshots:** a test in `e2e/screenshots.spec.ts`, run with `-g "Integrations"`.

### The coordinator's points, and choices the task left open (the smallest option each time)

1. **Developers see no Integrations.** The API refuses them every integration endpoint, the list included (T-104), so the tab and its ⌘K entry are for owners and admins only, filtered by `lib/roles.ts`; a developer who opens the URL gets the kit's `PageMessage`, "Only owners and admins see the team's integrations." This replaces the task's "Others see the state".
2. **Remove… is in a "⋯"** beside Test and Replace token…, as its last, red item: the kit allows Remove only there, in a `DangerZone`, or in a `ConfirmDialog`, never as a button beside others. The "⋯" holds only Remove….
3. **Only Cloudflare's proof is named.** "via Cloudflare DNS" for `cloudflare`; an `http` certificate says nothing more, since HTTP is the usual way and the cell stays short.
4. **The hint is in a popover** ("Next step"): a list row is one line, and the hint is a sentence, with a link. One label for both hints, since one says what to do and the other what happens next.
5. **"(through Cloudflare)"** is in the pill's words: "Points here (through Cloudflare)".
6. **The token field** is `autoComplete="new-password"`, as the storage dialog's secret key is, `maxLength` 255 as the API's rule, and the value is trimmed before it is sent.
7. **The spec leaves shop's fifth domain, `shop.cf.zill.test`.** Nothing after `domains` counts shop's domains (domains.spec checks its "4" within itself), and the `layout` walk and the screenshots then see a certificate "via Cloudflare DNS". It removes the token, so Ops ends without one. Its `fakeCertbot("allow", …)` keeps the names `domains` leaves on shop and adds its own.
8. **The spec covers only what the task lists.** `cf.zill.test` resolves nowhere, so Check DNS there says "Not found in DNS"; "Behind Cloudflare's proxy", both hints, the link-or-text rule and the proxied "Points here" are covered in Vitest (`instance-domains.test.tsx`).
9. **The settings tab filter has no unit test of its own:** it is one line in the settings `layout.tsx` (a server component) calling `canManageIntegrations`, which `roles.test.ts` covers; `layout.spec.ts` walks the tab as the owner.

### Follow-ups, proposed

1. **The developer's side in a browser:** no spec opens Integrations as a developer (the tab's absence, the `PageMessage`), or the Domains tab's hint as one. Both are in Vitest only.
2. **"Behind Cloudflare's proxy" never shows in a browser test,** since the dev DNS has no Cloudflare addresses. A test resolver, or a test-only address list, would let a spec reach it.

### Checks

Every command ran as `docker compose -p t-105 -f compose.dev.yml …` from the worktree, on 2026-12-17 (UTC).

1. **`tsc`, lint and vitest: pass.**
   - `next typegen`, then `tsc --noEmit`: clean. `eslint src e2e playwright.config.ts`: clean.
   - The whole web unit suite, once, after the work: **84 files, 480 tests passed**, 36 s. The new and changed ones: `integrations.test.tsx` (9, new), `instance-domains.test.tsx` (21, 3 new), `command-menu.test.tsx`, `status-pill.test.tsx`, `roles.test.ts`.
2. **The new spec passes, with its dependencies, from a fresh stack:** `[67/90] [integrations] › e2e/integrations.spec.ts` passed in the full run below. The fake certbot's log had `issued shop.cf.zill.test by dns-cloudflare`.
3. **M21's full browser suite: passed.** `down -v`, `up -d --wait postgres redis testserver s3`, `up -d api web` (`fakeapis` started with `api`, healthy), the health wait, then `npx playwright test`, 15:44:46 to 16:10:53: **79 passed, 11 skipped, 0 failed, 26.1 min.** The 11 skipped are the 10 tests of the `screenshots` project and `about.spec.ts`'s screenshots, which run only with `ZILL_E2E_SCREENSHOTS`.
4. **Screenshots: taken,** on the same stack after the suite, `-e ZILL_E2E_SCREENSHOTS=T-105 … --project screenshots --no-deps -g "Integrations"`: 1 passed, 4.8 s. In `apps/web/test-results/T-105/`, each in light and dark at 1440:
   - `integrations-none-1440-*.png`: Cloudflare's section without a token
   - `integrations-add-1440-*.png`: the add dialog, the dev token typed as dots
   - `integrations-cloudflare-1440-*.png`: Stored, Passed just now, `cf.zill.test`, Test, Replace token… and "⋯"
   - `domains-cloudflare-1440-*.png`: shop's Domains tab, 5 domains, `shop.cf.zill.test` "Expires Mar 17, 2027 via Cloudflare DNS"

### Slips

- One stray `python3 -c "print(1)"` ran on the host while reading `openapi.json` (no project file read or changed); nothing else of Zillsh ran outside compose.
- One test was appended to `roles.test.ts` with a heredoc instead of the Edit tool; its import was added with Edit.
