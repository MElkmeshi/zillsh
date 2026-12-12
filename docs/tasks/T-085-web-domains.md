---
id: T-085
title: The instance's Domains tab
area: web
status: done
depends_on: [T-084]
---

# T-085: The instance's Domains tab

## Goal

An instance's domains are managed in one place: add, make main, redirect, renew a certificate, check DNS, remove. Each domain shows its certificate and whether it reaches the instance.

## Context

- [Decision 0009](../decisions/0009-domains.md), points 3, 8, 9, 11, 12 and 13.
- **T-084's endpoints and the `certificate.expiring` event,** in `docs/api/openapi.json`. Regenerate the client types.
- **The M15 kit and its rules:** [decision 0007](../decisions/0007-compact-dashboard.md) and `components/kit/`.
- **`components/instance-record.tsx`:** the tabs. Also the instance's Settings, where today's domain field lives, and the new-instance form, whose domain field stays.
- **T-082's `FormPage` and `FreshOnVisit`,** and its failure banner, for a failed domains run.

## Deliverables

1. **A Domains tab** after Backups:
   - **A list, one row per domain:**
     - the name, linked to it over HTTPS if it has a certificate, else HTTP
     - its role: Main, Serves, or Redirects to the main domain
     - its certificate: expires on a date, or Failed with its error, or None
     - its last DNS check: Points here, Doesn't reach this instance (with the addresses), or Not found in DNS, with when it was checked
   - **The certificate column** is hidden when the team has no Let's Encrypt.
2. **Actions:**
   - **Add domain:** a dialog with the name and "Redirect to the main domain".
   - **On each row,** in its "⋯" menu: Make main, Redirect on or off, Renew certificate (Get certificate when it has none), Check DNS, and Remove, which asks first.
   - **What the main domain can't do:** be removed or redirect, so those items are absent for it.
   - **Who sees them:** only those who may use them.
   - **A queued domains run** shows its progress, as other runs do. Its failure shows T-082's banner with Retry.
3. **A failed certificate** shows its error's first line and a Check DNS button inline, so the next step is obvious.
4. **Elsewhere:**
   - The domain field leaves the instance's Settings, with a line pointing to the Domains tab.
   - The instance's header URL is the main domain.
   - `certificate.expiring` shows in the bell and Activity with a plain message.
   - The destinations' event list includes it.

## Acceptance criteria

1. **`tsc`, lint and unit tests pass.**
2. **New browser tests,** with T-083's fake certbot on the test server:
   - add a domain on the allow list: a certificate
   - add one off it: failed, with the error and Check DNS
   - make a domain main: the header URL changes
   - switch redirect on
   - remove a domain
   - a developer sees no actions

   Run them once, then the projects your change touches once, then **the full browser suite once,** as M17's single full run. Rerun only what fails.
3. **Screenshots** of the Domains tab with three domains (main, serving, redirecting, one failed) and the Add dialog, at 1440 and 768 wide, light and dark, in `test-results/T-085/`.

## Out of scope

- The API and the playbooks.

## Notes

### What was built

- **The Domains tab** (`components/instance-domains.tsx`, page `app/(app)/teams/[teamId]/instances/[instanceId]/domains/page.tsx`), after Backups in the instance's tabs.
  - **The list** has columns Domain, Role, Certificate and DNS. The name links to `https://` when its certificate is issued, else `http://`. Role is Main, Serves, or Redirects to the main domain.
  - **Certificate:** "Expires {day}" with Issued, or Expiring when fewer than 14 days are left. "Renewal failed" when an issued certificate has an error (the old one is still served). Failed with the error's first line, the whole error on hover, and a Check DNS button beside it. None. The column is hidden when the team's TLS isn't Let's Encrypt.
  - **DNS:** Points here or Doesn't reach this instance with the addresses, Not found in DNS, Private address or Check failed with the API's message, and "checked … ago". "Not checked" before the first check.
  - **Add domain:** a dialog with Domain and "Redirect to the main domain". It sends the name trimmed and lower-cased. The API's refusals show under the field when they're about the name, else in the dialog.
  - **Each row's "⋯" menu:** Make main, "Redirect to the main domain" or "Serve Odoo instead", "Renew certificate" ("Get certificate" without one, Let's Encrypt teams only), Check DNS, and Remove…, which asks first. The main domain has no Make main, redirect or Remove. Changes are for owners and admins (`canManageInstances`); everyone may Check DNS, as the API allows.
  - **Check DNS** shows Checking… on the row and puts the answer in at once, then refreshes the page.
  - **A queued or running domains run** shows a status band with its state, the server, and "Show the log" (the run's live log, as other runs). Every change is disabled while it runs, and while the instance is being removed.
  - **A failed domains run** shows T-082's banner, "The last domains run failed", with its step and error's first line, Retry, and a link to its log.
  - **No database yet:** the API's notice says the creation's update applies the domains.
- **Settings** (`instance-general.tsx`) shows the name, server and Odoo version read-only, then "Its main domain is … Add domains, choose the main one and renew certificates in the Domains tab." with a link, then the Production switch. It no longer has a form. The new-instance form keeps its domain field.
- **The header's URL** already comes from the instance's `hostname`, which the API now keeps on the main domain. The tab refreshes on the stream's `changed` events, as every page does.
- **Events:** destinations list "Domain changes failed" (`domains_failed`) and "Certificate expiring" (`certificate_expiring`) under Problems, both ticked for new destinations. Activity has a Domains filter. `domains.applied` and `domains.failed` toast. The bell shows the API's notifications as they come, links included.
- **Status words** for certificates, DNS checks and domains runs are in the kit's `statusWords` and `statusLook`. `StatusPill` takes an optional label. `formatDay` prints a day in UTC.

### Decisions

- **Retry on a failed domains run is "Get certificate" on the first domain without one.** The API has no rerun endpoint. A renew queues the same domains run, which also gets every missing certificate, so it reruns everything. Retry shows only when the team is on Let's Encrypt and some domain has no issued certificate. Otherwise there is nothing to retry, and the banner has only its log link.
- **"A developer sees no actions"** means no changes: no Add domain, and only Check DNS in the menu. The API lets every role check DNS, and the task says actions show to "those who may use them".
- **The menu item for redirect** says what it does: "Redirect to the main domain", or "Serve Odoo instead" when it redirects.
- **The failed step** of a domains run comes from its log's tail, as T-082 does for updates (`getRunFailure` in `lib/instance.ts`).
- **The browser tests** are a project of their own, `domains`, after `settings` and before `layout`. They put Ops on Let's Encrypt (email ops@example.com) and leave shop with four domains: the main one, www, a failed one, and a redirecting one. The fake certbot stays installed on the test server.

### Follow-ups for other areas

- **api:** an endpoint to rerun an instance's domains, for example `POST …/domains/apply`, so Retry needs no renew. The web would then show Retry for every failed run.
- **api:** `certificate_expiring` and `domains_failed` aren't added to existing destinations (T-084's note). An owner ticks them in each destination.
- **api:** a `certificate.expiring` Activity entry, if the owner wants it in Activity as well as the bell. The API sends it as a notification only.
- **api:** the failed step and error on `DomainsRunDto`, as T-082 asked for updates, so the web needs no log request.

### Checks

All through `docker compose -p t-085 -f compose.dev.yml`, from this worktree. Each "fresh stack" is `down -v`, then `up -d --wait postgres redis testserver s3`, `up -d api web`, and a wait for both to answer. Times are UTC.

1. **`tsc`, lint and unit tests: passed.** 2026-12-12: `next typegen && tsc --noEmit` passed, `eslint .` passed (e2e included), and `vitest run`, 18:13:41 to 18:14:13, gave **75 files, 373 tests, all passed** (30.2 s). New: `instance-domains.test.tsx` (18 tests). Changed: `instance-general`, `destination-dialog`, `toasts`, `status-pill`, `format`, `instance-record`. Later commits changed only e2e files and the run band's sentence: `tsc` and `eslint` passed after each, and `instance-domains.test.tsx` again at 20:22, **18 passed**.
2. **The new browser tests: passed, the first time.** Fresh stack from 18:14:25. `setup`, 1 passed (6.0 s). `instances` with `--no-deps`, 18:14:45 to 18:44:16, **7 passed** (29.5 min). `domains` with `--no-deps`, 18:44:16 to 18:45:30, **6 passed** (1.2 min):
   - on Let's Encrypt, www.shop.zill.test gets its certificate, and the main domain its own; both answer over HTTPS
   - shop.example.test, off the allow list: Failed, with certbot's NXDOMAIN error and Check DNS beside it, which says Not found in DNS
   - making www main changes the header's URL; making shop.zill.test main again puts it back
   - redirect on: old.shop.zill.test answers 301 to `https://shop.zill.test` with the same path
   - removing temp.shop.zill.test asks first, then takes it off the list and off the server's site
   - a developer sees the domains, no Add domain, and only Check DNS in the menus
3. **The projects the change touches,** on the same stack, with `--no-deps`:
   - `instance`, its tabs test and its Settings test: the tabs test **failed** at 18:45:42 on my locator (shop's row found by text also matched old.shop.zill.test's). It finds the row by its link now (042b519). Rerun 18:46:17 to 18:46:33, **2 passed** (13.8 s).
   - `monitor`, its destinations test: 18:46:00 to 18:46:11, **1 passed** (9.1 s).
4. **The full browser suite, M17's single run.**
   - **First attempt, failed on the network.** Fresh stack, `caffeinate -i`, `npx playwright test` from 18:47:21: **19 passed, 1 failed, 45 did not run** (10.7 min). `servers.spec.ts:26` waited 10 minutes for web-1's bootstrap to be Ready. The bootstrap was still downloading and ended Ready at 19:06:40, after 18 min 49 s (about 3 is usual). Downloads from the test server measured 0.4 to 0.9 MB/s from PyPI and GitHub just after.
   - **Second attempt.** Fresh stack, `caffeinate -i`, `npx playwright test`: 19:10:12 to 20:05:15, **41 passed, 1 failed, 23 did not run** (55.0 min). Downloads were faster: chromium passed, web-1's bootstrap included.
     - `production.spec.ts:87` **failed, my miss:** it still expected an admin to edit the Domain field in the instance's Settings, which this task removed, and I hadn't counted `production` among the touched projects. It now follows the Settings line's link to the Domains tab and expects Add domain enabled (d960538). Its 3 later tests and the 20 tests of the projects after it did not run.
   - **Reruns, on the same stack, with `--no-deps`, in the suite's order.** Abe Admin, whom the failed test had created, was deleted from the database first, so the test could create him again.
     - `production.spec.ts:87`: 20:06:33 to 20:06:40, **1 passed** (5.3 s).
     - `backups`: 20:06:40 to 20:07:09, **2 passed** (27.8 s).
     - `settings`: 20:07:09 to 20:11:15, **2 passed, 1 failed, 3 did not run** (4.1 min). `settings.spec.ts:111` **failed, not from this change:** its apply got "Something is running on this instance: save once it finishes". The hourly backup schedule had queued shop's scheduled backup at 20:10:06, which ran from 20:10:41 to 20:10:46, right when the test applied. Rerun of `:111` and the 3 after it, 20:12:09 to 20:12:52, **4 passed** (41.5 s).
     - `domains`: 20:12:52 to 20:14:02, **6 passed** (1.1 min).
     - `layout` (layout and overview): 20:14:02 to 20:14:56, **3 passed** (51.8 s), the Domains tab's page included.
     - `screenshots`: **3 skipped**, as they do without `ZILL_E2E_SCREENSHOTS`.
     - `production.spec.ts`'s 3 tests after `:87`, which serial mode had skipped: 20:18:34 to 20:19:06, **3 passed** (30.4 s). They ran after the later projects; they only use shop-test and cancel shop's removal.
   - **In all, the 65 tests: 62 passed and 3 skipped,** with the two failures above rerun and passed.
5. **Screenshots: taken** on the suite's data, with `run --rm -e ZILL_E2E_SCREENSHOTS=T-085 e2e npx playwright test --project screenshots --no-deps -g "Domains tab"`: 20:19:22 to 20:19:29, **1 passed** (5.1 s). 8 files in `test-results/T-085/` at the worktree's root, copied from `apps/web/test-results/T-085/`, which every Playwright run empties. Each in light and dark, at 1440 and 768:
   - `domains-*`: shop's Domains tab with shop.zill.test (Main), www.shop.zill.test (Serves), shop.example.test (certificate Failed with its NXDOMAIN error and Check DNS, DNS Not found in DNS) and old.shop.zill.test (Redirects to the main domain)
   - `domains-add-*`: the Add dialog over it, a name typed
   - At 768 the list scrolls sideways inside itself, as other wide lists do.
