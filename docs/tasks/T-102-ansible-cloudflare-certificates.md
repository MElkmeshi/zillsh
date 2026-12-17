---
id: T-102
title: Certificates through Cloudflare's DNS
area: ansible
status: done
depends_on: []
---

# T-102: Certificates through Cloudflare's DNS

## Goal

M21's playbook part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M21):

- A domain whose zone is on Cloudflare gets its certificate with certbot's `dns-cloudflare` plugin instead of the HTTP check. That works with Cloudflare's proxy on.
- The token is on the server only during the run.

## Context

- **The design:** decision 0012, M21, points 3 and 5.
- **The domains today** ([decision 0009](../decisions/0009-domains.md)):
  - `infra/ansible/roles/odoo_instance/tasks/domains.yml`, which serves each uncertified domain over HTTP for certbot first, then runs certbot per domain
  - `delete_certificates.yml`
  - the `instance_domains` playbook and the deploy that do the same
  - A certbot failure never fails a run: the result says which domains got certificates.
- **certbot** is installed by `odoo_deps` (`certbot`, `python3-certbot-nginx`).
- **The fake certbot:** `infra/ansible/tests/fake-certbot.sh` stands in for certbot on the dev test server. See "Fake certbot" in `infra/ansible/AGENTS.md`.
- **The contract:** `docs/architecture/playbook-contract.md`, which is yours. Secrets arrive in `vars.json` (0600) and every task that handles one sets `no_log: true`.

## Deliverables

1. **The plugin:** `odoo_deps` installs `python3-certbot-dns-cloudflare` with certbot.
2. **The new variables** for `instance_domains` and the deploy, in the contract:
   - Each domain gets a `challenge`, `http` (today's, the default) or `cloudflare`.
   - `cloudflare_token` is a secret, `no_log`, required only when some domain's `challenge` is `cloudflare`.
3. **A `cloudflare` domain:**
   - **The credentials file:** a root-only file (0600, in a 0700 folder) holds `dns_cloudflare_api_token = …`. It is removed at the end of the run whatever happened (`block`/`always`), and never logged.
   - **The certificate:** `certbot certonly --dns-cloudflare --dns-cloudflare-credentials <file> --no-autorenew --cert-name=<domain> -d <domain>`, with the other options the HTTP path already uses (email, agree, non-interactive).
   - **Renewing** forces the same.
   - It doesn't need the HTTP site first.
   - **A failure** is recorded per domain, as today.
   - **The certificate** is in certbot's usual place, so the Nginx site is the same.
4. **The fake certbot accepts the DNS path:**
   - It checks that `--dns-cloudflare-credentials` names a file that exists, has mode 0600 and holds a `dns_cloudflare_api_token` line.
   - It records in its log that the certificate came by DNS, so specs can tell.
   - It issues as for HTTP, for allowed names.
5. **The contract and `infra/ansible/AGENTS.md`** say all this.

## Acceptance criteria

1. **ansible-lint** reports 0 failures.
2. **By hand, on the test server** (as T-092 did), with the fake certbot, each passes:
   - A run with one `http` and one `cloudflare` domain issues both, and the fake certbot's log shows the DNS one came by DNS.
   - The credentials file is gone after the run, both after success and after a failed certbot.
   - Renewing a `cloudflare` domain works.
   - A run without `cloudflare_token`, but with a `cloudflare` domain, fails that domain plainly without failing the run.
   - The token never appears in the run's output: grep for it.
3. **The engine's deploy spec for domains,** `apps/api/src/engine/processors/instance-domains.spec.ts`, still passes with only `http` domains. Run it once at the end.

## Out of scope

- Choosing which domains use Cloudflare: the engine does that in T-104.
- The fake Cloudflare API (T-103).

## Notes

### What was built

- **The plugin:** `odoo_deps` installs `python3-certbot-dns-cloudflare` with `certbot` and `python3-certbot-nginx` (2.0.0-1 on 24.04, beside certbot 2.9.0).
- **`challenge` per domain:** checked in `domain_problems` (`filter_plugins/odoo_instance.py`). The default `odoo_instance_cloudflare_domains` lists the `cloudflare` ones.
- **`zill_cloudflare_token`:** checked in `check_domains.yml` by the new filter `cloudflare_token_problems`, whose message never holds the token.
- **`tasks/domains.yml`** splits the certificates to get and to renew by challenge:
  - The `http` ones get their certificates as before. Their renewals changed after the review: below.
  - The HTTP site is written and loaded before certbot only when an `http` domain needs certbot.
  - The `cloudflare` ones go to the new `tasks/cloudflare.yml`.
- **`tasks/cloudflare.yml`,** only with a token:
  - installs `python3-certbot-dns-cloudflare` if the server lacks it (added after the review: below);
  - removes `/run/zill-cloudflare.*` folders older than a day, as backups do with rclone's;
  - creates `/run/zill-cloudflare.<random>` with `tempfile` (root's, 0700);
  - writes `cloudflare.ini` (root's, 0600) from `templates/cloudflare.ini.j2`, with `no_log`;
  - runs certbot for each domain, `failed_when: false`, notifying the Nginx reload;
  - removes the folder in `always`.
  - The folder, the file and their removal report no change: they are gone when the run ends, so the contract's `changed=0` still holds, even with a `cloudflare` domain that keeps failing.
- **Results:** `domain_results` takes the Cloudflare attempts and, as a new argument, the `cloudflare` domains that a run without a token would have asked for or renewed.
- **The fake certbot:** the DNS path, its checks, a log, `fake-certbot.sh log`, `certonly --force-renewal`, which renews as certbot does, and, after the review, certbot's renewal settings.
- **Docs:**
  - `playbook-contract.md`: the variables, `challenge`, `zill_renew`, and a section "Through Cloudflare's DNS" at the end of Domains
  - `server-layout.md`: the plugin, the certificates' renewal, and the token's file
  - `infra/ansible/AGENTS.md`: the layout and "Fake certbot"

### For T-104: variables, results, a missing token

**The variables,** for `instance_domains` and `instance_deploy`:

- **`challenge`,** a field of each `zill_domains` item: `"http"` or `"cloudflare"`.
  - Optional: a missing `challenge` is `http`, so today's callers need no change.
  - Any other value fails the run's checks, for example `zill_domains item 3 (www.cf.zill.test): challenge must be http or cloudflare`; so does `null`.
  - `instance_configure`, `instance_stop` and `instance_start` check it and ignore it.
- **`zill_cloudflare_token`,** a top-level string, secret. The name has the `zill_` prefix, as every engine variable does, not the task's `cloudflare_token`.
  - Absent, `null` or `""` means no token.
  - Otherwise it must be printable ASCII without spaces, or the checks fail with `zill_cloudflare_token must be a Cloudflare API token: printable characters without spaces`.
  - Pass it only when some domain is `cloudflare`. Passed anyway, it reaches the server only if a `cloudflare` domain needs a certificate or a renewal.
- **Renewing:** put the name in `zill_renew`, as for `http`.
  - A `cloudflare` domain runs `certbot certonly --dns-cloudflare --dns-cloudflare-credentials /run/zill-cloudflare.<random>/cloudflare.ini --no-autorenew --non-interactive --agree-tos --email=<zill_tls_email> --cert-name=<d> -d <d> --force-renewal`; a first certificate is the same command without `--force-renewal`.
  - Because of `--no-autorenew`, certbot's timer never renews these certificates: only the engine's renewal runs do.
  - An `http` domain in `zill_renew` runs its first certificate's command too, `certbot certonly --nginx --non-interactive --agree-tos --email=<zill_tls_email> --cert-name=<d> --domains=<d> --deploy-hook=systemctl reload nginx`, with `--force-renewal`.
  - **A renewal moves a certificate to the challenge the engine passes.** One first issued over HTTP moves to DNS at its first `cloudflare` renewal. One first issued through DNS moves back to HTTP at its first `http` renewal: its renewal settings return to the Nginx plugin and lose `autorenew = False`, so certbot's timer renews it again. So after "Remove token", the engine sends the team's domains back as `http`, and renews each DNS certificate once through `zill_renew`.

**The result** keeps its shape. `domains` holds one `{name, certificate, expires_at, error}` per domain, in `zill_domains` order, for `cloudflare` domains as for `http` ones. There is no `challenge` field in it: the engine knows what it passed.

- `issued`: the certificate is in `/etc/letsencrypt/live/<d>/`, and the site serves it as for `http`.
- `failed`: certbot's error, for example `DNS problem: NXDOMAIN looking up TXT for _acme-challenge.shop.cf.zill.test - check that a DNS record exists for this domain`.

**A missing token:** certbot isn't run, nothing is written to the server, and the run exits 0. Each `cloudflare` domain the run would have asked for reports `"certificate": "failed", "expires_at": null`, and each one in `zill_renew` with a certificate reports `"certificate": "issued"` with its old expiry. Both carry this exact error:

```
No Cloudflare API token was given, and a certificate through Cloudflare's DNS needs one
```

**The fake certbot, for T-104's deploy spec:**

- **Allowing:** a `*.cf.zill.test` name is allowed exactly as an HTTP one, by its full name: `fakeCertbot('install', 'domains.zill.test', 'www.cf.zill.test')`, or `allow`.
- **The log:** `install` empties it. `fakeCertbot('log')` returns it, one line per certificate made, `<issued|renewed> <name> by <http|dns-cloudflare>`.
- **How a spec tells it came by DNS:** the line `issued www.cf.zill.test by dns-cloudflare`, or `renewed www.cf.zill.test by dns-cloudflare` for a renewal. `by dns-cloudflare` also proves the playbook's credentials file passed the fake's checks: root's 0600, in root's 0700 folder, with a `dns_cloudflare_api_token` line.
- **Failures** add no line. A name not on the allow list fails with the TXT error above.
- **Cloudflare:** the fake never reads the token or calls Cloudflare, so T-103's fake API isn't involved in issuing on the test server. Only the engine's zone listing uses it.

### Decisions (the smallest option, where the task left it open)

1. **The token's name** is `zill_cloudflare_token`, for the `zill_` rule.
2. **A renewal is `certonly … --force-renewal`, not `certbot renew`,** so the command line's authenticator and this run's credentials path apply. `renew` would reuse the stored authenticator and the stored path of a folder that no longer exists, and it can't move an HTTP certificate to DNS. After the review, the `http` renewal is the same: its first certificate's command with `--force-renewal`.
3. **The token's file** is `/run/zill-cloudflare.<random>/cloudflare.ini`, made with `tempfile` as rclone's is, with the same cleanup after a killed run (more than a day old). It is in memory, and per run, so two runs on one server don't share it.
4. **No `--deploy-hook` on the DNS path:** the run's own handler reloads Nginx, and certbot never renews these certificates by itself.
5. **The plugin comes with the bootstrap, and with the run that needs it** (after the review). A server bootstrapped before T-102 gets it from its first run with a token and a `cloudflare` domain to certify, before certbot.
   - apt refreshes its lists only when they are more than an hour old, as the bootstrap's `common` role does, and reports no change when the plugin is there.
   - If apt fails (`failed_when: false`), the run goes on, and certbot fails those domains with its own error, as any certbot failure does. A deploy then never fails because of a plugin.
6. **`server-tools.yml` is unchanged:** the plugin is part of Certbot (Apache-2.0), as the Nginx plugin is, and the About page's spec expects eight tools.
7. **`CERTBOT_NOISE` skips "Encountered exception during recovery".** Real certbot prints it before the error itself when a DNS plugin's cleanup also fails. This was never seen here: no real Cloudflare was used.
8. **The fake also checks owners, and the folder's 0700.** The task asked only for the file's 0600 and the token line; the extra checks prove the playbook's "root-only file in a 0700 folder" with every DNS certificate.

### Follow-ups

1. **Done in T-102, after the review: a domain that goes back from `cloudflare` to `http`.**
   - **The problem:** when a team removes its token, or the zone leaves it, the domain's certificate keeps renewal settings that say `dns-cloudflare` and `autorenew = False`. Its `http` renewal (`certbot renew --force-renewal`) would reuse the stored authenticator and a credentials path that no longer exists, so it failed.
   - **The fix:** an `http` renewal is now `certbot certonly --nginx … --force-renewal`.
   - **The fake** now models the renewal settings.
   - **The evidence** is under "Review fixes", below.
2. **Still open: the real Cloudflare path never ran.** There was no real account, as the rules require. Watch the first real issue and renewal.
3. **Done in T-102, after the review: existing servers get the plugin at the run that needs it,** with no "Bootstrap again".

### Criteria

All on this Mac's Docker Desktop (arm64), Compose project `t-102`, times in UTC on 2026-12-17. `run-on-testserver.sh` is `docker compose -p t-102 -f compose.dev.yml run --rm -T dev infra/ansible/run-on-testserver.sh <playbook> - < <vars>`, with the variables tagged `!unsafe` as the engine tags them, in files outside the repository. The token was always the fake `zill-dev-cloudflare-token`.

1. **`ansible-lint`:** `ansible-lint infra/ansible` on the final tree, 14:09:57 to 14:10:04: "Passed: 0 failure(s), 0 warning(s) in 85 files processed of 96 encountered. Last profile that met the validation criteria was 'production'." **Pass.**
2. **By hand on a fresh 24.04 test server** (Ubuntu 24.04.5 LTS). **Pass, all five.**
   - **Setup:**
     - `server_bootstrap`, 13:58:20 to 13:59:41, exit 0, `ok=67 changed=37`. "Install certbot for Let's Encrypt certificates" `changed`; `dpkg -l` then lists `python3-certbot-dns-cloudflare 2.0.0-1`, and `certbot plugins` lists `dns-cloudflare`. The real certbot's `--help all` knows every option the playbook passes.
     - `fake-certbot.sh install main-t102.zill.test www-t102.zill.test www.cf.zill.test api.cf.zill.test`.
     - `instance_deploy` of `t102dom1`, Odoo 17.0, ports 8100 and 8101, no repositories, `letsencrypt`, `zill_domains` = `main-t102.zill.test` alone: 14:00:39 to 14:03:56, exit 0, `ok=61 changed=26`, `main-t102` `issued`.
   1. **One `http` and one `cloudflare` domain, both issued.** `instance_domains` with `main-t102` (no `challenge`), `www-t102.zill.test` (`http`, redirects), `www.cf.zill.test` (`cloudflare`) and the token, run with `-vvv`: 14:07:07 to 14:07:15, exit 0, `ok=33 changed=7`.

      ```
      result: main-t102 issued 2027-03-17T14:03:54Z, www-t102 issued 2027-03-17T14:07:11Z,
              www.cf.zill.test issued 2027-03-17T14:07:13Z, every error null
      the command: ["certbot", "certonly", "--dns-cloudflare", "--dns-cloudflare-credentials",
        "/run/zill-cloudflare.0kqof6bn/cloudflare.ini", "--no-autorenew", "--non-interactive", "--agree-tos",
        "--email=ops@t102.test", "--cert-name=www.cf.zill.test", "-d", "www.cf.zill.test"]
      "Write the Cloudflare token for certbot": "censored": "the output has been hidden due to the fact that 'no_log: true' …"
      fake-certbot.sh log:
        issued main-t102.zill.test by http
        issued www-t102.zill.test by http
        issued www.cf.zill.test by dns-cloudflare
      https www.cf.zill.test/web/login?a=1   200, subject: CN=www.cf.zill.test
      https www-t102.zill.test/web/login?a=1 301 https://main-t102.zill.test/web/login?a=1, subject: CN=www-t102.zill.test
      ```

      The same run again, 14:07:34: exit 0, **`changed=0`**, every Cloudflare task skipped.
   2. **The credentials file is gone, after success and after a failed certbot.**
      - After run 1, `ls -d /run/zill-cloudflare.*` gives "No such file or directory".
      - A failed certbot: `shop.cf.zill.test` (`cloudflare`, not on the allow list) added, with the token. Run twice, 14:07:43 (exit 0, `ok=28 changed=3`) and 14:07:49 (exit 0, **`changed=0`**). After each, there is no `/run/zill-cloudflare.*`.
      - Its result is `failed`, `DNS problem: NXDOMAIN looking up TXT for _acme-challenge.shop.cf.zill.test - check that a DNS record exists for this domain`.
      - In that run, the four tasks that write, enable, check and load the site for certbot were skipped, and so were the `http` certbot tasks: the DNS path doesn't load the site first.
   3. **Renewing a `cloudflare` domain:** `zill_renew: ["www.cf.zill.test"]` with the token, `-v`, 14:08:03, exit 0, `ok=28 changed=2`.
      - The command ended `"--cert-name=www.cf.zill.test", "-d", "www.cf.zill.test", "--force-renewal"]`, and certbot said "Renewing an existing certificate for www.cf.zill.test".
      - The expiry went from `2027-03-17T14:07:13Z` to `2027-03-17T14:08:06Z`.
      - The log gained `renewed www.cf.zill.test by dns-cloudflare`.
      - No `/run/zill-cloudflare.*` afterwards.
   4. **No token, with a `cloudflare` domain:** `api.cf.zill.test` (`cloudflare`, allowed) added, `zill_renew: ["www.cf.zill.test"]`, no `zill_cloudflare_token`. 14:08:17, **exit 0**, `ok=25 changed=3`.
      - Every task of `cloudflare.yml` was skipped. The log gained nothing, `/run` holds no token folder, and `/etc/letsencrypt/live/` has no `api.cf.zill.test`.

      ```
      www.cf.zill.test  "certificate": "issued", "expires_at": "2027-03-17T14:08:06Z",
                        "error": "No Cloudflare API token was given, and a certificate through Cloudflare's DNS needs one"
      api.cf.zill.test  "certificate": "failed", "expires_at": null,
                        "error": "No Cloudflare API token was given, and a certificate through Cloudflare's DNS needs one"
      main-t102, www-t102: issued, error null
      ```
   5. **The token never appears:**
      - `grep -c` over the output of every run above, including the 1,629-line `-vvv` run: 0 lines with `zill-dev-cloudflare-token`.
      - On the test server afterwards: `journalctl | grep -c` gives 0, and `grep -rlI` over `/` (without `/proc`, `/sys` and `/dev`) finds 0 files. Ansible's module log on the server shows the certbot command with the file's path only.
      - A malformed token, `"zill-dev bad token"`, fails the checks with exit 2 and `zill_cloudflare_token must be a Cloudflare API token: printable characters without spaces`. The output has 0 lines with the token.
   - **The fake's checks,** by hand on the test server, with `certbot certonly --dns-cloudflare --dns-cloudflare-credentials <file> --cert-name=api.cf.zill.test`:

     ```
     file 0644                 → "Zillsh's fake certbot: /root/t102/cf.ini must be root's with mode 0600, not root 644", exit 1
     file 0600                 → issued, exit 0 (then deleted with certbot delete)
     folder 0755               → "… the folder of /root/t102/cf.ini must be root's with mode 0700, not root 755", exit 1
     no token line             → "… /root/t102/cf.ini has no dns_cloudflare_api_token line", exit 1
     no file                   → "File not found: /root/t102/none.ini", exit 1
     ```
3. **The engine's deploy spec,** once, on a fresh 24.04 test server (`dc rm -sf testserver`, `dc up -d --wait testserver`, after `pnpm install --frozen-lockfile`). Command: `dc run --rm -T dev sh -c 'cd apps/api && pnpm exec vitest run src/engine/processors/instance-domains.spec.ts'`, under `caffeinate -i`, 14:08:57 to 14:13:30. Exit 0, **Test Files 1 passed (1), Tests 1 passed (1)**, 271.61 s, first try. **Pass.** The engine passes no `challenge`, so every domain was `http`.

### Review fixes (2026-12-17, after the coordinator's review)

Two of the follow-ups were fixed in T-102. They are in commits `47fe93c`, `7c49981`, `8ea4c3d` and `464646d`.

1. **An `http` renewal is the first certificate's command with `--force-renewal`:** `certbot certonly --nginx --non-interactive --agree-tos --email=… --cert-name=<d> --domains=<d> --deploy-hook=systemctl reload nginx --force-renewal`, in place of `certbot renew`.
2. **`cloudflare.yml` installs `python3-certbot-dns-cloudflare` before certbot,** when a token is given and a `cloudflare` domain needs a certificate or a renewal: `state: present`, `cache_valid_time: 3600`, `failed_when: false`. The bootstrap still installs it.
3. **The fake certbot keeps certbot's renewal settings** in each `/etc/letsencrypt/renewal/<name>.conf` under `[renewalparams]`, though only some of them:
   - the authenticator;
   - `installer = nginx` and `renew_hook` for Nginx;
   - `dns_cloudflare_credentials` for DNS;
   - `autorenew = False` with `--no-autorenew`.

   `certonly` rewrites them from its command line, and `renew` reuses them. The real certbot also keeps `server`, `key_type`, `account` and others, which no playbook depends on.

**The real certbot's behaviour, from its own code,** certbot 2.9.0 on the test server:

- **What a renewal does to the file:** `main.certonly` → `renewal.renew_cert` → `RenewableCert.save_successor` → `storage.update_configuration` → `write_renewal_config(…, relevant_values(config))`. That updates `[renewalparams]` with the values the command line set, then deletes every key not among them (storage.py, line 152: `for k in config["renewalparams"]: if k not in relevant_data: del …`). `relevant_values` keeps only options in `renewal.CONFIG_ITEMS` (which holds `autorenew` and `authenticator`) or a plugin's namespace, and only those `set_by_user`.
- **So an HTTP `certonly` drops `autorenew = False`:** it doesn't set `autorenew`, so `autorenew = False` goes, and so does `dns_cloudflare_credentials`. `record_chosen_plugins` sets `authenticator` and `installer` to `nginx` at run time, which counts as set by the user.
- **Run against certbot's real code:** a script outside the repository, piped into the test server's `python3`. It ran certbot's argument parser, `choose_configurator_plugins` and `update_configuration` on the playbook's two command lines, without the ACME exchange, in a temporary config folder. Trimmed of the folder lines:

  ```
  === after the first certificate through Cloudflare's DNS
  [renewalparams]
  autorenew = False
  authenticator = dns-cloudflare
  dns_cloudflare_credentials = /run/zill-cloudflare.abc/cloudflare.ini
  server = https://acme-v02.api.letsencrypt.org/directory
  key_type = ecdsa
  --> autorenewal_is_enabled: False
  === after the HTTP renewal (certonly --nginx ... --force-renewal)
  [renewalparams]
  authenticator = nginx
  server = https://acme-v02.api.letsencrypt.org/directory
  key_type = ecdsa
  renew_hook = systemctl reload nginx
  installer = nginx
  --> autorenewal_is_enabled: True
  ```

**The checks,** project `t-102`, a fresh 24.04 test server, bootstrapped 14:18:58 to 14:20:06 (`ok=67 changed=37`):

1. **`ansible-lint`:** "Passed: 0 failure(s), 0 warning(s) in 85 files processed of 96 encountered. Last profile that met the validation criteria was 'production'." `sh -n` of the fake also passed. **Pass.**
2. **By hand, with the fake certbot,** `install main-t102.zill.test www.cf.zill.test`. **Pass, all three.**
   - **The setup:** `apt-get remove -y python3-certbot-dns-cloudflare` left no package (`dpkg-query`: "no packages found"), and `certbot plugins` listed only `nginx`, `standalone` and `webroot`. `t102dom1` was then deployed, 14:23:43 to 14:26:45, exit 0, `main-t102` `issued`.
   - **A server without the plugin gets it, and a repeat run is `changed=0`.** `instance_domains` with `www.cf.zill.test` (`cloudflare`, allowed), `shop.cf.zill.test` (`cloudflare`, not allowed) and the token ran twice:
     - **14:26:54:** exit 0, `ok=29 changed=5`. "Install certbot's Cloudflare DNS plugin if the server lacks it" was `changed`, before certbot. `dpkg-query` then gave `python3-certbot-dns-cloudflare 2.0.0-1 install ok installed`. `www.cf` was `issued`, by `dns-cloudflare` in the log.
     - **14:27:04:** exit 0, `ok=27 changed=0`. The plugin task was `ok`, and certbot tried `shop.cf` again: `failed`, with the TXT error.
     - No `/run/zill-cloudflare.*` was left after either run.
   - **A `cloudflare` certificate renewed as `http`:**
     - **Before,** after the DNS certificate (expiring `2027-03-17T14:27:01Z`), its renewal file held:

       ```
       [renewalparams]
       authenticator = dns-cloudflare
       dns_cloudflare_credentials = /run/zill-cloudflare.b6whmlxe/cloudflare.ini
       autorenew = False
       ```

     - **The old command fails on it.** `certbot renew --non-interactive --cert-name=www.cf.zill.test --force-renewal`, by hand, gave `File not found: /run/zill-cloudflare.b6whmlxe/cloudflare.ini`, exit 1. That's the bug: the fake now models certbot's `renew`.
     - **The fix:** `instance_domains` with `www.cf.zill.test` as `http` and `zill_renew: ["www.cf.zill.test"]`, no token, `-v`, 14:27:19: exit 0, `ok=30 changed=5`. The command was `["certbot", "certonly", "--nginx", "--non-interactive", "--agree-tos", "--email=ops@t102.test", "--cert-name=www.cf.zill.test", "--domains=www.cf.zill.test", "--deploy-hook=systemctl reload nginx", "--force-renewal"]`, and certbot said "Renewing an existing certificate for www.cf.zill.test". The expiry moved to `2027-03-17T14:27:22Z`, error `null`, and the log gained `renewed www.cf.zill.test by http`.
     - **After,** the renewal file holds no `autorenew` line (`grep -c autorenew` gives 0):

       ```
       [renewalparams]
       authenticator = nginx
       installer = nginx
       renew_hook = systemctl reload nginx
       ```
   - **The token in each run's output:** 0 lines in each of the three runs.
3. **The deploy spec,** `instance-domains.spec.ts`, once more, on a fresh 24.04 test server (`dc rm -sf testserver`, `dc up -d --wait testserver`): 14:27:41 to 14:32:07, exit 0, **Test Files 1 passed (1), Tests 1 passed (1)**, 264.92 s, first try. **Pass.** Its "Renew certificate" step renews an `http` domain, so it ran the new `certonly --nginx … --force-renewal` through the engine, with a later expiry as before.
