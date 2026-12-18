---
id: T-110
title: Hetzner and DigitalOcean: connect, create a server, remove it
area: api, engine
status: done
depends_on: [T-104, T-109]
---

# T-110: Hetzner and DigitalOcean: connect, create a server, remove it

## Goal

M23's control-plane part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M23):

- A team connects Hetzner Cloud or DigitalOcean with an API token.
- Zillsh can create a server there, with its keys and firewall, then bootstrap it.
- Removing it can also delete the machine.

## Context

- **The design:** decision 0012, M23, all points. Read them first.
- **T-104:** the `team_integrations` table and endpoints, built for Cloudflare. Hetzner and DigitalOcean are new kinds in the same table and endpoints.
- **T-109's Notes:** the fake APIs, the env names, and `cloudserver`.
- **Servers today:**
  - `apps/api/src/modules/servers/`: add, edit, remove
  - the server's key pair (encrypted), its trusted and scanned host keys, and its status
  - the bootstrap job and its runs
  - `docs/architecture/domain-model.md`'s Server row
  - Adding a server today scans its host key, which the user confirms. A created server skips that: its host key is the one Zillsh made.
- **Jobs:** `apps/api/src/engine/jobs.ts`, whose job names and payloads are yours as engine. No secret goes in a payload: the engine reads the token from the database.

## Deliverables

1. **One provider interface** with a Hetzner and a DigitalOcean implementation, each in its own file. They cover:
   - testing a token
   - listing regions and sizes (sizes of at least 2 GB of memory)
   - creating a machine with user data and a firewall
   - reading its state and IPv4
   - deleting it and its firewall
   - **Base URLs** come from `ZILL_HETZNER_API_URL` and `ZILL_DIGITALOCEAN_API_URL`, or the real ones when unset.
   - **Every call** has a timeout. A failure is named plainly without the token: "Hetzner refused the token", "DigitalOcean has no size s-1vcpu-2gb in fra1".
2. **Integrations:** `hetzner` and `digitalocean` kinds in T-104's endpoints: add or replace (tested first), test and remove. Remove is refused while servers created through it still exist.
3. **Catalog endpoints** for a connected provider: regions, and the sizes in a region (name, CPUs, memory, disk, monthly price if the API gives it).
4. **Creating a server:**
   - **`POST`** with the provider, name, region and size. Same roles as adding a server.
   - **The keys:** it makes the server's SSH key pair and an ed25519 host key pair, stores them as any server's (the host key as trusted), and builds the `#cloud-config` (root's authorized key; `ssh_keys` with the host key).
   - **The job** creates the firewall (22, 80, 443) and the machine, polls until it runs with an IPv4, records the address, waits until SSH answers with that host key, then queues the bootstrap as today.
   - **Each step** shows in the server's run log, with no secret in it.
   - **A failure** marks the server failed with the step. Retry, as for a failed bootstrap, goes on from where it stopped: it never creates a second machine.
   - **The server records** its provider, the provider's id, its region and its size, for the dashboard.
5. **Removing:**
   - The removal takes an option to delete the machine and its firewall at the provider, off by default.
   - If the provider refuses, the server is still removed from Zillsh, and the answer says so with the machine's id.
6. **Tests:**
   - **Unit:** each provider's calls against recorded answers, the cloud-config, the roles, retry without a second machine, and removal with and without deleting.
   - **The engine's deploy spec:** with the fake APIs and `cloudserver`, a server created on each provider bootstraps to ready; then it is removed with the machine deleted. One provider end to end and the other through unit tests is enough if time is short; say which.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and the unit tests pass.
2. **The API e2e** passes. Run it once at the end.
3. **The deploy spec** passes once.
4. **openapi.json** is regenerated, and the domain model's Server row has the new fields.

## Out of scope

- The dashboard (T-111).
- DNS automation, snapshots and costs: still on the roadmap.

## Notes

**Times (UTC):** started 2026-12-18 07:16, done 08:20.

**What was built:**

- **Providers** (`apps/api/src/modules/integrations/`): `cloud-provider.ts` holds the interface (`CloudProvider`), the shared request helper and `ProviderError`; `hetzner.ts` and `digitalocean.ts` implement it; `cloud-providers.ts` builds both from `ZILL_HETZNER_API_URL` and `ZILL_DIGITALOCEAN_API_URL` (the real APIs when unset). Node's `fetch`, no new dependency. Every call has a 15 s timeout (`AbortSignal.timeout`), `redirect: 'error'`, and a failure named without the token. Lists are paged: Hetzner 50 a page following `meta.pagination.next_page`, DigitalOcean `per_page=200` while `links.pages.next` is set, asking the next page by number, never following that URL (so the token only goes to the configured API).
- **Integrations:** `hetzner` and `digitalocean` are new kinds in `team_integrations`, on T-104's endpoints.
- **Servers:**
  - A new status, `creating`.
  - Six columns in migration `CloudProviders1797612000000`: `provider`, `provider_id`, `provider_firewall_id`, `region`, `size`, and `host_private_key`, which is encrypted and nulled once the machine is created.
  - `POST /servers/create`; Retry through `POST …/bootstrap`; `DELETE` with `deleteMachine`.
- **Engine:** the `server.create` job (`server-create.ts`) and `cloud-config.ts`. On success it queues `server.bootstrap` as before.

**Decisions, and why:**

- **One run, `server_create`, no playbook.** Each step is a `Zillsh:` line in its log; the step that fails is named ("Zillsh: creating the machine failed: …"). On success the job queues a separate `server_bootstrap` run, so the bootstrap is the one we have, untouched.
- **Retry is the existing `POST …/bootstrap`.** For a created server with no successful `server_create` run it queues `server.create` again; once created, it bootstraps as for any server. The job goes on from the ids recorded: the firewall id and the machine id are written the moment each create returns, so a retry never creates either twice. A recorded machine that answers 404 fails the run: "Hetzner has no machine 60000001 any more. Zillsh doesn't create another: remove this server, and create a new one."
- **"Created"** means a successful `server_create` run exists. Until then `PATCH` is refused (409), as a created server's connection is Zillsh's to set.
- **The host key:** Zillsh makes an ed25519 pair, stores the public half as the trusted `host_key` (so `hostKeyFingerprint` shows from the start, and no scan happens), and the private half encrypted in `host_private_key` only until the machine create returns; then it is set to null. The cloud-config is built in the job from the decrypted keys and goes only into the provider's request body: never stored, logged, or in a payload.
- **The cloud-config** is hand-written YAML, three keys: `disable_root: false`, `ssh_authorized_keys` (root's key, Zillsh's public key) and `ssh_keys` (`ed25519_private`, `ed25519_public`). `disable_root: false` because cloud-init's default puts a "login as ubuntu" command before keys it adds for root, which would break SSH as root on a real image. Every key is checked against a strict pattern before it goes in, so nothing can add YAML. `ssh_pwauth: false` was added in review (the coordinator), since both providers set a root password when no SSH key of theirs is given. A provider's refusal text is also dropped if it holds "PRIVATE KEY".
- **The server's SSH user is `root`, port 22.** The bootstrap playbook takes root (contract: root or passwordless sudo). Host is empty until the machine has its public IPv4.
- **Firewalls:** named after the server. On Hetzner it is created first and given to the server create (`firewalls: [{firewall: id}]`), so the machine never runs without it. On DigitalOcean it comes after the Droplet, with `droplet_ids`, as T-109 has it; outbound TCP, UDP and ICMP open.
- **The server name** for a creation is a host name (`^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$`), since it names the machine and the firewall.
- **Region and size** are checked with the provider at `POST` (422 early), and again by the provider at create.
- **Images:** Hetzner `ubuntu-24.04` by name (Hetzner picks the image of the server type's architecture, so Arm types work), DigitalOcean `ubuntu-24-04-x64`.
- **Provider messages:** the token test, as Cloudflare's, never shows the provider's text. A refusal of a create or a delete does add the provider's own message (one line, at most 200 characters, dropped if it contains the token): with a real token, "invalid input in field 'x'" is what tells the owner what to fix. Known codes get our own words: Hetzner 409 (name taken), 412 (sold out), 403 limit; 403 `forbidden` everywhere ("is it read-only?").
- **Hetzner's create answer** is read for `server.id` only; `root_password` is never read, logged, stored or returned.
- **Removing with `deleteMachine`:** the server is removed in the transaction as today, then the machine is deleted, then the firewall (Hetzner refuses a firewall still applied, 422 `resource_in_use`; it is tried again every 3 s, up to 10 times). A 404 counts as deleted. On a failure the answer is 200 `{machineDeleted: false, machineId, firewallId, error}` with what is left to delete in the provider's console. Without `deleteMachine` the answer stays 204, with no body, so the dashboard's current call is unchanged.
- **Notifications:** a failed creation raises `bootstrap_failed` (the server's failure kind; no new kind for destinations). Activity: `server.create_queued` and `server.create_failed`.

**For T-111 (dashboard):** everything is in `docs/api/openapi.json`, and in prose in `docs/api/README.md` (Integrations, Servers).

- `GET /teams/:teamId/integrations` lists `hetzner` and `digitalocean` too (`zones` always empty).
- `PUT /teams/:teamId/integrations/:provider` `{token}` (200; 422 "Hetzner refused the token"), `POST …/:provider/test` (200), `DELETE …/:provider` (204; 409 "Remove the 2 servers created through Hetzner first"). Owners and admins.
- `GET /teams/:teamId/integrations/:provider/regions` → `[{name, label}]`; `GET …/regions/:region/sizes` → `[{name, cpus, memoryMb, diskGb, monthlyPrice, currency}]`, at least 2 GB, cheapest first.
- `POST /teams/:teamId/servers/create` `{provider, name, region, size}` → 201 `ServerDto`, `status: 'creating'`, `latestRun.playbook: 'server_create'`. 409 "Connect Hetzner first, in Settings → Integrations".
- `ServerDto` adds `provider`, `providerId`, `region`, `size` (null for added servers). Status list adds `creating`. Show the run log of `server_create` as any run's.
- Retry on a `failed` created server: `POST …/servers/:id/bootstrap` with `{}` (no fingerprint needed: the host key is trusted).
- `DELETE /teams/:teamId/servers/:id` with body `{deleteMachine: true}` → 200 `{machineDeleted, machineId, firewallId, error}`; show `error` when not null. Only for servers with a `provider` (else 400).
- Live: `server` changed events during creation; activity kinds `server.create_queued`, `server.create_failed`.
- Job name (engine): `server.create`, payload `{serverId, runId}`.

**Tested:**

- **Unit:** `hetzner.spec.ts` and `digitalocean.spec.ts` (each call against recorded answers in the providers' shapes: paths, bodies, the Bearer header, timeout signal, no redirects, paging, the 2 GB filter, failures, no token in any message); `cloud-config.spec.ts` (parsed with js-yaml); `server-create.spec.ts` (the job with stand-in provider and SSH: the order on each provider, ids recorded, host private key nulled, bootstrap queued with ids only, nothing secret in the log, retry after an SSH failure without a second machine, a gone machine, a refused create, a machine that never runs); `config.spec.ts`.
- **API e2e:** `test/cloud-servers.e2e-spec.ts` against the fake APIs: the integrations (roles, other team 404, bad token 422, encrypted, test, removal refused while servers exist), regions and sizes (2 GB filter, DigitalOcean's second page, unknown region), create (roles, no token, bad name, bad region and size, duplicate name, keys encrypted, job payload ids only, activity), Retry routing, edit refused before creation, removal without and with `deleteMachine` (an added server 400, ids deleted at the fake, a refusing provider still removes the server and names what is left), and no token in the API's output.
- **Deploy spec:** `src/engine/processors/server-create-cloud.spec.ts`, against the fakes and `cloudserver`. Through the API and a real engine, a created server goes to `ready` and is removed with `deleteMachine` (machine and firewall gone at the fake, integration removable after). Skipped when `cloudserver` isn't running, so the full suite doesn't need it; run each provider alone with a fresh `cloudserver` in between (the engine's brief says how).
- **Results, each run once:**
  - Lint, `tsc`, prettier and `nest build` pass.
  - The full suite (`pnpm --filter @zill/api test`, with testserver and s3): 87 files passed and the cloud file skipped. 3 files failed: `backup-storages`, `destinations` and `domains` e2e list the newest migrations to undo them, and now needed `CloudProviders`. Fixed; those 3 files and `cloud-servers` were rerun: 40 tests passed. The devtools "caught mail" test passed this time.
  - The deploy spec, both providers end to end: Hetzner (94 s) and DigitalOcean (87 s), each on a fresh `cloudserver`. The first Hetzner try failed on the test itself: the run was already `running` in the 201 answer, and the 10 s cleanup hook was too short. Both fixed, then passed.

**Open:**

- **A create call that times out** (sent, no answer) may still create the machine. On Hetzner the name's uniqueness makes the retry fail plainly ("already has a server named …"). On DigitalOcean a retry could make a second Droplet. Not handled: it would need a list-by-name lookup before each create.
- The overview's attention item for a `failed` server still reads "Bootstrap of server X failed" when its creation failed.
