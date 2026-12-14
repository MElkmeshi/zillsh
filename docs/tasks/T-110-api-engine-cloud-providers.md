---
id: T-110
title: Hetzner and DigitalOcean: connect, create a server, remove it
area: api, engine
status: todo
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
