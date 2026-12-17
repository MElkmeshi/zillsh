---
id: T-106
title: The zillsh_login Odoo module on every server
area: ansible
status: todo
depends_on: []
---

# T-106: The zillsh_login Odoo module on every server

## Goal

M22's server part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M22):

- A small Odoo module, `zillsh_login`, loaded server-wide and never installed in a database.
- It turns a signed one-time link from Zillsh into a session for the user named, on Odoo 16 to 19.
- Every server gets it, in a folder its instances can read and not change.

## Context

- **The design:** decision 0012, M22, points 1 to 5. Read them first.
- **The roles:**
  - `odoo_instance` (with `templates/odoo.conf.j2`), `odoo_deps` and `odoo_source`
  - the bootstrap and deploy playbooks
  - `docs/architecture/server-layout.md` and `playbook-contract.md`, both yours
- **`odoo.conf`:** the role writes Zillsh's managed lines above the instance's own: `odoo_instance_conf_managed_lines` in `roles/odoo_instance/defaults/main.yml`. Corrected 2026-12-17: this file said the API builds them.
  - The instance's own lines may set `server_wide_modules` (the API and the role check it includes `base` and `web`). They come after Zillsh's, so the two must be merged, as `workers` is.
  - `instance_configure` reads `addons_path` back from the server's last `odoo.conf`, so adding the module's folder must not double it, and must work for an instance whose last file doesn't have it.
  - A restart is `instance_configure` with the settings as applied, so it writes the lines too.
- **Odoo's versions:** `ODOO_VERSIONS` in the API, 16.0 to 19.0. The test server deploys 17.0; see the root AGENTS.md's mirror section for others.

## Deliverables

1. **The module:** `zillsh_login`, under `infra/ansible/files/` or the role's `files/`:
   - **A controller** at `/zillsh/login`, `auth="none"`, GET with `token`.
   - **The token** is `<base64url payload>.<base64url signature>`. The payload is JSON with:
     - `i`, the instance id
     - `d`, the database
     - `l`, the login
     - `e`, the expiry in Unix seconds
     - `n`, the nonce
   - **The signature** is Ed25519 over the payload's bytes, checked with the public key in `odoo.conf`: `zillsh_login_public_key`, base64 of the raw 32 bytes. Use `cryptography`, which Odoo 16 to 19 already require.
   - **What it checks:**
     - the signature
     - `e` not past, allowing 30 s of clock skew
     - `i` equals `zillsh_instance_id` in `odoo.conf`
     - `d` is the database it serves
     - the nonce unused: kept in a file under the instance's data folder, with an exclusive lock, pruned of expired entries
     - the user active
   - **Any failure** answers 403 with one plain sentence and logs a warning without the token.
   - **On success** it opens a session for that user the way each Odoo version expects, then redirects to `/web`.
   - **Versions:** the session differs between 16, 17 and 18/19. Write it per version where needed, as small as it can be, and say in Notes which versions you ran.
   - **It defines no models and no data:** it's never installed in a database.
2. **The folder:** `/opt/zillsh-addons/zillsh_login` or similar, owned by root, readable by every instance user, writable by none. Bootstrap and deploy keep it current, idempotently.
3. **The managed lines,** in deploy and configure alike, when the engine passes the new optional variable `zill_login_public_key`:
   - `zillsh_login_public_key` and `zillsh_instance_id`
   - the module's folder on `addons_path`, once
   - `server_wide_modules`: the instance's own value, or `base,web`, plus `zillsh_login`, in one line
   - Without the variable, `odoo.conf` stays as it is today, so the engine keeps working until T-107.
   - The result says whether the lines were written, in a new field T-107 can store.
   - Both keys join the options an instance's own text may not set.
4. **The token stays out of the logs** (root AGENTS.md's security rules): neither Odoo's request log nor the Nginx site's access log holds it.
5. **The contract and server layout:**
   - the folder
   - the two `odoo.conf` keys (`zillsh_login_public_key`, `zillsh_instance_id`)
   - what `addons_path` and `server_wide_modules` must hold
6. **The tests:** a small Python unit test of the token checks, the signature, expiry, nonce reuse and wrong instance, runnable in the dev container. Say how in `infra/ansible/AGENTS.md`.

## Acceptance criteria

1. **ansible-lint** reports 0 failures, and the module's unit test passes.
2. **By hand, on the test server** with a deployed 17.0 instance (as T-092 did):
   - deployed with `zill_login_public_key` in its variables
   - **a signed link** made with a throwaway key in the dev container opens a session as `admin`, and as a second user. `/web/session/get_session_info` shows the user.
   - **The same link twice** is refused the second time.
   - **An expired link, a wrong instance id and a bad signature** are each refused.
3. **Another version,** if time allows: the same on 18.0 or 16.0, with `ZILL_DEV_ODOO_VERSIONS`. Otherwise say it wasn't run.

## Out of scope

- The API, the engine and the signing key (T-107).
- The dashboard (T-108).

## Notes
