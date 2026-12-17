---
id: T-105
title: Settings → Integrations, and Cloudflare in the Domains tab
area: web
status: in_progress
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
