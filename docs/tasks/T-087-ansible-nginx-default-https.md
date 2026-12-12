---
id: T-087
title: Nginx refuses HTTPS for names no site claims, and holds many domains
area: ansible
status: done
depends_on: [T-085]
---

# T-087: Nginx refuses HTTPS for names no site claims, and holds many domains

## Goal

A domain without a certificate, opened over `https://`, never lands on another instance's site. Today it reaches whichever 443 server block Nginx loaded first, behind a certificate warning. Nginx also accepts up to 20 long domains per instance on a busy server.

## Context

- T-083's Notes, in `docs/tasks/T-083-ansible-domains.md`: its proposed follow-ups.
- [Decision 0009](../decisions/0009-domains.md), the owner's note at the top.
- `infra/ansible/roles/nginx/`.
- `docs/architecture/server-layout.md`: Zillsh touches only `zill-*` sites.
- **"This server"** can carry the installer's own Nginx site `zillsh` (`install.sh`, with a domain).

## Deliverables

1. **A site `zill-default.conf`** written by the nginx role: `listen 443 ssl default_server` (and `[::]:443`) with `ssl_reject_handshake on`.
   - **When another site already claims 443's `default_server`,** the role leaves it alone and says so in the run's output. It never edits a site that isn't Zillsh's.
   - Check `nginx -t` before reloading.
2. **Bigger server-name hashes:** `server_names_hash_bucket_size 128` and `server_names_hash_max_size 4096`, in a `conf.d` file of Zillsh's own.
   - **If either is already set elsewhere,** leave that alone: set only what's missing, so `nginx -t` never fails on a duplicate.
3. **`server-layout.md`:** describe both.

## Acceptance criteria

1. **`ansible-lint` passes.**
2. **By hand on a fresh 24.04 test server:** bootstrap, deploy an instance, then add two domains with T-083's fake certbot, one allowed and one not.
   - `curl -k --resolve` over HTTPS to the domain without a certificate fails the handshake. Before the change, it got the first site.
   - The allowed domain still answers over HTTPS.
   - A second bootstrap gives `changed=0`.
3. **The test server with the installer's `zillsh` site:** a bootstrap on a server where another site claims 443's default leaves that site alone, and `nginx -t` passes. Simulate it with a site of your own.
4. **`server-bootstrap.spec.ts` passes once** on 24.04.

## Out of scope

- Instance sites (T-083's template).

## Notes

### What was built

- **The nginx role** (`infra/ansible/roles/nginx/`), after installing Nginx:
  - reads every file Nginx loads with `nginx -T` (`no_log`: other sites' files may hold credentials) and fails, changing nothing, if Nginx refuses its configuration, with Nginx's own error;
  - notes what the other files already set, through `filter_plugins/nginx.py` (`nginx_default_servers`, `nginx_directives_set`), leaving Zillsh's own two files out so a second run reads what the first one did;
  - writes `sites-available/zill-default.conf`, linked into `sites-enabled`: `listen 443 ssl default_server`, `listen [::]:443 ssl default_server`, `server_name _`, `ssl_reject_handshake on`. Only when no other site claims 443's default;
  - writes `conf.d/zill-server-names.conf` with `server_names_hash_bucket_size 128` and `server_names_hash_max_size 4096`, each only if no other file sets it;
  - reloads through two handlers, `nginx -t` then reload, flushed at the end of the role.
- **Docs:** `server-layout.md` ("Nginx's own files", the Nginx row, a line in "The instance's site") and the nginx line of the layout in `infra/ansible/AGENTS.md`.

### Criteria

All on this Mac's Docker Desktop (arm64), Compose project `t-087`, times in UTC on 2026-12-12. `run-on-testserver.sh` is `docker compose -p t-087 -f compose.dev.yml run --rm -T dev infra/ansible/run-on-testserver.sh`. HTTPS checks ran `curl -k --resolve <name>:443:<testserver's address>` from the `dev` service.

1. **`ansible-lint`:** `ansible-lint infra/ansible`, 21:00:37 to 21:00:44, on the final tree: "Passed: 0 failure(s), 0 warning(s) in 66 files processed of 76 encountered. Last profile that met the validation criteria was 'production'." **Pass.**
2. **By hand on a fresh 24.04 test server** (Ubuntu 24.04.5 LTS). **Pass.**
   - **Bootstrap,** 20:36:32 to 20:42:48, exit 0, `ok=66 changed=37`. The nginx tasks: "Write Zillsh's default HTTPS site…", "Enable…" and "Size the server-name hashes…" `changed`, then the handlers `nginx -t` (ok) and reload.
   - **Deploy** of instance `t087dom1`, Odoo 17.0, ports 8100 and 8101, no repositories, `letsencrypt`, `zill_domains` = `main-t087.zill.test` alone, after `fake-certbot.sh install main-t087.zill.test www-t087.zill.test`: 20:42:58 to 20:56:45, exit 0, `ok=61 changed=26`, `main-t087` `issued`, `url` `https://main-t087.zill.test`.
   - **Two domains added** with `instance_domains`: `www-t087` (redirects, allowed) and `shop-t087` (serves, not allowed). 20:56:56 to 20:57:04, exit 0, `ok=26 changed=6`: `www` `issued`, `shop` `failed` ("DNS problem: NXDOMAIN looking up A for shop-t087.zill.test…").
   - **Checks,** 20:57:07:

     ```
     == main-t087.zill.test   https /web/login?a=1  200                 subject: CN=main-t087.zill.test
     == www-t087.zill.test    https /web/login?a=1  301 https://main-t087.zill.test/web/login?a=1
                                                                        subject: CN=www-t087.zill.test
     == shop-t087.zill.test   https  curl: (35) TLS connect error: error:0A000458:SSL routines::tlsv1 unrecognized name
                              (TLSv1.3 (IN), TLS alert, unrecognized name (624)), curl exit 35
                              http  /web/login?a=1  200
     ```
   - **A second bootstrap,** 20:57:12 to 20:57:42, exit 0, **`ok=45 changed=0`**.
   - **Before the change:** with `sites-enabled/zill-default.conf` removed by hand and Nginx reloaded, `shop-t087` over HTTPS answered `200` with `subject: CN=main-t087.zill.test`, the instance's main site. A bootstrap (20:57:53 to 20:58:24, `ok=47 changed=2`: "Enable Zillsh's default HTTPS site" and the reload) put the link back, and `shop` failed the handshake again (curl exit 35).
   - **The bucket's limit,** checked with a stand-in site and `nginx -t`, removed afterwards: a 110-character `server_name` passes, 111 fails with "could not build server_names_hash, you should increase server_names_hash_bucket_size: 128".
3. **Another site claims 443's default,** on the same server. Zillsh's two files were removed first, as on a server where the other site came first. Then I added `sites-available/other-default`, linked into `sites-enabled`: `listen 443 ssl default_server` and `[::]:443`, a self-signed certificate for `other-default.test`, `return 200 "other-default\n"`. I also added `conf.d/other-hash.conf`, `server_names_hash_bucket_size 256;`. **Pass.**
   - **Bootstrap,** 20:58:58 to 20:59:28, exit 0, `ok=47 changed=2` (the hash file and the reload). The run's log:

     ```
     TASK [nginx : Leave port 443's default server to the site that claims it]
     ok: [testserver] => {"msg": "/etc/nginx/sites-enabled/other-default already claims port 443's default server. Zillsh leaves
       it alone and adds no default HTTPS site of its own, so a domain without a certificate, opened over https://, reaches that
       site instead of failing the handshake."}
     TASK [nginx : Write Zillsh's default HTTPS site, …]   skipping
     ```
   - **Afterwards:** `nginx -t` is successful, and there is no `zill-default.conf` in `sites-available` or `sites-enabled`. `zill-server-names.conf` holds only `server_names_hash_max_size 4096;`. The `sha256sum` of `other-default`, `other-hash.conf` and `nginx.conf` is the same before and after (`4fe0a15e…`, `2dbc28b1…`, `48c6a4ec…`). `shop-t087` over HTTPS answers `other-default`, `subject: CN=other-default.test`, and `main-t087` still answers 200.
   - **Again,** 20:59:37 to 21:00:07, exit 0, **`ok=45 changed=0`**.
   - **Extra check, before criterion 3:** with Zillsh's files in place, `conf.d/other-hash.conf` makes the configuration invalid (duplicate). The bootstrap (20:58:33 to 20:58:45, exit 2, `failed=1`, `changed=0`) stopped at "Check Nginx accepts its configuration". Its message: `Nginx refuses its configuration, so Zillsh changes nothing in it. Fix it, then run the bootstrap again. … "server_names_hash_bucket_size" directive is duplicate in /etc/nginx/conf.d/zill-server-names.conf:3`. This also shows that the `no_log` read still gives the assert Nginx's error.
4. **`server-bootstrap.spec.ts`** on a fresh 24.04 test server (`rm -sf testserver`, `up -d --wait testserver`), after `pnpm install --frozen-lockfile`. Command: `docker compose -p t-087 -f compose.dev.yml run --rm -T dev sh -c 'cd apps/api && pnpm exec vitest run src/engine/processors/server-bootstrap.spec.ts'`, 21:00:20 to 21:04:05, exit 0: **Test Files 1 passed (1), Tests 5 passed (5),** 223.47 s. **Pass,** first try. Afterwards the server has `zill-default.conf` and `zill-server-names.conf`, and `nginx -t` is successful.

### Decisions

1. **How another site's default is detected:** from `nginx -T`, which prints every file Nginx loads, includes expanded, each after `# configuration file <path>:`.
   - **The filter reads Nginx's tokens:** comments (a `#` where a word starts), quoted strings, and directives over several lines.
   - **It finds every `listen` whose address is port 443 at any address** (`443`, `*:443`, `[::]:443`, `1.2.3.4:443`) with `default_server`, or `default`, its old name.
   - **It leaves out Zillsh's own `sites-enabled/zill-default.conf`.** Port 4430, say, or a 443 `listen` without the flag, doesn't count.
   - **Any such site, at any address, means Zillsh adds none.** Defaults on different addresses could live together, but one rule is simpler and never risks a duplicate.
2. **When another site claims the default,** the bootstrap also removes Zillsh's own `zill-default.conf`, if an earlier bootstrap wrote it. So there is never a second default, and the server's state doesn't depend on which came first. The message names the files.
3. **A configuration Nginx refuses fails the bootstrap** before anything changes, with Nginx's error. That error is either the server owner's or a conflict they caused after Zillsh, such as a duplicate hash size. Nothing could be loaded anyway, and the next deploy's `nginx -t` would fail the same way. Once they fix it, the next bootstrap adapts: for example, if they delete a line of `zill-server-names.conf`, it stays out.
4. **`zill-server-names.conf` is always written,** with only the sizes no other file sets. When other files set both, it holds only its comment. That is one task with no removal, and the file says why it's empty.
5. **The reload goes through handlers** (`nginx -t`, then reload, the names `odoo_instance` uses), flushed at the end of the nginx role. So a later role that fails can't leave the files written but never loaded. A second run wouldn't notify again.
6. **`ssl_reject_handshake` also refuses clients that send no server name (SNI),** and HTTPS to the server's bare address. Every current browser and `curl` sends SNI.
7. **No contract change:** no variable or result field changed, and `playbook-contract.md` isn't edited. It isn't in this task's scope.
8. **Status:** set to `in_progress` at the start, as the coordinator asked. The file said `ready`.

**Rule slips:** I used plain shell tools on the host for files outside the repository. Heredocs and `mv` wrote and moved my scratch files: the variables, the curl script and the logs, all in the session's scratchpad. `tr` made a random test admin password for the deploy. `grep`, `sed -n`, `head` and `tail` read the logs, and `sleep` loops waited for runs. No repository file was edited by a host script. Every ansible, ansible-lint, pnpm and vitest command ran through Compose, as `t-087`.

### Follow-ups (proposals)

- **Domains longer than 110 characters** still fail `nginx -t` with a 128-byte bucket, as checked above. The domain rule allows up to 253. Two options:
  - the api refuses longer names;
  - the bucket becomes 320, enough for 253 characters: an element takes 8 + the name plus 2 rounded up to 8, and the bucket keeps 8 more.
- **The `server_bootstrap` paragraph of `playbook-contract.md`** could name the default HTTPS site and the hash sizes in one sentence, for the engine's readers.

### Cleanup

The Compose project `t-087` was taken down with `down -v` at the end. The owner's `zill` stack was never touched.
