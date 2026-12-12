---
id: T-083
title: Several domains per instance, each with its own certificate, in the playbooks
area: ansible
status: in_progress
depends_on: [T-082]
---

# T-083: Several domains per instance, each with its own certificate, in the playbooks

## Goal

An instance's Nginx site serves a list of domains, each either serving Odoo or redirecting to the main domain, and each with its own Let's Encrypt certificate. A certificate that fails never fails a run: each domain's result is reported. A new playbook, `instance_domains`, applies the list in seconds, without restarting Odoo.

## Context

- [Decision 0009](../decisions/0009-domains.md): points 1 to 9. Build the playbook side exactly as written.
- `infra/ansible/roles/odoo_instance/`:
  - `tasks/main.yml`: the certificate block, "Get a Let's Encrypt certificate", and the Nginx site
  - `tasks/configure.yml`: the HTTPS check
  - `tasks/remove.yml`: certbot delete
  - `templates/nginx.conf.j2`
  - `defaults/main.yml`
- `docs/architecture/playbook-contract.md` and `docs/architecture/server-layout.md`, which you own.
- **The contract rule:** never change a variable or result field the engine already uses. Add new ones.

## Deliverables

1. **A new variable for `instance_deploy`, `instance_configure` and the new playbook:** `zill_domains`, a list of `{name, redirect}`.
   - The main domain is `zill_hostname`, which stays as it is, and is always in the list with `redirect: false`.
   - When `zill_domains` is missing, the list is `[{name: zill_hostname, redirect: false}]`, so today's engine keeps working until T-084.
2. **The Nginx site** (`nginx.conf.j2`), for each domain:
   - **Port 80:**
     - answers `/.well-known/zillsh-check` with the instance's id, `text/plain`, before any redirect
     - lets certbot's challenge through
     - then redirects to HTTPS if the domain has a certificate, or else serves the domain (or redirects it to the main domain) over HTTP
   - **Port 443, only with a certificate:** a server block of its own, with its own `ssl_certificate`. It serves Odoo, or sends a 301 to `https://<main domain>$request_uri`.
   - **The main domain's redirect target** uses HTTPS only if the main domain has a certificate.
3. **Certificates, one per domain,** named after it, with `zill_tls == 'letsencrypt'`:
   - **Each domain without one** is attempted with today's certbot command, the site first served over HTTP for the challenge.
   - **`zill_renew`:** a list of domain names. Those domains get `certbot renew --cert-name <d> --force-renewal`, or a first certificate if they have none.
   - **A removed domain's certificate is deleted.** On this instance's sites, that's a certificate under `/etc/letsencrypt/live/` named like one of the instance's former domains. Keep a list of the instance's domains on the server, in its home, to know which ones were removed.
   - **A certbot failure is caught per domain:** it never fails the run.
4. **Results:** `instance_deploy`, `instance_configure` and `instance_domains` add `domains` to `result.json`, a list of:
   - `name`
   - `certificate`: `issued`, `failed` or `none`
   - `expires_at`: ISO 8601, read from the certificate with `openssl x509 -enddate`
   - `error`: certbot's first meaningful line, or null

   A team without Let's Encrypt reports `none` for each domain.
5. **The playbook `instance_domains`** takes:
   - the instance id
   - `zill_hostname`, `zill_domains` and `zill_renew`
   - `zill_tls` and `zill_tls_email`
   - what else the site template needs: the HTTP port, and whatever configure passes for the site

   It writes the site, handles the certificates, checks `nginx -t`, reloads Nginx, and writes the result. It never restarts Odoo.
6. **A fake certbot for tests,** `tests/fake-certbot.sh`:
   - It installs itself as `/usr/local/bin/certbot` on the test server, ahead of the real one on `PATH`. It needs an uninstall too.
   - **`certonly` and `renew`:** issue a self-signed certificate, 90 days, with `openssl`, into certbot's layout (`live/`, `renewal/`), for names on an allow list in `/etc/zillsh-test/certbot-allow`. Any other name fails with a certbot-like message, "DNS problem: NXDOMAIN looking up A for <name>".
   - **`delete`:** removes the certificate.
   - Document it in `infra/ansible/AGENTS.md`, next to `sample-addons.sh`.
7. **The docs:**
   - `playbook-contract.md`: the new playbook, its variables and the `domains` result
   - `server-layout.md`: each domain's server blocks, its certificate, and the check path

## Acceptance criteria

1. **`ansible-lint` passes** (production profile).
2. **By hand on the test server (24.04),** with the fake certbot and a deployed instance (`run-on-testserver.sh`):
   1. **Three domains**, with `letsencrypt` and the allow list holding two of them, one of those redirecting:
      - `instance_domains` succeeds
      - the result shows two `issued` with expiry dates, and one `failed` with the NXDOMAIN line
      - `curl -k` through the test server shows the serving domain answering Odoo over HTTPS, and the redirecting one sending a 301 to the main domain
      - the failed domain answers over HTTP
      - `/.well-known/zillsh-check` returns the instance's id on all three
   2. **Run it again:** `changed=0`.
   3. **`zill_renew` with one domain:** its expiry changes.
   4. **Remove one domain:** its certificate is gone, and the site no longer names it.
   5. **Without `zill_domains`,** a deploy behaves as today.

   Paste the trimmed outputs into the Notes.
3. **`instance-jobs.spec.ts`, the deploy spec, passes once on 24.04,** unchanged, after all the work is done, so the deploy didn't regress.

## Out of scope

- The API, the engine and the dashboard (T-084, T-085).
- Wildcard certificates, and DNS challenges.

## Notes
