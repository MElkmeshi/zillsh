---
id: T-084
title: Domains, domains runs, the DNS check and certificate expiry in the API and engine
area: api, engine
status: done
depends_on: [T-083]
---

# T-084: Domains, domains runs, the DNS check and certificate expiry in the API and engine

## Goal

An instance has a list of domains, unique across Zillsh, managed through the API. Each change queues a domains run, and each run records every domain's certificate. "Check DNS" says whether a domain reaches its instance. A daily probe reads real expiry dates and warns when automatic renewal is failing.

## Context

- [Decision 0009](../decisions/0009-domains.md): all of it.
- **T-083's playbook `instance_domains`, its variables and its `domains` result:** in `docs/architecture/playbook-contract.md`.
- **The api side:** `apps/api/src/modules/instances/` (`instances.service.ts`: `hostnameOf`, `refuseTakenHostname`, the PATCH `domain`; `entities.ts`; `dto.ts`; `permissions.ts`).
- **The engine side:** `apps/api/src/engine/` (`jobs.ts`, `processors/instance-jobs.ts`, `processors/instance-configure.ts`, `run-error.ts`).
- **Notifications:** `apps/api/src/modules/monitoring/` (`events.ts`, `alerts.service.ts`, `targets.ts` for delivery's address rules).
- **This task touches both areas,** api and engine, as T-061 did. Keep the engine's part to the job, its processor and the result.

## Deliverables

1. **The domains table** (`instance_domains`):
   - columns: id, instance, `name` (unique across Zillsh, lowercase), `main`, `redirect`, `certificate` (`none`, `issued`, `failed`), `certificate_expires_at`, `certificate_error`, `checked_at`, `check` (the last DNS check's result), created
   - **one main domain per instance,** enforced in the database
   - **the migration** gives every instance its `hostname` as its main domain
   - **`instance.hostname`** stays as the main domain's name, updated in the same transaction when the main domain changes
2. **Endpoints,** under `/teams/:teamId/instances/:instanceId/domains`:
   - **`GET`:** list
   - **`POST {name, redirect?}`:** add
   - **`PATCH /:domainId {main?, redirect?}`:** change. A main domain can't redirect.
   - **`DELETE /:domainId`:** remove. The main domain can't be removed.
   - **`POST /:domainId/renew`:** renew the certificate. Refused with 400 when the team has no Let's Encrypt.
   - **`POST /:domainId/check`:** check DNS. It answers directly and queues nothing.
   - **Rules:**
     - At most 20 domains, and a name taken by any instance is a 409 with a plain message.
     - Who may change domains follows today's rule for an instance's domain. Anyone who sees the instance may list and check.
     - Every change and every renewal queues a domains run, and Activity records it. A change while a run of this instance is queued or running gets a 409, as other instance changes do. The server must be ready: T-081's `server_not_ready`.
   - **The instance's PATCH loses `domain`.** On creation, `domain` stays as the main domain.
3. **The domains job** (`jobs.ts`, a processor):
   - It runs `instance_domains` with `zill_hostname`, `zill_domains`, `zill_renew` and the team's TLS settings.
   - It stores each domain's `certificate`, `expires_at` and `error` from the result.
   - Deploys and configures pass `zill_domains` too, and store the same result.
   - A run's failure (not a certificate's) is a normal failed run, with its notification.
4. **The DNS check:**
   - **The request:** `GET http://<domain>/.well-known/zillsh-check` from the control plane, with delivery's address rules: resolve once, no private addresses in production, 10 s, no redirects.
   - **The result:**
     - `points_here` when the body is the instance's id
     - `elsewhere`, with the addresses DNS gave
     - `not_found` when DNS has no address
     - `private` for a private address in production
     - `error`, with one plain line
   - It's stored on the domain, with `checked_at`.
5. **The daily expiry probe:**
   - **Once a day,** for each domain with an issued certificate, the control plane opens a TLS connection to `<domain>:443`, with SNI, and records the certificate's `notAfter`. Use delivery's address rules and a 10 s timeout.
   - **Fewer than 14 days left** raises `certificate.expiring` (instance, domain, expiry): in the bell and to destinations, once per domain until its expiry moves later.
   - Add the event to the destinations' event list.
6. **The contract:** `openapi.json`, `docs/api/README.md`, `docs/architecture/domain-model.md` (Domain), and the events doc.

## Acceptance criteria

1. **`tsc`, lint and the unit tests pass,** covering:
   - the rules: unique, limit, main, redirect
   - the check's outcomes, with a local HTTP responder
   - the probe's 14-day rule and once per domain
   - the migration
2. **API e2e specs, run once at the end:**
   - the domains endpoints: their rules, roles, 409s, and the queued run
   - the main domain changing `hostname`
   - the instance's PATCH no longer taking `domain`
3. **One deploy spec, once, on 24.04,** after all the work is done. It installs T-083's fake certbot on the test server, then:
   - deploys an instance with the team on `letsencrypt`
   - adds two domains, one on the allow list
   - waits for the domains run
   - sees one `issued` and one `failed`
   - checks DNS for the main domain against the test server, which should give `points_here` in development (send `Host` as the e2e examples do, or resolve `zill.test` names to the test server for the check)

   Rerun only what fails.

## Out of scope

- The dashboard (T-085).
- Wildcards, DNS challenges, and a certificate covering several domains.

## Notes

Started 17:15 UTC on 2026-12-12 (status commit), built by 17:34, done 17:56; every time below in UTC. Compose project `t-084`, this Mac's Docker Desktop (arm64).

### What was built

- **`instance_domains`** (entity `Domain`, migration `Domains1797096299326`): `name` unique across Zillsh (unique index), one main per instance (partial unique index `UQ_instance_domains_main`), and a check that the main domain never redirects. Beside the task's columns, `expiry_warned_for` (the expiry `certificate_expiring` was last raised for). `instances.domains_run_id` holds the latest domains run, so "anything running on the instance" (`UpdatesService.active`) sees it, as `restart_run_id` does for restarts.
- **The migration** gives every instance its `hostname` as main domain. Its certificate is `issued` when the team is on `letsencrypt` and the instance has a database (before T-083 a deploy on Let's Encrypt failed without its certificate), else `none`; its expiry stays null until the next run or the daily probe reads it.
- **Endpoints** under `/teams/:teamId/instances/:instanceId/domains` (`DomainsController`, `DomainsService`): GET `{domains, run}`; POST 201 `{domain, runId}`; PATCH 200 `{domain, runId}`; DELETE 200 `{runId}`; POST `…/renew` 202 `{runId}`; POST `…/check` 200 with the domain. Changes take `rolesFor('change')` (owners and admins, production included), as the instance's domain did; GET and check take every role. Each change locks the instance, refuses `removing` and `busy` (409 with `code`), checks the rules, writes, and when the instance has a database inserts the `instance_domains` run (after `lockReadyServer`: `server_not_ready`) and points `domains_run_id` at it, all in one transaction; then queues the job (ids only), records `domains.queued`, sends `changed`. Before a database, the change is stored only and the creating update applies it (`runId` null), as for repositories.
- **Instance PATCH** takes `{production?}` only: `domain` is 400 (`property domain should not exist`). Creation keeps `domain`, which becomes the main domain row; a host name that is any instance's domain is 409.
- **`instance.domains`** (`jobs.ts`: `INSTANCE_DOMAINS`, `InstanceDomainsJob {instanceId, runId, renew: domainIds}`; processor `InstanceDomains`): claims, skips a gone or removing instance, runs `instance_domains` with `zill_hostname`, `zill_domains` (main first, then by creation), `zill_renew` (names), `zill_tls`, `zill_tls_email`; records each domain's certificate, expiry and error from the result; records `domains.applied` (", N certificates failed" when some did) or `domains.failed` with `domains_failed` in the bell and to destinations.
- **Deploys and configures** pass `zill_domains` too (`domainsVars`, the main domain always present and serving). Deploys record certificates in the transaction that records the update. Configures record only `issued` entries (expiry), since `instance_configure` asks for none and reports `none` where the last run said `failed`; a renewal error on an issued certificate stays.
- **Check DNS** (`domain-check.ts`, `checkDomain`): resolves once through the injectable `DnsResolver`, refuses any private address in production (`private`, nothing contacted), GETs `http://<domain>/.well-known/zillsh-check` at the first IPv4 address (pinned lookup, own socket, no redirects, 1 KB read, 10 s in all). `points_here` when the trimmed body is the id; `elsewhere` otherwise ("Another Zillsh instance answers at this domain." for an 8-character id, else "Another site answers at this domain (HTTP 404)."); `not_found` for ENOTFOUND/ENODATA/no address; `error` with one line ("DNS didn't answer for this domain. Try again later.", "203.0.113.5 refused the connection on port 80.", "Could not connect to … on port 80.", "No answer on port 80 in 10 seconds."). Stored with `checked_at`.
- **The daily probe** (`certificate-probe.ts`, `CertificateProbe.probeAll`; engine job `certificates.probe`, scheduler `certificates-probe` every 24 h): every `issued` domain of a team on `letsencrypt`, instance not removing, 10 at a time. `readCertificateExpiry` resolves with delivery's `resolveHost` (no private address in production), connects TLS to the address with SNI, accepts any certificate but only one valid for the name (`checkServerIdentity`), 10 s. Stores the expiry (only while still `issued`); below 14 days, and only for an expiry later than `expiry_warned_for`, claims the warning atomically in Postgres and raises `certificate_expiring` (warning, link `…/instances/:id/domains`): "Certificate of www.acme.test (shop) expires on 2027-01-10: automatic renewal is failing" ("expired on …: automatic renewal failed" once past). A domain it can't read is logged and retried the next day.
- **Docs:** `docs/api/README.md` (a Domains section, PATCH, 409s), `docs/api/events.md` (activity kinds, toasts, `changed` `domains`), `docs/architecture/domain-model.md` (Domain, glossary, kinds, roles, rules), `openapi.json` regenerated.

### Decisions

- **The notification kind is `certificate_expiring`,** not `certificate.expiring`: every notification kind and destination event is snake_case (`update_failed`, `server_ready`), and dotted names are Activity's. Also **`domains_failed`** for a failed domains run, which the task asks to notify like any failed run: `runFailed` maps playbooks to kinds, and none fit.
- **`activity` changes:** `domains.queued`, `domains.applied`, `domains.failed` (a `domains` filter group, derived); `domains.applied` and `domains.failed` toast. `changed` `domains` carries the instance's id.
- **The URL turns `https` only once the main domain's certificate is `issued`** (T-083's rule), from `usage.ts`'s `main_certificate`.
- **Renew needs a database** (409 `no_database`): there is no site to renew for before one.
- **Checking queues nothing and needs no lock**, so it works while a run is going.
- **`CertificateProbe` lives in the api's instances folder but is provided by `EngineWorkersModule`,** which runs it. Importing `InstancesModule` into the workers changed Nest's module order, and with it the order of every path in `openapi.json`.
- **A restore doesn't wait for domains runs,** nor did I add that: `instance_restore` doesn't touch the site, and one run at a time per server already serialises them. Domain changes do wait for a running restore (the instance's status).

### Criteria

1. **`tsc`, lint, unit tests:** `tsc --noEmit` clean, `oxlint --type-aware --deny-warnings` "Found 0 warnings and 0 errors" (211 files), last at 17:33. Unit specs, 17:34:25: `domain-rules.spec.ts` 8 (unique and limit messages, main and redirect rules, `ownDomain`, order, `domainsVars`, the result reader, the probe's 14-day rule and once per expiry), `domain-check.spec.ts` 9 (a local HTTP responder for `points_here`, `elsewhere` including a 301 not followed, `not_found`, `private` without connecting, `error` for refused, timeout and DNS failure, IPv4 first; a local TLS server with an openssl certificate for the expiry, another name refused, private refused in production), `events.spec.ts` 4, `instance-restart.spec.ts` 5 (configure passes `zill_domains` and records only issued). The migration is covered in `domains.e2e-spec.ts` (undo, rerun, every instance's main domain and certificate). **Pass.**
2. **API e2e, once, 17:34:25 to 17:34:34:** `domains.e2e-spec.ts` 13 of 13, `destinations.e2e-spec.ts` 10 of 10 (its migration test now undoes `Domains` too), `instances.e2e-spec.ts` 25 of 26. The failure was "lists an SSH repository's branches with its deploy key", `ssh: Could not resolve hostname testserver`: the test server wasn't up yet. Rerun of that file alone after the deploy spec, 17:55:20, 26 of 26. **Pass.**
3. **Deploy spec, once:** `instance-domains.spec.ts` on a fresh Ubuntu 24.04 test server, under `caffeinate -i`, 17:34:53 to 17:55:07 (1213 s), 1 of 1, first run. **Pass.** The fake certbot was installed allowing `domains.zill.test` and `www.domains.test`; the team on `letsencrypt`; instance `domains`, Odoo 17.0, no repositories.
   - Bootstrap 17:34:56 to 17:40:19; the creation's deploy 17:40:20 to 17:54:51: main domain `issued`, expiry 2027-03-12 (90 days), URL `https://domains.zill.test`.
   - Added `www.domains.test` (domains run 17:54:51 to 17:54:55), then `shop.domains.test` (17:54:56 to 17:55:00): `www` `issued`; `shop` `failed`, "DNS problem: NXDOMAIN looking up A for shop.domains.test - check that a DNS record exists for this domain", the run a success, Activity "Domains of domains applied, 1 certificate failed".
   - Check DNS for `domains.zill.test`, its name resolved to the test server through the stubbed `DnsResolver`: `points_here`, addresses the test server's.
   - The probe read both issued certificates over TLS from the test server, and stored the expiry it served; no warning.
   - Renew certificate on `www` (17:55:01 to 17:55:05): a later expiry.

### For T-085 (the dashboard)

- Regenerate the client from `openapi.json`: new `DomainDto`, `DomainsDto`, `DomainsRunDto`, `DomainChangeDto`, `DomainRunDto`, `DomainCheckDto`, `NewDomainDto`, `ChangeDomainDto`; `UpdateInstanceDto` has `production` only, so the instance page's domain field goes.
- Refetch `GET …/domains` on `changed` `domains` with the instance's id; `changed` `instance` comes too when the main domain changes or a run ends (host name, URL). Disable changes while `run.status` is `queued` or `running`, and show `run.error` for a failed run.
- 409s: `code` `busy`, `removing`, `server_not_ready`, `no_database` (renew); a taken name and the 20-domain limit have no `code`, show `message` as is. 400 messages are plain sentences for the main-domain rules.
- `certificate`: `issued` with `certificateError` means a renewal failed and the old certificate is served; `failed` means HTTP only. Renew is for owners and admins on teams with Let's Encrypt (400 otherwise).
- Check DNS answers in up to 10 s: show a spinner. `check.message` is one sentence, ready to show; `addresses` is what DNS gave.
- New notification kinds in the bell and in destinations' event choices: `domains_failed`, `certificate_expiring` (link `…/instances/:id/domains`). Toasts: `domains.applied`, `domains.failed`.

### Follow-ups

- **Existing destinations don't get the two new kinds:** their `events` stay as chosen. A destination that took every failure should probably take these too; that's a data change I didn't make.
- **Instances migrated as `issued`** have no expiry until their next run or the first probe.
