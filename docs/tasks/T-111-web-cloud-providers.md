---
id: T-111
title: Hetzner and DigitalOcean in Integrations, Add server and the removal
area: web
status: todo
depends_on: [T-110, T-105]
---

# T-111: Hetzner and DigitalOcean in Integrations, Add server and the removal

## Goal

M23's dashboard part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M23):

- A team connects Hetzner or DigitalOcean in Settings → Integrations.
- It creates a server there from Add server, follows it to ready, and can delete the machine when removing the server.

## Context

- **The API:** T-110's endpoints in `docs/api/openapi.json`; its Notes give the details.
- **T-105:** Settings → Integrations, with Cloudflare's section. Hetzner and DigitalOcean are two more sections in the same style.
- **Add server today:** `servers/new`, a `FormPage`, then the host key's confirmation and the bootstrap's run on the server page.
- **The server page,** its runs, its `FailureBanner` and Retry, and its removal in the "⋯" menu.
- **apps/web/AGENTS.md:** forms, `FormSection`s, dialogs, statuses, ⌘K.

## Deliverables

1. **Integrations:** Hetzner Cloud and DigitalOcean sections, each with what it's for, the token's needed scope (Hetzner: a project token with Read & Write; DigitalOcean: a token with write), and a link to where to make one. They work like Cloudflare's.
2. **Add server:**
   - **The first section is "Where":** "A server I have" (today's form, the default), then "Create on Hetzner" and "Create on DigitalOcean" for each connected provider. Without any, a line links to Integrations.
   - **Creating asks for** the name, the region (the provider's list), the size (CPUs, memory, disk and price, at least 2 GB of memory) and shows "Ubuntu 24.04".
   - **No host key confirmation:** Zillsh made the host key. The page goes straight to the server, whose run shows each step.
   - **The server page's properties line** shows the provider, region and size for a created server.
3. **The removal:** for a created server, the dialog offers "Also delete the machine at <provider>", off by default. A provider refusal shows the API's message with the machine's id.
4. **Tests:**
   - **Unit:** each state, role and the Where choice.
   - **Browser:** a spec in its own Playwright project, last before `layout`, which:
     - connects the fake Hetzner with the dev token
     - creates a server
     - sees it reach ready
     - removes it with the machine deleted
     - DigitalOcean through unit tests only, unless time allows
   - Keep `apps/web/AGENTS.md`'s project order current.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and vitest pass.
2. **The new spec passes** with its dependencies, from a fresh stack with `cloudserver`.
3. **M23's full browser suite** runs once at the end, from a fresh stack. Record the result in Notes.
4. **Screenshots** in `test-results/T-111/`, light and dark at 1440:
   - Integrations with both providers
   - Add server's Where and its Create form
   - a created server's page
   - the removal dialog

## Out of scope

- The API (T-110).

## Notes
