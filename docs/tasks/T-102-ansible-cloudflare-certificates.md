---
id: T-102
title: Certificates through Cloudflare's DNS
area: ansible
status: in_progress
depends_on: []
---

# T-102: Certificates through Cloudflare's DNS

## Goal

M21's playbook part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M21):

- A domain whose zone is on Cloudflare gets its certificate with certbot's `dns-cloudflare` plugin instead of the HTTP check. That works with Cloudflare's proxy on.
- The token is on the server only during the run.

## Context

- **The design:** decision 0012, M21, points 3 and 5.
- **The domains today** ([decision 0009](../decisions/0009-domains.md)):
  - `infra/ansible/roles/odoo_instance/tasks/domains.yml`, which serves each uncertified domain over HTTP for certbot first, then runs certbot per domain
  - `delete_certificates.yml`
  - the `instance_domains` playbook and the deploy that do the same
  - A certbot failure never fails a run: the result says which domains got certificates.
- **certbot** is installed by `odoo_deps` (`certbot`, `python3-certbot-nginx`).
- **The fake certbot:** `infra/ansible/tests/fake-certbot.sh` stands in for certbot on the dev test server. See "Fake certbot" in `infra/ansible/AGENTS.md`.
- **The contract:** `docs/architecture/playbook-contract.md`, which is yours. Secrets arrive in `vars.json` (0600) and every task that handles one sets `no_log: true`.

## Deliverables

1. **The plugin:** `odoo_deps` installs `python3-certbot-dns-cloudflare` with certbot.
2. **The new variables** for `instance_domains` and the deploy, in the contract:
   - Each domain gets a `challenge`, `http` (today's, the default) or `cloudflare`.
   - `cloudflare_token` is a secret, `no_log`, required only when some domain's `challenge` is `cloudflare`.
3. **A `cloudflare` domain:**
   - **The credentials file:** a root-only file (0600, in a 0700 folder) holds `dns_cloudflare_api_token = …`. It is removed at the end of the run whatever happened (`block`/`always`), and never logged.
   - **The certificate:** `certbot certonly --dns-cloudflare --dns-cloudflare-credentials <file> --no-autorenew --cert-name=<domain> -d <domain>`, with the other options the HTTP path already uses (email, agree, non-interactive).
   - **Renewing** forces the same.
   - It doesn't need the HTTP site first.
   - **A failure** is recorded per domain, as today.
   - **The certificate** is in certbot's usual place, so the Nginx site is the same.
4. **The fake certbot accepts the DNS path:**
   - It checks that `--dns-cloudflare-credentials` names a file that exists, has mode 0600 and holds a `dns_cloudflare_api_token` line.
   - It records in its log that the certificate came by DNS, so specs can tell.
   - It issues as for HTTP, for allowed names.
5. **The contract and `infra/ansible/AGENTS.md`** say all this.

## Acceptance criteria

1. **ansible-lint** reports 0 failures.
2. **By hand, on the test server** (as T-092 did), with the fake certbot, each passes:
   - A run with one `http` and one `cloudflare` domain issues both, and the fake certbot's log shows the DNS one came by DNS.
   - The credentials file is gone after the run, both after success and after a failed certbot.
   - Renewing a `cloudflare` domain works.
   - A run without `cloudflare_token`, but with a `cloudflare` domain, fails that domain plainly without failing the run.
   - The token never appears in the run's output: grep for it.
3. **The engine's deploy spec for domains,** `apps/api/src/engine/processors/instance-domains.spec.ts`, still passes with only `http` domains. Run it once at the end.

## Out of scope

- Choosing which domains use Cloudflare: the engine does that in T-104.
- The fake Cloudflare API (T-103).

## Notes
