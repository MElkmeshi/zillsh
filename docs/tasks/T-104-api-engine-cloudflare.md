---
id: T-104
title: The team's Cloudflare token, DNS-01 runs, their renewals, and Check DNS behind the proxy
area: api, engine
status: in_progress
depends_on: [T-102, T-103]
---

# T-104: The team's Cloudflare token, DNS-01 runs, their renewals, and Check DNS behind the proxy

## Goal

M21's control-plane part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M21):

- A team can add a Cloudflare API token.
- Each domains run proves the team's domains in its zones through Cloudflare's DNS, and Zillsh renews those certificates itself.
- Check DNS recognizes a domain behind Cloudflare's proxy and says what to do.

## Context

- **The design:** decision 0012, M21, all points. Read them first.
- **T-102's Notes:** the playbook variables (`challenge` per domain, `cloudflare_token`) and what the result reports.
- **T-103's Notes:** the fake API, `ZILL_CLOUDFLARE_API_URL`, the dev token and the zone `cf.zill.test`.
- **The domains:** [decision 0009](../decisions/0009-domains.md).
  - `apps/api/src/modules/instances/domains.controller.ts` and `domain-check.ts`: Check DNS.
  - The engine's domains processor, and `instance-domains.spec.ts`, its deploy spec.
  - The daily certificate expiry check and `certificate_expiring` (point 10).
- **Secrets:** the secret encryption provider (T-009), used by server keys and backup storages (T-093's `backup-storages` module is the closest example). Secrets never go in logs, errors, job payloads or command lines. The engine reads the token from the database at run time and puts it in `vars.json`.
- **Roles:** whoever may change the team's settings (`lib/roles.ts` mirrors the API's table).

## Deliverables

1. **`team_integrations`** (migration and entity):
   - its columns: team, kind (`cloudflare` now; M23 adds `hetzner` and `digitalocean`), the token (encrypted), the last test's result and time, and for Cloudflare the zone names the last test found
   - one row per team and kind
   - every query scoped to the team
2. **The endpoints,** under `/teams/:teamId/integrations`, in openapi.json:
   - **List:** the team's integrations, without tokens (a stored secret is never shown again).
   - **Add or replace Cloudflare's token:** it tests the token first and refuses one that fails.
   - **Test:** calls `tokens/verify`, then lists the zones, and records both.
   - **Remove:** after it, the team's domains go back to the HTTP check at their next run. Their certificates stay until they expire or are renewed.
   - **Owners and admins only,** as other team settings are.
   - **Every Cloudflare call** goes to `ZILL_CLOUDFLARE_API_URL`, or the real API when unset, with a 10 s timeout. A failure is named plainly ("Cloudflare refused the token", "Cloudflare didn't answer") without the token.
3. **Domains runs and deploys:**
   - **The zones:** with a Cloudflare integration, the engine lists its zones at run time. A domain whose name equals a zone or ends in `.<zone>` (the longest match wins) gets `challenge: cloudflare`; the others get `http`.
   - **The token** goes in `vars.json` only when some domain needs it.
   - **If the zone listing fails,** every domain falls back to `http`, and the run's log says why.
   - **Each domain records** how its certificate was proven (`http` or `cloudflare`), for the dashboard.
4. **Renewals:** the daily expiry check queues one domains run per instance, renewing its `cloudflare` domains with less than 30 days left. It never queues a second while one is queued or running.
5. **Check DNS behind the proxy:**
   - **The ranges:** pin Cloudflare's published ranges (https://www.cloudflare.com/ips-v4 and ips-v6) in the code, with the date copied. Fetch them now if you can; otherwise use these and say so in Notes:
     - IPv4: 173.245.48.0/20, 103.21.244.0/22, 103.22.200.0/22, 103.31.4.0/22, 141.101.64.0/18, 108.162.192.0/18, 190.93.240.0/20, 188.114.96.0/20, 197.234.240.0/22, 198.41.128.0/17, 162.158.0.0/15, 104.16.0.0/13, 104.24.0.0/14, 172.64.0.0/13, 131.0.72.0/22
     - IPv6: 2400:cb00::/32, 2606:4700::/32, 2803:f800::/32, 2405:b500::/32, 2405:8100::/32, 2a06:98c0::/29, 2c0f:f248::/32
   - **When every address DNS gives is Cloudflare's** and the check doesn't reach the instance, the answer is a new one, "Behind Cloudflare's proxy". It carries the addresses and a hint:
     - with the team's token covering the domain: its certificate comes through Cloudflare's DNS at the next domains run
     - otherwise: set the record to "DNS only" until the certificate is issued, or add a Cloudflare token in Settings → Integrations
   - **When the check does reach the instance,** it stays "Points here", with a `proxied` flag.
6. **Tests:**
   - **Unit:** zone matching, the range check (v4 and v6), each Check DNS answer, the renewal queueing, the token never in logs or errors, and the integration endpoints.
   - **API e2e** for the endpoints against the fake API.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and the unit tests pass.
2. **The API e2e** passes. Run it once at the end.
3. **The engine's deploy spec** `instance-domains.spec.ts` passes once, with the fake API and the fake certbot. Extend it with a `cf.zill.test` domain issued through the DNS path: the fake certbot's log says so, and the domain records `cloudflare`.
4. **openapi.json** is regenerated.

## Out of scope

- The dashboard (T-105).
- Hetzner and DigitalOcean (M23).

## Notes
