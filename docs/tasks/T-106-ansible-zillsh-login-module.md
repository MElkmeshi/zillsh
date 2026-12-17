---
id: T-106
title: The zillsh_login Odoo module on every server
area: ansible
status: done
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

### Done (2026-12-17)

What T-107 needs is first; the contract's [Login links](../architecture/playbook-contract.md#login-links) section is the reference.

**The variable:** `zill_login_public_key`, optional, for `instance_deploy` and `instance_configure` (a restart too, since it is `instance_configure`): Zillsh's Ed25519 public key, base64 of its raw 32 bytes, 44 characters ending in `=`. Anything else fails the checks. Absent or `null`, `odoo.conf` and the Nginx site are byte for byte as before this task, and a run without it takes the lines away. `instance_domains`, `instance_stop` and `instance_start` don't take it: they read `odoo.conf`.

**The result:** both playbooks' `result.json` gains `login_ready`, `true` when the run wrote the login lines and Odoo answered with them.

**`odoo.conf`:** with the key, Zillsh's lines gain `/opt/zill/addons` first on `addons_path` (once), `server_wide_modules` (the instance's own value, or Odoo's default for the version, plus `zillsh_login`, one line), `zillsh_login_public_key = <key>` and `zillsh_instance_id = <id>`. Both keys are refused in the instance's own text (the filter plugin's `MANAGED_OPTIONS`). `odoo_conf_managed` leaves the `server_wide_modules` line out when the text sets one, as it does `workers`.

**The folder:** `/opt/zill/addons/zillsh_login`, root's, folders 0755, files 0644, no `__pycache__`. The bootstrap puts it there, and deploy and configure do too, so a server bootstrapped before this task gets it. Used nonces: `/opt/zill/instances/<id>/data/zillsh_login_nonces`, the instance user's, 0600.

**The link:** `GET <instance url>/zillsh/login?token=<payload>.<signature>`, both base64url without `=`. The payload is compact JSON: `i` instance id, `d` database (`zill_<id>`), `l` login, `e` expiry in whole Unix seconds (now + 60; more than 90 s ahead is refused), `n` nonce (16 to 64 of `A-Za-z0-9_-`). The signature is Ed25519 over the payload's exact bytes.

```python
import base64, json, os, time
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

def b64url(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

def login_token(key: Ed25519PrivateKey, instance_id: str, login: str) -> str:
    payload = json.dumps({"i": instance_id, "d": "zill_" + instance_id, "l": login,
                          "e": int(time.time()) + 60, "n": b64url(os.urandom(16))},
                         separators=(",", ":")).encode()
    return b64url(payload) + "." + b64url(key.sign(payload))

# zill_login_public_key: base64.b64encode(key.public_key().public_bytes_raw()).decode()
```

In Node, `crypto.sign(null, payload, privateKey)` signs Ed25519; the raw public key is the last 32 bytes of the key's SPKI DER export.

**The answers:** success is 303 to `/web`, with a new session cookie; a refusal is 403, `text/plain`, one of these sentences and a line feed. Both carry `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.

| Sentence | When |
|---|---|
| This instance does not accept login links from Zillsh. | `odoo.conf` has no key, an unreadable one, or no instance id |
| This login link is not valid. | not GET, no database, no or malformed token, bad signature, bad payload, wrong instance or database, bad nonce, expiry more than 90 s ahead |
| This login link has expired. | `e` + 30 s is past |
| This login link has already been used. | the nonce is in the file |
| This login link could not be checked. | the nonce file can't be read or written |
| The user of this login link cannot log in. | no user with that exact login, the system user, inactive, or public |

A link is used up once its signature, instance, database and expiry pass, even if the user is then refused. Portal users may log in. A user with two-factor authentication gets in without the second factor: the signed link is the authorization (decision 0012).

**TEST VECTOR, FOR TESTS ONLY** (in `infra/ansible/tests/test_zillsh_login.py`; never use this key for anything else): seed = bytes 0 to 31 (`000102…1f`), public key `A6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=`, payload bytes `{"i":"k3x9m2pa","d":"zill_k3x9m2pa","l":"admin","e":1798761600,"n":"AAECAwQFBgcICQoLDA0ODw"}`, token:

```
eyJpIjoiazN4OW0ycGEiLCJkIjoiemlsbF9rM3g5bTJwYSIsImwiOiJhZG1pbiIsImUiOjE3OTg3NjE2MDAsIm4iOiJBQUVDQXdRRkJnY0lDUW9MREEwT0R3In0.H8awSuYkxgmdyeTOgy40GLPO0tBKtyH1AJvoxdDXDDYLlSssAFrgx_hmCpUppH4MqJcnpUn15jEB1nHa7YzJAQ
```

Ed25519 is deterministic, so a correct signer of those bytes with that seed gives exactly this token.

**Versions:** run on 17.0 only, on the test server. 18.0 and 19.0 aren't in the dev mirror's cache, so they were not run. Read in their sources (16.0, 18.0 and 19.0 at their 2026-12-17 heads): `Session.finalize`, `logout(keep_db=True)` and the rotation on save are the same in 16.0 to 19.0, so one code path serves all four; routes of server-wide modules are routed in 16.0 to 19.0 without being installed; 18.0 and 19.0 run `auth="none"` routes read-only unless `readonly=False`, which the route sets (16.0 and 17.0 ignore it); 19.0 logs "unknown option … stored as-is" at start for the two keys, harmless.

**Checks run:**
- `ansible-lint infra/ansible`: 0 failures, 0 warnings. The unit test: 25 tests, OK.
- On the test server, 17.0, a throwaway key made in the dev container. Instance A, deployed with the key and `workers = 2` (6 Odoo processes): links as `admin`, a second user and a portal user each gave 303, and `get_session_info` showed uid 2, 6 and 8. The same link twice gave 403 "already been used". One link sent 4 and 8 times at once: exactly one 303 each time. Expired (31 s ago), 91 s ahead, wrong instance, wrong database, bad signature, garbage, empty and missing token, inactive user, no such user, `__system__` and `public` all gave 403; a link 29 s past its expiry got in. POST gave 405, HEAD 403. A browser logged in as admin that opened a link for the second user got a new session id as the second user, and its old cookie gave `SessionExpiredException`. `POST /web/login` still logged in.
- Instance B, deployed by `main`'s playbooks (its database never saw the module: no `ir_module_module` row): after a configure with the key, a link logged in, the same link twice and the 4 and 8 races behaved the same, with `workers = 0`. On A, whose database was made with the module on the path, the row is `uninstallable`.
- Logs: Odoo's journal had 33 request lines for `/zillsh/login` on A and 14 on B, every one with a query shown as `?[hidden]`, and no token, payload or login. Nginx's access log had no `/zillsh/login` line, running or stopped. No error or traceback in either journal.
- Stopped, a link got Zillsh's 503 page and no access log line; after start, the site was the same as after the deploy, and a link got in.
- Regression on B: a configure and a deploy without the key gave `odoo.conf`, the site and `odoo_conf_managed` identical to `main`'s, also right after runs with the key. With it: configure, configure again, configure with text `server_wide_modules = base , web,zillsh_login`, a deploy, and configure again each left one `/opt/zill/addons` entry and one line `server_wide_modules = base,web,zillsh_login`, the same file each time. With the folder deleted, a configure with the key put it back and Odoo started. The bootstrap, with the folder deleted, changed 2 tasks, then 0 the second time.

**Choices:**
- The folder is `/opt/zill/addons`, beside the rest of `/opt/zill`.
- `server_wide_modules` without the instance's own value is Odoo's default for the version, not always `base,web`: 19.0's is `base,rpc,web`, and leaving `rpc` out would drop its RPC routes from server-wide loading.
- The deploy and configure put the folder too, not only the bootstrap: a server bootstrapped before this task has no folder, and Odoo must not start with a missing addons path.
- The site's `location = /zillsh/login` turns off the access log for that path only, in every server block, the redirect and stopped ones included (the stopped page comes from a named location, since Nginx logs where a request ends).
- The nonce is recorded before the user is looked up, so the check-and-record happens under one lock and a link is spent whatever happens after.
- Added in review: `error_log /dev/null emerg` in the same location. With Odoo down, Nginx's error log quoted the request, token included; a throwaway Nginx showed it, and that this line stops it. T-107's deploy spec is the first deploy with it.

**Follow-ups:**
- api: the API's own check of the instance's text should refuse `zillsh_login_public_key` and `zillsh_instance_id` as the role does.
- T-107: pass the key to every deploy and configure, store `login_ready`, offer links only when it is true. A link to a stopped instance gets the stopped page: refuse to make one.
- Odoo's own login also records `res.users.log` (the user's latest login); a link doesn't. Add `_update_last_login()` if the owner wants it.
- `public` is inactive in 17.0, so the inactive check refuses it first; the public check stays for other versions and data.
- The instance's own code could put a `zillsh_login` in `data/addons/<version>`, which Odoo searches first. That code already runs as the instance's user and can define routes, so it gains nothing; noted only.
- T-062's placeholder says `base,rpc,web` from 18.0; Odoo's `rpc` module and that default arrive in 19.0 (18.0's default is `base,web`).
- 18.0 and 19.0 weren't run: worth one deploy each when the mirror has them.
