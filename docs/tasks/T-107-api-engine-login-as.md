---
id: T-107
title: The signing key, the users, the login link and its Activity
area: api, engine
status: done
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
- **The managed lines:** the `odoo_instance` role writes them (T-106), in deploy and configure, when the run's variables hold `zill_login_public_key`. Corrected 2026-12-17: this file said the API builds them.
  - The engine passes the variable to both playbooks and stores what their result says.
  - The API refuses the two new keys in an instance's own `odoo.conf`, as the role does (`MANAGED_OPTIONS` in `settings-files.ts`).
- **Secrets:** the encryption provider (T-009), as backup storages use it. The private key never leaves the control plane, a log, an error or a job payload.
- **SSH:** the engine's SSH tools (T-010), which the Database tab (T-090) uses for short reads as the instance's user. That's the closest example for the user list.
- **Activity:** the activity module and how other instance actions are recorded.
- **Roles:** the role table, where owners and admins may do this, production included.

## Deliverables

1. **The signing key:**
   - one Ed25519 key per Zillsh install, made on first need and stored encrypted
   - its public key, base64 of the raw 32 bytes, passed to every deploy and configure run as `zill_login_public_key`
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
   - **Unit:** signing, which T-106's module's checks accept (use a token vector shared with T-106's unit test if it has one), the variable in both runs, the user ordering, the roles, and Activity.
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

### For T-108 (the dashboard)

Every path is under `/teams/:teamId`. Both endpoints are for owners and admins, production included: 403 for developers, 404 for another team's instance or an unknown id. Types are in `schema.d.ts` (`OdooUsersDto`, `NewLoginLinkDto`, `LoginLinkDto`, `LoginLinksStateDto`).

- **`GET /instances/:id/odoo-users`** → 200 `{users: {login, name, kind}[], truncated}`. `kind` is `internal` or `portal`. Read from the database on each call (about a second over SSH), so fetch it when the picker opens, not with the instance. Order: `admin` first (or, when no user has that login, the user Odoo created as admin, `base.user_admin`, usually id 2), then by name ignoring case, then by login. Never the system user (id 1), the public user, or inactive users and templates. At most 1000, internal users first; `truncated: true` means there are more (say so under the list). It lists while the instance is stopped, busy or not ready.
  - 409 `{code, message}`: `removing` "This instance is being removed"; `no_database` "This instance has no database yet: its users can be listed once an update created it".
  - 409 without `code`: "This instance's server has no trusted host key yet".
  - 503 `{message}`: "The server did not answer within 15 seconds", "Could not reach the server", "Could not read the users from the instance's database". Show the message as it is.
- **`POST /instances/:id/login-links`** `{login}` (1 to 512 characters, nothing else in the body) → 200 `{url, expiresAt}`, with `Cache-Control: no-store`. Open `url` in a new tab straight away (`window.open(url, '_blank', 'noopener')`): it works once, within 60 seconds (`expiresAt`, ISO time). Don't keep it in state, the URL bar of the dashboard, a log, a toast or the query cache longer than it takes to open it. The URL is `<the instance's URL>/zillsh/login?token=…`: the main domain, `https://` exactly when the instance's `url` is.
  - 400 "This instance has no active user with that login": the user was deactivated or renamed since the list was read. Read the list again.
  - 409 `{code, message}`: the same codes and sentences as `loginLinks` below.
  - 503: as for the list (the login is checked against the database again).
  - If the module refuses the link (used twice, expired, user gone), the new tab shows a plain 403 sentence from Odoo; the dashboard sees nothing of that.
- **`loginLinks`** on `GET /instances/:id` (one instance only, not the list's cards): `{available, code, reason}`. When `available` is false, `code` and `reason` are what the POST would answer with 409: show `reason` beside the disabled button. Codes, checked in this order:
  - `removing` "This instance is being removed"
  - `no_database` "This instance has no database yet: log in once an update created it"
  - `stopped` "Start the instance first"
  - `busy` "Odoo is restarting for a run on this instance: log in once it finishes": an update, copy or restore (status `creating` or `updating`), or a settings run, restart, Stop or Start that is *running*. Queued runs, backups and domains runs don't count.
  - `not_ready` "Available after the instance's next deploy or restart"
  - The list endpoint is refused only for `removing` and `no_database`.
  - `loginLinks` changes when a run ends, which sends `changed` `instance` already; a run that starts sends nothing for this, so a click can still get 409 `busy`: show its message.
- **Activity:** kind `instance.logged_in`, message "Ada logged in to shop as admin" (the login's control characters become spaces), actor the person, with the instance and server, link to the instance. Not a toast kind (the person clicked it), not a notification. The Activity feed's dot falls back to neutral for it; give it one if the feed's colours should say something.
- **Roles:** `rolesFor('login')`: owner and admin, production included. The role table in the domain model has the row.

### What was built

- **The key:** table `login_key`, one row (`CHECK (id = 1)`): the private key PKCS #8 PEM encrypted with SecretBox, the public key base64 of the raw 32 bytes. `LoginKeys` makes it on first need with `INSERT … ON CONFLICT (id) DO NOTHING` and reads the winner back, so concurrent first needs (the API and the workers included) end with one key. The private key is decrypted only in `LoginKeys.token()`, in memory. Only `publicKey()` reaches the playbooks.
- **Tokens:** `token.ts` signs `JSON.stringify({i, d, l, e, n})`'s UTF-8 bytes with Ed25519; `e` = now + 60 s, `n` = 16 random bytes in base64url. T-106's fixed vector gives exactly its token (`token.spec.ts`). A token longer than the module's 2048 characters is refused with 400 "This login is too long for a login link" (a login near 512 characters only).
- **The engine:** `zill_login_public_key` goes to every `instance_deploy` (create, update, copy) and every `instance_configure` (settings save, restart). `instances.login_ready` (migration `LoginLinks1797529920237`, default false):
  - a successful run stores its result's `login_ready === true`;
  - a failed deploy stores false (the playbook may have written odoo.conf, and doesn't roll back);
  - a failed settings run or restart leaves it (the playbook puts the previous odoo.conf back);
  - a failed removal, and an update or removal cut off by a restart of Zillsh (`StaleRuns`), store false.
- **The user list:** one fixed `psql -X -q -t -A -v ON_ERROR_STOP=1 -c <query>` as `sudo -n -u zill_<id>`, through `SshExec` with its argument quoting, 15 s timeout. The query has no input at all: the login is compared in code with the list. Postgres builds the JSON (`json_agg`) and base64-encodes its UTF-8 (`encode(convert_to(…), 'base64')`), so newlines, tabs, quotes and non-ASCII in names and logins come through exactly whatever the client encoding is. Who is listed (from Odoo 16.0 to 19.0's sources): `res_users.active`, not id 1 (`__system__`), not the record `base.public_user`, and not a user with the group `base.group_public` (in `res_groups_users_rel`, which holds a user's own groups in every version; 19.0 renamed the field `group_ids` but kept the table). `share` is a stored field in all four versions (no `base.group_user`, implied groups included): true means portal. Inactive templates (`base.default_user`, `base.template_portal_user_id`) fall out with `active`.
- **The API check of odoo.conf:** `zillsh_login_public_key` and `zillsh_instance_id` are in `MANAGED_OPTIONS`, so an instance's own `odoo.conf` that sets them is refused with "… is managed by Zillsh".

### Choices (defaults taken, for the owner to confirm)

1. **A restore keeps `login_ready`.** The brief said a restored instance starts not ready; the playbook contract says a restore never touches `odoo.conf` and restarts Odoo with the same file, so the lines stay valid and refusing links would be wrong. A *copy* is a deploy, so it sets the value from its own result; nothing copies the value between instances. Every instance that exists at the migration starts not ready.
2. **Busy** is only a run that takes Odoo down *now* (running, not queued), plus the `creating`/`updating` status. Backups and domains runs don't count: Odoo stays up.
3. **The user list is not refused** when stopped, busy or not ready, only when removing or without a database: Postgres answers in all those cases.
4. **The cap is 1000**, sorted in SQL with `admin` and internal users first, so a cut drops portal users before internal ones. A user beyond the cap can't get a link (the check reads the same list). Raise it or add a search if a real instance needs it.
5. **The link answers 200**, not 201: nothing is created that can be fetched. `Cache-Control: no-store` is set; the API has no request logger, so the URL is only in the response body. It is never in Activity, an error or a job payload.
6. **The login body** is at most 512 characters (Odoo's own field is unbounded); the token is checked against the module's 2048 too.
7. **`instance.logged_in`** is a plain Activity kind: not a toast, not a notification kind, so destinations never get it.

### Follow-ups (not done here)

- The module opens the session without calling `_update_last_login`, so Odoo's "Latest connection" probably doesn't show link logins (not checked). A one-line change in the module (ansible area) if wanted.
- The list has no search; with more than 1000 users only the first 1000 can be picked.
- No playbook change was needed.

### Results

Run on 2026-12-17 in the `t-107` compose project:

- **Fast checks:** prettier, `tsc --noEmit` and `oxlint --deny-warnings` clean. Unit specs: 52 files, 336 tests passed (every spec under `src/` that needs no test server), among them `token.spec.ts` (T-106's vector gives exactly its token), `login-keys.spec.ts` (8 `LoginKeys` at once on an empty table: one row, one key, the private key stored `v1.…` and decrypting to a PKCS #8 PEM, its tokens verifying), `odoo-users.spec.ts` (the command, newlines, tabs, quotes, separators and non-ASCII in names and logins, the order, the admin fallback, the cap, bad output), `rules.spec.ts` (each 409 and its order, `login_ready` after each kind of run), `instance-restart.spec.ts` (the key in the vars; a failed restart leaves `login_ready`), `stale-runs.spec.ts` (cut-off update and removal: false; cut-off restart: kept), `permissions.spec.ts`, `settings-files.spec.ts`.
- **API e2e** (`test/`, 23 files): the first run had 17 failures, none in the new spec: four migration specs list the last migrations and undo them by count, and didn't know `LoginLinks` (fixed: each undoes one more); the S3 specs needed the `s3` service, which I hadn't started; `devtools.e2e-spec.ts`'s caught mail needs a bootstrapped test server. Rerun after the fix and with `s3` up: backup-storages, backups, destinations, domains 40/40 passed; devtools 3/3 passed after the deploy spec had bootstrapped the server. `login-links.e2e-spec.ts` 8/8 passed in the first run: roles (developer 403, another team and unknown ids 404, nothing run over SSH), the list's order and kinds, the exact psql command and 15 s timeout, the link's URL (`http://shop.zill.test/zillsh/login?token=…`, then `https://` once the main domain's certificate is issued), its claims, expiry and 16-byte nonce, the signature against `login_key`'s public key, `Cache-Control: no-store`, Activity's row and feed (no token in it), each 400, each 503 (never psql's own words), each 409 code and sentence in `loginLinks` and the POST alike, queued runs and domains runs not counting as busy, no SSH without a trusted host key, and a new instance not ready.
- **Deploy spec** (`instance-jobs.spec.ts`, a real 17.0 instance on the test server): the first run failed on one assertion of mine, that a refused second use of a link sets no cookie; Odoo gives every request without a cookie an anonymous session. Changed to check that session isn't logged in; rerun passed (642 s). It checks: `login_ready` true after the creation, `loginLinks` available, the list from the database (`admin`, "Administrator", internal), the admin link through Nginx answering 303 to `/web` with `Cache-Control: no-store` and a session whose `get_session_info` is uid 2, `admin`; the same link again 403; a user with the login `o'brien "qa"+1@example.test` and the name `Zoë O'Brien, "QA"` and a portal user made through the admin session, listed in order with their kinds; the awkward user's link logging in as them; both Activity rows; `nginx -t` passing with the site's `error_log /dev/null emerg` (the first deploy with it); Odoo's journal showing `/zillsh/login?[hidden]` and neither it nor any file in `/var/log/nginx/` holding either part of either token; no token in live events; the copy ready; the failed creation not ready.
- **openapi.json** and `apps/web/src/lib/api/schema.d.ts` regenerated; a second regeneration changed neither file.
- Not run: `instance-configure.spec.ts`, the configure deploy spec (the restart unit spec covers the new variable; the deploy spec covers the playbook taking the key).
