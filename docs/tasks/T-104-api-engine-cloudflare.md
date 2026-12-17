---
id: T-104
title: The team's Cloudflare token, DNS-01 runs, their renewals, and Check DNS behind the proxy
area: api, engine
status: done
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

### What was built

- **`team_integrations`** (migration `Integrations1797519737908`, entity `TeamIntegration` in `modules/integrations/entities.ts`): id, team (cascade), kind (`cloudflare`), token (SecretBox, encrypted), `tested_at`, `test_error` (null when the last test passed), `zones` (jsonb, the zone names the last test found), `added_at`. A unique index on (team, kind). Every query is by the team, or by the id of a row just found by it.
- **The same migration** adds `instance_domains.certificate_challenge` (`http`, `cloudflare` or null), and sets it to `http` for every certificate already `issued`: before M21, all were proven over HTTP.
- **`modules/integrations/`:** the module, controller, service and DTOs; `cloudflare.ts`, the client (`verifyToken`, `listZones`, `zoneOf`, `CloudflareApi`); `challenges.ts`, `DomainChallenges.forRun`, which the engine calls at each run.
- **`ZILL_CLOUDFLARE_API_URL`** is read in `src/config/config.ts` (`cloudflareApiUrl`), since both the API's endpoints and the engine's runs call Cloudflare through the one `CloudflareApi`. Unset or empty: `https://api.cloudflare.com/client/v4`. It must be an http(s) URL without credentials, query or fragment, or the API stops naming the variable, never its value. A final slash is dropped. Listed in `docs/api/README.md`, "Running the API".
- **The engine:** `InstanceDomains` (domains runs) and `InstanceUpdate` (deploys) ask `DomainChallenges` for each domain's `challenge` inside the run's `prepare`, so a failure there is the run's, and log lines go to the run's log. `EngineWorkersModule` imports `IntegrationsModule`.
- **Renewals:** `CertificateProbe.queueRenewals()`, run by the engine's daily `certificates.probe` job right after `probeAll()`.
- **Check DNS:** `modules/instances/cloudflare-ranges.ts` and `behindProxy()` in `domain-check.ts`.
- **`UpdatesService.active`'s query** moved, unchanged, into an exported `runsOn(manager, instance)` in `updates.service.ts`, which `active` calls and the renewals use.
- **Docs:** `docs/api/README.md` (a new "Integrations" section; Domains: `certificateChallenge`, `check`'s new fields; the variable), `docs/architecture/domain-model.md` (glossary, the entity, the Domain row, the roles table), `apps/api/AGENTS.md` (the module list), and `openapi.json`, regenerated.

### For T-105: the endpoints

All under `/teams/:teamId/integrations`, cookie session, JSON. Tag `integrations` in openapi.json.

| Method and path | Body | Answers |
|---|---|---|
| `GET /integrations` | | 200 `IntegrationDto[]`, sorted by kind; `[]` when the team has none |
| `PUT /integrations/cloudflare` | `{token}` | 200 `IntegrationDto`: added, or replaced. 400: `token` missing, not a string, longer than 255, not printable ASCII without spaces (message `token must be a Cloudflare API token: printable characters without spaces`), or an unknown field. 422: the test failed, nothing stored, `message` is the failure (below) |
| `POST /integrations/cloudflare/test` | | 200 `IntegrationDto`, whether the test passed or not: read `testError`. 404 without a token |
| `DELETE /integrations/cloudflare` | | 204. 404 without a token |

**`IntegrationDto`:** `{kind, testedAt, testError, zones, addedAt}`.

- `kind`: `"cloudflare"`.
- `testedAt`: ISO time of the last test: the add or replace, then each Test.
- `testError`: null when the last test passed, else one of the failure messages below.
- `zones`: e.g. `["cf.zill.test"]`, lower-case and sorted; `[]` when the last test failed. A token that passes and sees no zone is accepted, with `[]`.
- `addedAt`: when this token was added or replaced.
- There is no token field, in any answer, ever.

**The failure messages,** exactly (422's `message`, and `testError`):

- `Cloudflare refused the token`: a 4xx other than 429, `success` not `true`, or `tokens/verify` saying the token isn't `active`
- `Cloudflare didn't answer`: no answer in 10 s, no connection, or a redirect
- `Cloudflare is limiting requests: try again in a few minutes`: 429
- `Cloudflare answered with HTTP <status>`: any other status, e.g. `Cloudflare answered with HTTP 503`
- `Cloudflare's answer wasn't understood`: a 2xx that isn't the JSON expected

**Roles:** owners and admins may use all four. **A developer gets 403 on every one, the list included,** so a developer sees nothing of the integrations: not whether a token exists, nor its zones. Another team's id gets 404, as everywhere. Zillsh has three roles, owner, admin and developer: there is no viewer.

What a developer can still read, for the Domains tab: each domain's `certificateChallenge`, and the stored Check DNS with its `hint` (below), which say what the last run and the last check found, never the token.

**Live changes and Activity:** adding, testing and removing a token record nothing and send no `changed` frame. The page refetches after its own calls.

### For T-105: a domain's new fields

**`certificateChallenge`** on `DomainDto`: `"http"`, `"cloudflare"` or `null`.

- How certbot proved the certificate the last time it got or renewed it. Null without a certificate (`none`, `failed`).
- It changes only when certbot got a certificate in that run: a first certificate, or a renewal without error. A run that only keeps a certificate keeps the value. So after the token is removed, a `cloudflare` certificate still says `cloudflare` until its renewal over HTTP makes it `http`.
- Certificates issued before T-104 are `http`.

**`check`** gains two fields: `{result, addresses, message, proxied, hint}`.

- `result` has a new value, `behind_cloudflare`. The others are unchanged: `points_here`, `elsewhere`, `not_found`, `private`, `error`.
- `proxied` (boolean): DNS gave addresses, and every one is in Cloudflare's published ranges.
- `hint` (string or null): set only with `behind_cloudflare`.
- Checks stored before T-104 are read with `proxied: false` and `hint: null`.

**When:**

| What the check found | `result` | `proxied` | `hint` | `message` |
|---|---|---|---|---|
| Every address is Cloudflare's, and the instance answered | `points_here` | true | null | null |
| Every address is Cloudflare's, and the check didn't reach the instance (what would be `elsewhere` or `error`) | `behind_cloudflare` | true | one of the two below | what happened, as before: `Another site answers at this domain (HTTP 526).`, `No answer on port 80 in 10 seconds.`… |
| Any address isn't Cloudflare's, or none | as before | false | null | as before |

**The hint,** exactly one of two sentences:

- **The team's token covers the domain** (a zone from the token's last test equals the domain or ends it, `.<zone>`):
  `The team's Cloudflare token can edit this domain's zone: its certificate comes through Cloudflare's DNS at the next domains run.`
- **Otherwise** (no token, a token whose zones don't hold it, or a failed last test, which leaves no zones):
  `Set this record to "DNS only" in Cloudflare until its certificate is issued, or add a Cloudflare token that can edit its zone in Settings → Integrations.`

The hint is fixed when Check DNS runs and stored with the check. After a token is added, Check DNS again to get the first hint.

### How the runs use the token

- **At each domains run and each update** of a team on Let's Encrypt with a token, the engine lists the token's zones (`GET /zones?page=N&per_page=50`, following `result_info.total_pages`, at most 50 pages).
- **Each item of `zill_domains`** gets `challenge`: `cloudflare` when its name equals a zone or ends in `.<zone>`, the longest zone winning, and `http` otherwise.
- **`zill_cloudflare_token`** (the contract's name, not the task's `cloudflare_token`) is in `vars.json` only when some domain is `cloudflare`. The token is decrypted in the run's `prepare`, and goes nowhere else: not the job's payload, a log line, an error, an event or the run's stored output or result.
- **The run's log** says which domains go through DNS: `Zillsh: proven through Cloudflare's DNS: www.cf.zill.test.`
- **If the listing fails,** every domain is `http` for that run, no token is passed, and the log says why: `Zillsh: the Cloudflare token's zones could not be listed (Cloudflare refused the token), so every domain is proven over HTTP in this run.`
- **Without Let's Encrypt or without a token,** Cloudflare isn't called and every domain is `http`.
- **`instance_configure`, `instance_stop` and `instance_start`** get no `challenge`: the contract says they check it and ignore it.

### Renewals, and never a second domains run

- **After the daily probe,** `queueRenewals()` selects the instances with a domain whose **recorded** `certificate_challenge` is `cloudflare`, `issued`, expiring in fewer than 30 days (expired ones included), on a team on Let's Encrypt. It does so whatever the domain's challenge would be now, the token removed included.
- **For each instance,** one domains run, `renew` holding all its due domains' ids, so they go in `zill_renew`. The run decides each domain's challenge from the zones as usual: with the token, DNS again; without it, HTTP, which T-102's playbook moves back to certbot's timer, and the domain then records `http`.
- **The run** has no creator (`created_by` null). Activity records `domains.queued`, actor null: `Renewal of 1 certificate through Cloudflare's DNS queued for shop`, or `Renewal of 2 certificates…`, and `changed domains`.
- **Never a second:** each instance is handled in its own transaction that first locks the instance's row (`SELECT … FOR UPDATE`), the lock every domain change and update takes (`DomainsService.apply`, `UpdatesService.lock`). Under that lock it runs `runsOn`, `UpdatesService.active`'s query, which is true while the instance's `domains_run_id` run, or an update, a settings run, a restart or a backup, is queued or running, or the instance is creating, updating or removing. Only then does it insert the run and set `domains_run_id`, in the same transaction. A concurrent change or a second probe waits for the lock and then sees the queued run. The job's id is the run's id. The e2e shows 0 queued while the run is queued, and while it is running.
- **Skipped until the next day:** an instance on which anything runs, one without a database (`current_update_id` null), and one whose server is `new` (waiting for its bootstrap). The renewal starts 30 days ahead, so a day's wait is harmless.
- **A renewal over HTTP that fails** (a domain behind the proxy after the token was removed) leaves the certificate `issued` with the error and still `cloudflare`, so the next day tries again; `certificate_expiring` warns at 14 days as before.

### Check DNS's ranges

Pinned in `apps/api/src/modules/instances/cloudflare-ranges.ts` with the comment "Cloudflare's published ranges as of 2026-12-14 (decision 0012)". **Not fetched:** the coordinator said not to fetch from the internet, so they are the task's lists, copied: 15 IPv4 and 7 IPv6 ranges. An IPv4 address inside IPv6 (`::ffff:104.16.132.229`) counts. Check DNS calls nothing but the domain: whether the token covers a domain comes from the zones stored by its last test, not from Cloudflare.

### Decisions (the smallest option, where the task left it open)

1. **`PUT …/integrations/cloudflare`** adds or replaces, one path for both, with a 200. A failed test is 422, as a backup storage's refused test write is.
2. **Test answers 200 with the integration,** passed or not. A failed test empties `zones`. A test's result is stored only if the token wasn't replaced while it ran.
3. **The token's rule** is the playbooks' (printable ASCII, no spaces), at most 255 characters.
4. **`tokens/verify` must also say `active`** when it gives a `result.status`: Cloudflare documents `active`, `disabled` and `expired`, and a token that isn't active can't edit DNS. Not checked against the real API (follow-up 1).
5. **The zones are stored only by tests;** runs list them live and store nothing.
6. **No Activity and no live change** for integrations, as the task asked for none.
7. **A team without Let's Encrypt** never calls Cloudflare at a run: it gets no certificates.
8. **`behind_cloudflare`** replaces `elsewhere` and `error` only, and keeps their `message`. `not_found` and `private` have no addresses to judge.
9. **At most 50 pages of 50 zones** (2,500). A token that sees more is cut short.

### Follow-ups, proposed

1. **The real Cloudflare API never ran:** no real token or account, as the rules require. Watch the first real `tokens/verify`, zone listing, issue and renewal.
2. **Cloudflare's ranges change rarely, but they change.** Someone should compare them with https://www.cloudflare.com/ips-v4 and ips-v6 now and then, and update both lists with the date.
3. **The hint uses the zones of the token's last test.** A zone added to the token since gets the "DNS only" hint until someone presses Test. Check DNS could list the zones live, at the cost of a Cloudflare call per check.
4. **A live `changed` kind for integrations** (`integration`), if T-105 wants other tabs to refresh: a change to `kinds.ts` and `events.md`.
5. **`test/update.e2e-spec.ts` fails from today on, on `main` too.** Its status.json says `startedAt: '2026-12-14T17:52:21Z'`, and `UpdateService` treats a run older than 3 hours as stale, so two tests get 202 and 409 where they expect 409 and 400. T-104 changes neither the spec nor `modules/about/`. The fix is a `startedAt` near the test's own time: a small api task.

### Checks

Every command ran as `docker compose -p t-104 -f compose.dev.yml run --rm -T dev sh -c 'cd apps/api && …'`, on 2026-12-17 (UTC).

1. **`tsc`, lint and unit tests: pass.**
   - On the final code, 15:28:58 to 15:29:05: prettier clean, `tsc --noEmit` clean, oxlint "0 warnings and 0 errors" on 264 files.
   - The unit suite, once: `vitest run src/` without the six deploy specs (`instance-jobs`, `backup-jobs`, `server-bootstrap`, `instance-configure`, `instance-domains`, `instance-tools`). **52 files, 337 tests passed**, 145 s, 15:17:59 on.
2. **The API e2e: passes for T-104, with 3 failures from elsewhere.** `vitest run test/` once, on a fresh stack (`down -v`, then `up -d --wait postgres redis fakeapis testserver s3`), 15:17:01, 58 s: **22 files, 195 tests: 192 passed, 3 failed.**
   - `integrations.e2e-spec.ts` (new), 8 of 8: the roles, the token's rules, adding, testing, replacing and removing against the fake API, how each domain's proof is recorded, the renewal queueing (one run for two due domains, none while a run is queued or running or an update is queued, none with `tls: none`), and the token in no table nor in the process's output.
   - `domains.e2e-spec.ts` 14 of 14, `backup-storages` 9 of 9, `destinations` 11 of 11, with the new migration counted.
   - **The failures, none T-104's:** `devtools.e2e-spec` "caught mail", the known one from T-048, T-049, T-052, T-089 and T-100 (a brand-new test server has no Mailpit before a bootstrap). And `update.e2e-spec`'s two, follow-up 5. Not rerun: no T-104 change touches them.
3. **The deploy spec: passes.** `vitest run src/engine/processors/instance-domains.spec.ts`, on a fresh stack, 15:23:58, 278 s: **2 of 2 passed**.
   - The new test adds the dev token from `ZILL_DEV_CLOUDFLARE_TOKEN` (zones `["cf.zill.test"]`), then `www.cf.zill.test`. The run's log says `Zillsh: proven through Cloudflare's DNS: www.cf.zill.test.`, `fakeCertbot('log')` has `issued www.cf.zill.test by dns-cloudflare`, and the domain is `issued`, `cloudflare`. With its expiry set 10 days ahead, `queueRenewals()` queues 1 run, and the log has `renewed www.cf.zill.test by dns-cloudflare`; the expiry is 90 days ahead again, still `cloudflare`. The other domains stay `http`.
   - **The first run of it failed** (15:11:19, 2 of 2 failed): Postgres refused `recordCertificates`' new statement ("inconsistent types deduced for parameter $3"), so the update's last transaction failed and the instance stayed `creating`. Fixed in 0ff2e1c, `$3::varchar`. Only this spec was rerun, and the API suites ran after the fix.
   - **The token shows nowhere:** 0 lines with it in the spec's whole output, and in the e2e and unit output; 0 rows of `runs` with it in `log` or `result`, and 0 rows of `team_integrations` with it as text (it is stored encrypted). The API ran inside the tests, so their output is the API's log.
4. **openapi.json: regenerated** with `pnpm openapi`, in e1a6e75: `/teams/{teamId}/integrations` and `/teams/{teamId}/integrations/cloudflare` (`put`, `delete`), `/teams/{teamId}/integrations/cloudflare/test`, `IntegrationDto`, `CloudflareTokenDto`, and the domain's new fields.
