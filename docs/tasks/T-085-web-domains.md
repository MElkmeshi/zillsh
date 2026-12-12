---
id: T-085
title: The instance's Domains tab
area: web
status: in_progress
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
