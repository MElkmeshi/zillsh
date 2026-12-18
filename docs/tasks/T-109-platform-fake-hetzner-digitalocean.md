---
id: T-109
title: Fake Hetzner and DigitalOcean APIs, and a cloud server to create
area: platform
status: review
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

**Times (UTC):** started 2026-12-18 06:45, done 07:15.

**What was built:**

- **`fakeapis` is a small Node server now,** `infra/docker/fakeapis/server.mjs`, with `hetzner.mjs`, `digitalocean.mjs` and `util.mjs` beside it. T-103's `nginx.conf` is gone.
  - **Why Node:** a created server has state (its status, its user data), which a static nginx can't hold. Node's own `http`, no packages, on the dev image (`<<: *node`), so there is no new image or pin: Node 26.14.0 is already pinned in `dev.Dockerfile`. It runs as the image's `node` user on port 80, with `init: true`. Health check: `curl` to `/fakeapis-ok`.
  - **State is in memory.** A restart of `fakeapis` forgets every server, Droplet and firewall, and `cloudserver` then empties itself within a second.
  - **Cloudflare's answers are unchanged,** byte for byte (see criterion 4 below). Its token and zone now come from `x-dev-cloudflare` in `compose.dev.yml`, so they're no longer written twice.
  - **Logs:** one line a request, as `METHOD /path status`, without query, headers or body. Creates and deletes add one line each. No token, user data or root password is ever logged.
- **`cloudserver`** in `compose.dev.yml`: `infra/docker/cloudserver.Dockerfile`, `FROM` the test server's image (`additional_contexts: service:testserver`, as `installer-test` does), so it follows `ZILL_TESTSERVER_UBUNTU`.
  - **It starts as a new Hetzner or DigitalOcean Ubuntu server:** root alone (the `ubuntu` user is removed), no host key, no sshd running (`ssh.socket` disabled), `PermitRootLogin prohibit-password`, no passwords. It also has `python3-yaml`.
  - **The stand-in for cloud-init** is `zillsh-cloud-init`, a Python systemd service. Every second it asks `http://fakeapis/cloudserver/user-data`, the way cloud-init asks a cloud's metadata service. It is a pull, not a shared volume: no file ownership to settle between containers, and a `fakeapis` restart empties `cloudserver` by itself.
  - The mirror's `apt.conf`, `pip.conf` and `uv.toml` are mounted as on the test server.
  - **Started only by name,** `dc up -d --wait cloudserver`. Nothing depends on it, so `dev`, `api` and `dc up -d --wait postgres redis testserver` never start it (checked).
  - **Not in a profile, on purpose.** With `profiles: [cloudserver]`, `dc down` left a running `cloudserver` up and couldn't remove the network ("Resource is still in use"). A stopped one survived `down` too, and the next `up` failed with "network … not found". Without a profile, `down` removes it with the rest (checked).
- **The environment:** a top-level `x-dev-cloud-providers` block, merged into `dev`, `api`, `e2e` and `fakeapis`. Checked in `e2e` with `env` and in `api` with `dc config`.
- **AGENTS.md:** the `fakeapis` row now lists all three providers with their variables. There is a new `cloudserver` row, a `dc up -d --wait cloudserver` line under Commands, and a mention under Platform.

**Docs read:**

- **Hetzner:** the Cloud API reference, https://docs.hetzner.cloud/reference/cloud, through its OpenAPI file https://docs.hetzner.cloud/cloud.spec.json, since the page itself renders in the browser.
  - The introduction's Authentication, Errors (the code table and examples) and Pagination sections.
  - The operations: `GET /locations`, `GET /server_types`, `GET /images`, `POST /servers`, `GET /servers/{id}`, `DELETE /servers/{id}`, `POST /firewalls` and `DELETE /firewalls/{id}`. For each I read its parameters, request schema, answer schema and its own errors, such as `resource_in_use`.
- **DigitalOcean:** the API v2 reference, https://docs.digitalocean.com/reference/api/digitalocean/, through its public OpenAPI file https://api-engineering.nyc3.digitaloceanspaces.com/spec-ci/DigitalOcean-public.v2.yaml.
  - The introduction's errors, Meta, and Links & Pagination.
  - The operations: `GET /v2/account`, `GET /v2/regions`, `GET /v2/sizes`, `POST /v2/droplets`, `GET /v2/droplets/{id}`, `DELETE /v2/droplets/{id}`, `POST /v2/firewalls` and `DELETE /v2/firewalls/{id}`, with their examples.
- Field names and answer shapes follow those files. Where the docs give no message for a refusal, the message is mine, in the provider's error shape.

**For T-110:**

- **Base URLs,** without a final slash. Append the paths in the table.
  - `ZILL_HETZNER_API_URL=http://fakeapis/hetzner/v1`. Production: `https://api.hetzner.cloud/v1`.
  - `ZILL_DIGITALOCEAN_API_URL=http://fakeapis/digitalocean/v2`. Production: `https://api.digitalocean.com/v2`.
- **Tokens:** `ZILL_DEV_HETZNER_TOKEN=zill-dev-hetzner-token` and `ZILL_DEV_DIGITALOCEAN_TOKEN=zill-dev-digitalocean-token`.
  - Only the header `Authorization: Bearer <token>` passes, exact and case-sensitive. The token is checked before anything else, on every call.
  - Hetzner refuses with 401 `{"error":{"code":"unauthorized","message":"unable to authenticate","details":{}}}`.
  - DigitalOcean refuses with 401 `{"id":"unauthorized","message":"Unable to authenticate you."}`.
  - Good token checks: Hetzner `GET /locations`, DigitalOcean `GET /account`.
- **Every JSON answer** is `Content-Type: application/json`. A delete that DigitalOcean answers 204, and Hetzner's firewall delete, have no body.
- **Errors:**
  - Hetzner's: `{"error":{"code","message","details"}}`, with the reference's codes and statuses.
  - DigitalOcean's: `{"id","message"}`, such as `unprocessable_entity` (422), `not_found` (404) or `bad_request` (400).
  - Decide by HTTP status and code, not by message text.
- **How long a create takes:**
  - **For 5 s,** the server is `initializing` (Hetzner) or the Droplet `new` (DigitalOcean). Then it is `running` or `active`.
  - **The user data is served only from then on,** as cloud-init runs at boot. SSH refuses ("Connection refused") until the stand-in's next poll, which applies it. I measured 0.7 to 1.2 s after `running` or `active`.
  - So T-110 must keep trying SSH after the machine runs, as decision 0012 says, never only once.
- **The public IPv4 address:**
  - **Hetzner** gives it in the create answer already: `server.public_net.ipv4.ip`. `public_net.ipv6` is `null`, since `cloudserver` has no IPv6.
  - **DigitalOcean** gives it only once the Droplet is `active`. `droplet.networks.v4` is empty while `new`. Then it lists a `type: "private"` entry first and the `type: "public"` one second, so pick it by `type`. `v6` is empty.
  - In both, the address is `cloudserver`'s on the compose network, for example `172.25.0.6`. It is resolved at create time, so recreating `cloudserver` gives a new machine a new address.
- **Hetzner's create answer holds a `root_password`.** Hetzner sets one when no `ssh_keys` are given, which is Zillsh's case (no key in the provider's account). It is a secret: never log or store that answer as it is. The fake sends a random one.
- **Hetzner's images:** `GET /images?type=system&name=ubuntu-24.04` answers two, one `x86` and one `arm`.
  - Add `&architecture=x86`, or pass `image: "ubuntu-24.04"` by name in `POST /servers`. Then the fake picks the server type's architecture, as Hetzner does.
  - There are `arm` server types (`cax11`, `cax21`).
- **Hetzner's server types:**
  - `memory` is in GB.
  - `prices[]` has one entry for each location the type is sold in, with decimal strings. The prices are plausible, not today's.
  - `locations[]` lists where a type is sold. `available: false` means sold out there: `cax21` in `hel1` gets 412 `resource_unavailable` on create.
  - A location the type isn't listed in gets 422 `invalid_input`.
  - `cpx12` has exactly 2 GB, for the 2 GB boundary.
- **Paging:**
  - **Hetzner:** 25 a page, at most 50. A `per_page` over 50 counts as invalid, so you get 25, as the reference says. Follow `meta.pagination.next_page`. All three lists fit on one page today.
  - **DigitalOcean:** 20 a page, at most 200. The fake has 25 sizes, more than one page, as the real API has. Ask `per_page=200` or follow `links.pages.next`.
    - `links` is `{}` when everything fits on one page.
    - `meta.total` is the number of entries.
- **DigitalOcean's regions and sizes:**
  - Three regions have `available: false` (`sfo1`, `nyc2`, `ams2`), as the real list does. A create there is refused.
  - A size's `regions` says where it is sold. `memory` is in MB.
  - Four sizes have less than 2 GB, 21 have 2 GB or more.
  - `so-2vcpu-16gb` isn't sold in `atl1`: a create there gets 422 "Size is not available in this region.".
  - The fake ignores `GET /sizes`'s filters (`memory_minimum` and the like). Filter in Zillsh.
- **Firewalls:**
  - **Hetzner:** create it first, then pass `firewalls: [{"firewall": <id>}]` in `POST /servers`. `apply_to` with the server's id works too.
    - Names are unique: a second one with the same name gets 409 `uniqueness_error`.
    - Deleting a firewall still applied to a server gets 422 `resource_in_use`. Delete the server first: that detaches it at once. The real Hetzner may take a moment, so retry on `resource_in_use`.
    - Without `out` rules, Hetzner allows all outbound traffic.
  - **DigitalOcean:** create it after the Droplet, with `droplet_ids`. Its id is a UUID.
    - DigitalOcean blocks any outbound traffic no outbound rule allows. Include `outbound_rules` (tcp and udp `all` to `0.0.0.0/0` and `::/0`, and icmp), or a real Droplet can't reach apt or PyPI.
  - **Neither fake filters any traffic.** The rules are only checked for shape and echoed.
- **The fake has no list or search call:** no `GET /servers`, `GET /droplets` or `GET /firewalls`. Record each id as soon as its create answers, since Retry must not create a second machine or firewall.
- **One machine at a time, on either provider:** there is one `cloudserver`.
  - A second create gets 403 `resource_limit_exceeded` from Hetzner, or 422 "creating this/these droplet(s) will exceed your droplet limit" from DigitalOcean. The message names the machine holding `cloudserver`.
  - DigitalOcean's `GET /account` says `droplet_limit: 1`.
- **Without `cloudserver` running,** a create gets 503: Hetzner `unavailable`, DigitalOcean `service_unavailable`. The message says to start it.
- **Refused inputs:**
  - Non-empty `ssh_keys`: the fake keeps no keys.
  - `user_data` over Hetzner's 32 KiB or DigitalOcean's 64 KiB.
  - A name that isn't a host name. Hetzner's must also be unique.
  - DigitalOcean's `names`: one Droplet a call.
  - A body that isn't a JSON object: Hetzner 400 `json_error`, DigitalOcean 400 `bad_request`.
- **Deleting:**
  - Hetzner's `DELETE /servers/{id}` answers 200 with a `delete_server` action, `running`.
  - DigitalOcean's `DELETE /droplets/{id}` answers 204.
  - Either is gone at once: a `GET` gets 404.
  - Within about a second, `cloudserver` stops sshd, ends open SSH sessions, and removes its host keys and root's `authorized_keys`. SSH is then refused.
- **IDs:**
  - Hetzner: servers from 60000001, firewalls from 2000001, both integers.
  - DigitalOcean: Droplets from 500000001, integers. Firewalls are UUIDs.
  - Counters start again when `fakeapis` restarts.
- **What the stand-in reads:**
  - The user data must start with `#cloud-config` and be YAML. JSON is YAML too.
  - `ssh_authorized_keys`, a list, goes to root.
  - `ssh_keys.ed25519_private` and `ssh_keys.ed25519_public` go to `/etc/ssh` (`rsa_` and `ecdsa_` too).
  - Like cloud-init, it then makes any host key type the user data didn't bring. So sshd also offers RSA and ECDSA keys: check that Zillsh's ed25519 key is among the host keys, not that it is the only one. `ssh` with `StrictHostKeyChecking=yes` and Zillsh's `known_hosts` works, as tested.
  - It ignores everything else (`runcmd`, `users`, the hostname), and any user data that isn't a `#cloud-config`.
- **The bootstrap logs in as root:** `cloudserver` has no `ubuntu` user, like Hetzner's and DigitalOcean's Ubuntu. Its host name stays `cloudserver`, where real cloud-init would set the server's name. Ansible found `/usr/bin/python3.12` (Ubuntu 24.04).
- **How `cloudserver` resets:**
  - Deleting the machine empties SSH (keys, sshd, sessions), and so does any `fakeapis` restart.
  - What a bootstrap installed (packages, users, Postgres, Nginx) stays in the container. A fresh machine needs `dc up -d --wait --force-recreate cloudserver`, or any `dc down`.
  - A deploy spec that bootstraps `cloudserver` twice in one stack gets an already bootstrapped server the second time.

**Choices the task left open (the smallest option each time):**

1. **Node on the dev image** rather than nginx with njs or a new image: state, a DNS lookup of `cloudserver` and a startup with nothing held, in plain JavaScript, with no new pin.
2. **A pull, not a shared volume,** for the user data: see above.
3. **Started by name, not a profile:** see above.
4. **One machine across both providers,** since there is one `cloudserver`. The account limit refusals are each provider's own.
5. **5 s from create to running,** and the user data only from then on.
6. **Unknown paths** get a plain-text `not found` 404. T-103's nginx gave its HTML 404 page; Cloudflare's two calls are unaffected. Under a provider's prefix, unknown paths get that provider's JSON 404, and a known path with another method its 405.
7. **The catalogs** resemble Hetzner's and DigitalOcean's (names, shapes, a closed region, a sold-out type, more DigitalOcean sizes than one page holds). Their prices are plausible, not current.

**Acceptance criteria.** Every check below ran from the `dev` service with curl, with a fresh login key pair and host key pair, using a script kept outside the repository:

1. **Pass, for each provider.**
   - **Hetzner:**
     - A bad token gets 401.
     - Regions and sizes: `GET /locations` lists 6, `GET /server_types` 9.
     - `GET /images?type=system&name=ubuntu-24.04` answers x86 and arm, and with `&architecture=x86` one.
     - `POST /firewalls` (22, 80, 443) answers 201, and `POST /servers` with `user_data` and the firewall 201: `initializing`, IPv4 `172.25.0.6`, `root_password` set.
     - Polled: `running` after 5.3 s.
     - SSH as root with the new key, `StrictHostKeyChecking=yes`: refused, then `root@cloudserver` 0.7 s after `running`, showing the new host key. With another key in `known_hosts`, "REMOTE HOST IDENTIFICATION HAS CHANGED … Host key verification failed".
     - `DELETE /servers/{id}`: 200, `delete_server`. SSH then gets "Connection refused" 0.7 s later. `GET` 404, firewall delete 204, again 404.
   - **DigitalOcean:**
     - A bad token gets 401. `GET /account`: `droplet_limit` 1.
     - `GET /regions`: 15, 3 closed.
     - `GET /sizes`: 20 on page 1, with `links.pages.next`. Page 2 has 5, with `first` and `prev`. `per_page=200` gives all 25.
     - `POST /droplets` (fra1, `s-2vcpu-4gb`, `ubuntu-24-04-x64`, `user_data`): 202, `new`, no networks.
     - `POST /firewalls` with `droplet_ids`: 202, `waiting`.
     - Polled: `active` after 5.3 s, public IPv4 `172.25.0.4`.
     - SSH as above, 1.2 s after `active`. Another host key is refused.
     - `DELETE /droplets/{id}`: 204. SSH "Connection refused" 0.7 s later. `GET` 404, firewall delete 204, again 404.
   - **The first DigitalOcean run passed, but showed a race,** which I fixed.
     - An SSH connection accepted just before the reset ended with "Permission denied (publickey)" rather than a refusal, because stopping `ssh.service` leaves its sessions.
     - The reset now also ends sshd's sessions (`pkill -f ^sshd`).
     - Rerun on both providers: both refused cleanly.
     - An extra check held an SSH session open through a delete: "Connection to … closed by remote host" 1 s after the delete.
2. **Pass, for each provider.** After each create, `ansible all -i <ip>, -u root --private-key <new key> --ssh-common-args='-o UserKnownHostsFile=<new known_hosts> -o StrictHostKeyChecking=yes' -m ping` gave `SUCCESS`, `"ping": "pong"`.
3. **Pass.**
   - `dc config -q` is valid, and so is `dc --profile installer-test config -q`.
   - `git diff --exit-code main -- compose.prod.yml` is empty.
4. **Cloudflare unchanged: pass.** I captured 37 Cloudflare requests against T-103's nginx before the switch and again after, and diffed them. They covered:
   - both calls, with the dev token, no header, another token, `bearer`, the token in capitals, a suffix, two spaces, the `Token` scheme, `POST` and `DELETE`
   - paging: none, `page=1&per_page=50`, `per_page=5`, `page=2`, `page=abc&per_page=-1`, `page=0`, `PAGE=2&Per_Page=7`, `page=%32`, a 7-digit `per_page`, a 6-digit one, `page=3&page=1`, `xpage=2`, `page&page=2`, and extra filters
   - the health path and `HEAD`

   Every status, `Content-Type` and body is identical. Only `HEAD`'s headers differ: no `Server: nginx` or `Content-Length`, and a `Keep-Alive`.

**Also checked:**

- Refusals: unsupported location (422), sold out (412), a bad name (422), not JSON (400), DigitalOcean's size not in region, unknown size and closed region (422 each).
- One machine at a time, across providers: 403 from Hetzner, 422 from DigitalOcean.
- `resource_in_use` and a firewall name used twice (409).
- Hetzner `per_page=51` gives 25, and `per_page=2&page=2` pages correctly.
- With `cloudserver` stopped, a create gets 503 from both.
- A `fakeapis` restart empties a running `cloudserver`: sshd inactive, no host key files.
- No token, key, user data or root password in `fakeapis`'s log or `cloudserver`'s journal.

**Not run:**

- **`cloudserver` on Ubuntu 26.04** (`ZILL_TESTSERVER_UBUNTU=resolute-…`). It builds from the test server's image, and `python3-yaml`, `ssh.socket` and `ssh.service` exist there too, but I didn't build it.
- **The browser suite and T-104's API e2e.** The task asks for neither. The 37-request diff above shows Cloudflare's answers are the same bytes.
