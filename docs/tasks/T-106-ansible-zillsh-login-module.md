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
- **`odoo.conf`:** Zillsh writes its managed lines (`odoo_conf_managed`, built by the API) above the instance's own.
  - `server_wide_modules` may be set by the instance's own lines (the API checks it includes `base` and `web`).
  - T-107 adds `zillsh_login` to it in the managed lines, and the module's folder to `addons_path`. Say in Notes exactly what T-107 must write.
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
3. **The contract and server layout:**
   - the folder
   - the two `odoo.conf` keys (`zillsh_login_public_key`, `zillsh_instance_id`)
   - what `addons_path` and `server_wide_modules` must hold
4. **The tests:** a small Python unit test of the token checks, the signature, expiry, nonce reuse and wrong instance, runnable in the dev container. Say how in `infra/ansible/AGENTS.md`.

## Acceptance criteria

1. **ansible-lint** reports 0 failures, and the module's unit test passes.
2. **By hand, on the test server** with a deployed 17.0 instance (as T-092 did):
   - with the two keys and the module in `odoo.conf`'s lines, written by hand for this check
   - **a signed link** made with a throwaway key in the dev container opens a session as `admin`, and as a second user. `/web/session/get_session_info` shows the user.
   - **The same link twice** is refused the second time.
   - **An expired link, a wrong instance id and a bad signature** are each refused.
3. **Another version,** if time allows: the same on 18.0 or 16.0, with `ZILL_DEV_ODOO_VERSIONS`. Otherwise say it wasn't run.

## Out of scope

- The API, the signing key and the managed lines (T-107).
- The dashboard (T-108).

## Notes
