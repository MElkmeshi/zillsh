---
id: T-107
title: The signing key, the users, the login link and its Activity
area: api, engine
status: todo
depends_on: [T-106]
---

# T-107: The signing key, the users, the login link and its Activity

## Goal

M22's control-plane part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M22):

- Owners and admins can list an instance's active Odoo users.
- They can get a signed one-time link that logs them in to Odoo as one of them.
- Each login is recorded in Activity.

## Context

- **The design:** decision 0012, M22, all points, and decision 0008's "Logging in" lines (any active user, admin by default, owners and admins, Activity).
- **T-106's Notes:** the token's format, the two `odoo.conf` keys, what `addons_path` and `server_wide_modules` must hold, and the module's folder.
- **The managed lines:** the `odoo_conf_managed` lines the API builds (`apps/api/src/modules/instances/settings-files.ts` and the deploy's vars).
  - The instance's own `server_wide_modules` must still work; `zillsh_login` is added to it.
- **Secrets:** the encryption provider (T-009), as backup storages use it. The private key never leaves the control plane, a log, an error or a job payload.
- **SSH:** the engine's SSH tools (T-010), which the Database tab (T-090) uses for short reads as the instance's user. That's the closest example for the user list.
- **Activity:** the activity module and how other instance actions are recorded.
- **Roles:** the role table, where owners and admins may do this, production included.

## Deliverables

1. **The signing key:**
   - one Ed25519 key per Zillsh install, made on first need and stored encrypted
   - its public key, base64 of the raw 32 bytes, in every instance's managed `odoo.conf` lines as `zillsh_login_public_key`, with `zillsh_instance_id`
   - `zillsh_login` added to `server_wide_modules`, and the module's folder to `addons_path`, as T-106 says
2. **Readiness:**
   - An instance records when a deploy or restart has written those lines (`loginReady`, or similar).
   - Until then the link endpoint answers 409: "Available after the instance's next deploy or restart".
3. **The endpoints,** in openapi.json:
   - **List the active users:** login and name, with `admin` first, then by name. Internal and portal users are marked as such; public and system users are left out.
     - The engine reads them over SSH as the instance's user with `psql`, with a 15 s timeout.
     - A stopped instance still lists, since the database is up.
     - A failure answers plainly.
   - **Make a link `{login}`:**
     - It checks the login is in the active users.
     - It signs a token expiring in 60 s with a random nonce.
     - It answers the URL on the instance's main domain, `https` when that domain has a certificate.
     - It records Activity: "<user> logged in to <instance> as <login>".
   - **Owners and admins only.** Everyone else gets 403.
4. **Tests:**
   - **Unit:** signing, which T-106's module's checks accept (use a token vector shared with T-106's unit test if it has one), the managed lines with and without the instance's own `server_wide_modules`, the user ordering, the roles, and Activity.
   - **The engine's deploy spec:** a deploy of a 17.0 instance, then a link for `admin`. Following it with an HTTP client gives a session whose `/web/session/get_session_info` names `admin`. The same link again is refused.

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and unit tests pass.
2. **The API e2e** passes. Run it once at the end.
3. **The deploy spec** passes once.
4. **openapi.json** is regenerated.

## Out of scope

- The module (T-106).
- The dashboard (T-108).

## Notes
