---
id: T-109
title: Fake Hetzner and DigitalOcean APIs, and a cloud server to create
area: platform
status: todo
depends_on: [T-103]
---

# T-109: Fake Hetzner and DigitalOcean APIs, and a cloud server to create

## Goal

M23 is tested without real provider accounts ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M23 point 8):

- T-103's `fakeapis` service gets Hetzner's and DigitalOcean's calls.
- A machine it "creates" is a second test server container, `cloudserver`. A stand-in for cloud-init on it applies the user data the fake received: root's authorized key and the host key.

## Context

- **The design:** decision 0012, M23, all points. Read them first.
- **T-103:** the `fakeapis` service, its files under `infra/docker/fakeapis/` and its env. It may be a static nginx today; this task needs state (a created server, its status, its user data). Replace it with something small that holds state in memory, if that's simpler. Keep Cloudflare's answers working.
- **The test server:** the `testserver` image (`infra/docker/`), Ubuntu with systemd and SSH. `cloudserver` uses the same image.
- **The calls T-110 makes,** in each provider's real shape. Implement only these, enough for Zillsh, each needing the provider's dev token:

  | Provider | Calls |
  |---|---|
  | Hetzner (`/hetzner/v1/…`) | `GET /locations`, `GET /server_types`, `GET /images?type=system&name=ubuntu-24.04` or the equivalent, `POST /servers` (`name`, `server_type`, `location`, `image`, `user_data`, `firewalls`), `GET /servers/{id}`, `DELETE /servers/{id}`, `POST /firewalls`, `DELETE /firewalls/{id}` |
  | DigitalOcean (`/digitalocean/v2/…`) | `GET /account`, `GET /regions`, `GET /sizes`, `POST /droplets` (`name`, `region`, `size`, `image: ubuntu-24-04-x64`, `user_data`), `GET /droplets/{id}`, `DELETE /droplets/{id}`, `POST /firewalls` (with `droplet_ids`), `DELETE /firewalls/{id}` |

  - Check the real APIs' docs for the exact field names and answers, and match them. Say in Notes which docs you read.
  - A created server is `initializing` or `new` for a few seconds, then `running` or `active`. It reports `cloudserver`'s address as its public IPv4.
- **The stand-in for cloud-init:** when the fake creates a server, it hands its user data to `cloudserver`, for example through a shared volume. A small script on `cloudserver` reads the `#cloud-config`'s `ssh_authorized_keys` (root) and `ssh_keys` (`ed25519_private` / `ed25519_public`). It installs them, restarts sshd, and only then lets SSH answer for that key.
  - Deleting the server resets `cloudserver` to empty.
  - One created server at a time is enough.

## Deliverables

1. **The fake Hetzner and DigitalOcean calls** above, with Cloudflare's still working.
2. **`cloudserver`** in `compose.dev.yml`, on the test server's image, with the cloud-init stand-in. Started only when asked (a profile, or by name), so normal runs don't pay for it.
3. **The environment:**
   - `ZILL_HETZNER_API_URL` and `ZILL_DIGITALOCEAN_API_URL` for the API (unset in production: the real ones)
   - `ZILL_DEV_HETZNER_TOKEN` and `ZILL_DEV_DIGITALOCEAN_TOKEN`
   - all in `dev`, `api` and `e2e`, and in the root AGENTS.md's table, with how to start `cloudserver`
4. **The mirror:** `cloudserver` uses the same apt proxy and mirrors as the test server, so its bootstrap is as fast.

## Acceptance criteria

1. **From the `dev` service, with curl, for each provider:**
   - list the regions and sizes
   - create a server with user data holding a fresh key pair and host key
   - poll it to running
   - SSH to `cloudserver` as root with the new key and `StrictHostKeyChecking=yes` against the new host key
   - delete it, and SSH is refused again
2. **An Ansible ping** to `cloudserver` works after a create.
3. **`dc config`** is valid, and `compose.prod.yml` is unchanged.

## Out of scope

- The API's use of it (T-110).

## Notes
