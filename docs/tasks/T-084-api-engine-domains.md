---
id: T-084
title: Domains, domains runs, the DNS check and certificate expiry in the API and engine
area: api, engine
status: in_progress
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
