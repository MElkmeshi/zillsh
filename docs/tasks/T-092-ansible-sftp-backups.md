---
id: T-092
title: Backups over SFTP, and a backup folder on a managed server
area: ansible
status: done
depends_on: [T-091]
---

# T-092: Backups over SFTP, and a backup folder on a managed server

## Goal

- **Backups and restores** reach an SFTP storage as well as S3.
- **Zillsh can set up a folder on one of its managed servers** as an SFTP storage for every instance.

## Context

- [Decision 0011](../decisions/0011-backup-storages.md): points 1 to 4.
- `infra/ansible/roles/backup/`:
  - `backup.yml`, `restore.yml` and `prepare.yml`
  - `templates/rclone.conf.j2`: the credentials go in a root-only file for the run
- `infra/ansible/playbooks/instance_backup.yml` and `instance_restore.yml`: their `zill_s3_*` checks.
- `docs/architecture/playbook-contract.md` and `server-layout.md`.
- **The contract rule:** never change a variable or result field the engine already uses. Add new ones.

## Deliverables

1. **`zill_storage_kind`,** with `s3` (the default, so today's callers work unchanged) or `sftp`.
   - **For `sftp`:** `zill_sftp_host`, `zill_sftp_port`, `zill_sftp_user` and `zill_sftp_path`.
   - **Exactly one of** `zill_sftp_key` (a private key) or `zill_sftp_password`.
   - **`zill_sftp_host_key`:** one `known_hosts` line, which rclone must check (`known_hosts_file`).
   - **Where the secrets go:** both go only into the run's root-only files, never into a task's arguments or output (`no_log`). The password goes through rclone's `obscure` by stdin, never on a command line.
2. **Backups and restores over SFTP:**
   - **The same paths and file names** as S3: `<path>/<backup key>/database.dump` and `filestore.tar.gz`.
   - **The same results.**
   - **A plain error** when the host key doesn't match, the login fails, or the path isn't writable.
3. **A new playbook, `backup_folder`,** run on the managed server that holds the folder:
   - **`state=present`:**
     - **The user:** creates the system user `zillsh-backup`, with no shell and no password.
     - **The folder:** creates `zill_backup_folder` and a writable `backups/` inside it. The chroot is root-owned, as sshd requires.
     - **The key:** installs `zill_sftp_public_key` in the user's `authorized_keys`.
     - **The drop-in:** writes `/etc/ssh/sshd_config.d/zillsh-backup.conf` (`Match User zillsh-backup`, `ChrootDirectory`, `ForceCommand internal-sftp`, no forwarding), checks `sshd -t`, then reloads.
     - **The result:** `{path: "/backups"}`, the path as the SFTP user sees it.
   - **`state=absent`:** removes the drop-in, the user and its key.
     - **The folder's backups** are deleted only with `zill_delete_backups=true`.
     - `sshd -t` runs before the reload.
   - **Idempotent:** a second run reports `changed=0`.
4. **The docs:** `playbook-contract.md` and `server-layout.md` describe all of the above.

## Acceptance criteria

1. **`ansible-lint` passes.**
2. **By hand on a fresh 24.04 test server,** with an instance deployed:
   - `backup_folder` present on the same test server.
   - A backup of the instance to it over SFTP, with the key and the recorded host key. The files land in the folder.
   - A restore from it.
   - A wrong host key fails plainly.
   - A password login works too: set one for a second SFTP user by hand.
   - `backup_folder` absent: `sshd -t` passes, and SSH still works for the management user.
   - Paste the trimmed outputs into the Notes.
3. **`instance-jobs.spec.ts` passes once,** unchanged, on 24.04: the S3 path still works.

## Out of scope

- The API, the engine and the dashboard (T-093, T-094).

## Notes

### The work (2026-12-13, the first agent)

The first agent wrote everything in four commits, then was stopped before running any check: the work in progress (4c7718f), SFTP backup and restore (5446817), the `backup_folder` playbook (3ec9838), and the contract and server layout (6d78f75). It left no notes.

### Verification and one fix (2026-12-14, the second agent)

**Review of the first agent's code** against the Deliverables: all four are there, and match decision 0011, points 1 to 4. One fix, a0f9d2e:

- **The bug:** `present` handed everything under `backups/` to `zillsh-backup` on every run, with a recursive chown as root, while that user could be logged in. Over SFTP it can rename a folder and put a link in its place between the walk's listing and its chown, and so get a file elsewhere on the server chowned to it (`follow: false` covers only the last part of a path).
- **The fix:** the walk runs only when `backups/` is root's, as a removal leaves it. That's before this run installs the key and the drop-in, so no session can reach the folder meanwhile. A second run no longer walks the backups at all. The contract's wording still holds.

**The sshd `Match` question: no leak, so no `Match all`.** Ubuntu's `sshd_config` starts with `Include /etc/ssh/sshd_config.d/*.conf`, followed by `KbdInteractiveAuthentication no`, `UsePAM yes`, `X11Forwarding yes`, `PrintMotd no`, `AcceptEnv` and `Subsystem`. On 24.04 (OpenSSH_9.6p1 Ubuntu-3ubuntu13.20), sshd ends a `Match` at the end of the file it's in, whether it's the main file or a drop-in.

- **The committed drop-in, written by hand, without `Match all`:**
  - `sshd -t` passes. If the block had swallowed `UsePAM yes`, it would fail with "not allowed within a Match block".
  - `sshd -T` and `sshd -T -C user=ubuntu,host=x,addr=127.0.0.1` are identical to before.
- **A later drop-in, `zz-later.conf`,** with `LoginGraceTime 33` (allowed only globally) and `X11Forwarding no`: `sshd -t` passes, and `ubuntu` gets `logingracetime 33` and `x11forwarding no`. So the block doesn't reach the next drop-in in the same glob either.
- **With `Match all` appended:** the same output. It would change nothing.
- **Not checked on 26.04** (OpenSSH 10). The per-file scope has been in sshd since `Include` arrived (8.2), so it's expected to hold there too.

Outputs from the real run follow.

**1. `ansible-lint`:** `dc run --rm dev ansible-lint infra/ansible` gives `Passed: 0 failure(s), 0 warning(s) in 83 files processed of 94 encountered. Last profile that met the validation criteria was 'production'.` It passed before the fix and after it.

**2. By hand on a fresh 24.04 test server.** Setup:

- `server_bootstrap` took 1 min 41 s (14:56:09 to 14:57:50).
- `instance_deploy` of `t092inst` took 4 min 42 s (to 15:02:32): Odoo 17.0, no repositories, `create`.

Every run used `run-on-testserver.sh <playbook> - < vars.yml`, with the variables in files outside the repository. The storage key was a fresh ed25519 key. `zill_sftp_host` was `testserver`, port `22`, and the host key was `$ZILL_TESTSERVER_HOST_KEY`'s `<type> <key>`.

- **`present`** (`/srv/zillsh-backups`) took 7 s. Result `{"path": "/backups"}`:
  ```
  present 1: ok=17 changed=8 failed=0 skipped=4
  present 2: ok=15 changed=0 failed=0 skipped=6
  zillsh-backup:x:997:995::/var/lib/zillsh-backup:/usr/sbin/nologin    shadow: zillsh-backup:*
  drwxr-xr-x root          root          /srv/zillsh-backups
  drwx------ zillsh-backup zillsh-backup /srv/zillsh-backups/backups
  drwxr-xr-x root root /var/lib/zillsh-backup, /var/lib/zillsh-backup/.ssh
  -rw-r--r-- root root /var/lib/zillsh-backup/.ssh/authorized_keys: "restrict ssh-ed25519 AAAA… zillsh-t092"
  ```
- **`sshd -T` before and after `present`:**
  ```
  sshd -t ok
  global sshd -T: identical
  ubuntu sshd -T -C: identical
  sshd -T -C user=zillsh-backup: chrootdirectory /srv/zillsh-backups, forcecommand internal-sftp -u 0077,
    authorizedkeysfile /var/lib/zillsh-backup/.ssh/authorized_keys, authenticationmethods publickey,
    disableforwarding yes, permittty no, permittunnel no, permituserrc no, passwordauthentication no
  ssh as ubuntu after present: ok
  ```
- **The SFTP user's view,** with the storage key:
  ```
  sftp> pwd                  Remote working directory: /
  sftp> ls -la /             /. and /.. root's (0 0), /backups 997 995 drwx------
  ssh zillsh-backup@testserver id     This service allows sftp connections only.   rc=1
  ssh -W 127.0.0.1:22 zillsh-backup@… channel 0: open failed: administratively prohibited
  ssh -o PreferredAuthentications=password zillsh-backup@…   Permission denied (publickey).
  ```
- **A backup over SFTP with the key and the recorded host key,** run with `-vvv`, took 6 s:
  ```
  ok=19 changed=7 failed=0
  result: {"database_bytes": 1055785, "filestore_bytes": 67581, "odoo_version": "17.0"}
  -rw------- zillsh-backup zillsh-backup 1055785 /srv/zillsh-backups/backups/zill/t092team/addons/t092inst/20261214T120000Z/database.dump
  -rw------- zillsh-backup zillsh-backup   67581 /srv/zillsh-backups/backups/zill/t092team/addons/t092inst/20261214T120000Z/filestore.tar.gz
  (every folder on the way: drwx------ zillsh-backup)
  leak check of the -vvv log: "OPENSSH PRIVATE" 0 times, each of the key's 5 body lines 0 times
  /run/zill-rclone.*: none left
  ```
- **A restore from it.** Before the backup, the company was named "Before T-092 backup" and `t092-marker.txt` was put in the filestore. After the backup, the company was renamed "After T-092 backup" and the marker deleted. The restore took 13 s:
  ```
  ok=36 changed=16 failed=0, result {}
  SELECT name FROM res_company WHERE id = 1   → Before T-092 backup
  t092-marker.txt                             → "t092 marker"
  zill-odoo@t092inst active, http://127.0.0.1:8100/web/login 200
  ```
- **A wrong host key** (another ed25519 key) fails plainly, and nothing is written (no `20261214T130000Z` folder):
  ```
  instance_backup:  Could not reach SFTP storage zillsh-backup@testserver:22: its host key doesn't match the one recorded for it, so nothing was sent to it
  instance_restore: Could not read SFTP storage zillsh-backup@testserver:22: its host key doesn't match the one recorded for it, so nothing was sent to it
  ```
- **A password login.** By hand: `useradd --create-home --shell /usr/sbin/nologin sftppass`, its password `T092 pass $1 'q' "x"` set with `chpasswd` on stdin, and `zz-t092-sftppass.conf` with `Match User sftppass` / `PasswordAuthentication yes` / `ForceCommand internal-sftp`. The test server's own `zill.conf` says `PasswordAuthentication no`. The run used `zill_sftp_password`, the relative path `backups`, and the host key as a `known_hosts` line, `testserver ssh-ed25519 AAAA…`. The backup was run with `-vvv`:
  ```
  backup:  ok=20 changed=8 failed=0, result {"database_bytes": 1055148, "filestore_bytes": 67578, "odoo_version": "17.0"}
           /home/sftppass/backups/zill/t092team/addons/t092inst/20261214T140000Z/{database.dump,filestore.tar.gz}
           leak check of the -vvv log: "T092 pass" 0 times
  restore: ok=37 changed=17 failed=0
  ```
- **The other plain errors:**
  ```
  wrong password:          Could not reach SFTP storage sftppass@testserver:22: the login failed: it refused sftppass with this password
  zill_sftp_path "/" (the chroot, root's):  Could not reach SFTP storage zillsh-backup@testserver:22: zillsh-backup can't write to /
  both key and password:   exactly one of zill_sftp_key and zill_sftp_password must be given; zill_sftp_key must be a private key without a passphrase, in OpenSSH or PEM format
  folder /home/ubuntu/backups:  /home/ubuntu must be a folder owned by root and writable by root alone: sshd locks the SFTP user into /home/ubuntu/backups only when it and every folder above it are. Choose another folder.  (ok=4 changed=0)
  ```
- **S3, by hand, without `zill_storage_kind`** (the dev `s3` service): backup `ok=17 changed=5 failed=0`, result `{"database_bytes": 1055148, "filestore_bytes": 67578, "odoo_version": "17.0"}`. Restore `ok=34 changed=14 failed=0`. The secret key appears 0 times in the log.
- **`absent`,** without `zill_delete_backups`. First the by-hand password user and its drop-in were removed:
  ```
  absent 1: ok=15 changed=5 failed=0    "The backups in /srv/zillsh-backups/backups stay on this server, owned by root."
  absent 2: ok=12 changed=0 failed=0
  sshd -t ok
  global sshd -T: identical to before present
  ubuntu sshd -T -C: identical to before present
  sshd_config.d: zill.conf only; no user zillsh-backup, no group, no /var/lib/zillsh-backup
  drwx------ root root … /srv/zillsh-backups/backups/…/20261214T120000Z/database.dump (all of it root's, kept)
  ssh as ubuntu after absent: ok
  ```
- **`present` again after `absent`,** to exercise the fix. A link `backups/zill/link-to-hostname → /etc/hostname` was put in by hand first:
  ```
  present 3: ok=18 changed=8   "Give the SFTP user the backups a removal handed to root": changed
  present 4: ok=15 changed=0   the same task: skipping
  every file under backups/ is zillsh-backup's again; the link itself is too (lrwxrwxrwx zillsh-backup), /etc/hostname stays root root
  restore of the kept 20261214T120000Z backup over SFTP: ok=36 changed=16 failed=0
  ```
- **`absent` with `zill_delete_backups: true`:**
  ```
  ok=14 changed=5 ("Delete the backups": changed, "Hand the backups to root": skipping); again: ok=11 changed=0
  sshd -t ok; /srv/zillsh-backups is left, empty, root's; ssh as ubuntu after absent with delete: ok
  ```
- **A drop-in sshd refuses.** By hand, `zz-broken.conf` held `NotAnOption yes`, then `present` ran. "Remove the new drop-in" was changed, then:
  ```
  sshd refuses its settings with the SFTP user's drop-in, so the drop-in was taken back and sshd keeps running as it was: /etc/ssh/sshd_config.d/zz-broken.conf: line 1: Bad configuration option: NotAnOption …
  ```
  `sshd_config.d` then held only `zill.conf` and `zz-broken.conf`. After the broken file was removed, `absent` cleaned up the user and folder that the failed run had created.

**3. The deploy specs, unchanged,** on a fresh 24.04 test server (`dc rm -sf testserver`, `dc up -d --wait postgres redis testserver s3`), after `pnpm install --frozen-lockfile`.

- **Command:** `dc run --rm -T dev sh -c 'cd apps/api && pnpm exec vitest run src/engine/processors/instance-jobs.spec.ts src/engine/processors/backup-jobs.spec.ts'`, 15:07:49 to 15:24:56, exit 0.
- **Result:** `Test Files 2 passed (2)`, `Tests 5 passed (5)`, `Duration 1025.11s`. **Pass**, first try.

| Spec | Result | Time |
|---|---|---|
| `instance-jobs.spec.ts` | "creates, updates on a push and on demand, copies, and removes without a trace": pass | 703.7 s (11 min 44 s), its bootstrap of the fresh server included |
| `backup-jobs.spec.ts` | 4 of 4 pass, among them "backs up a production instance and restores its data" | 316.5 s (5 min 17 s) |

- **Why `backup-jobs.spec.ts` too:** `instance-jobs.spec.ts` never backs up, so on its own it can't show that the S3 path still works, which is the criterion's purpose. `backup-jobs.spec.ts` backs up to the dev `s3` service and restores through the engine, which passes no `zill_storage_kind`. The by-hand S3 backup and restore above check the same at the playbook level.
- **The by-hand deploy,** for comparison: `instance_deploy` of a new Odoo 17.0 instance with a full mirror cache took 4 min 42 s, after a 1 min 41 s bootstrap.

**Decisions and things for T-093:**

- **No `Match all`** in the drop-in, since sshd scopes a `Match` to its own file (above). If 26.04's sshd ever behaves otherwise, the drop-in's last line is the place for it.
- **The wrong-host-key message** ends "so nothing was sent to it" for a restore too. That's accurate: rclone stops at the handshake, before it sends the key or the password.
- **The refused-drop-in message** quotes sshd's stderr as it is. sshd ends its lines with `\r\n` there, so the JSON shows them. They're harmless in the log.
- **For T-093,** to back up to a backup folder:
  - **The engine passes** `zill_sftp_port` as a number and `zill_sftp_host_key` as the recorded `<type> <key>`, and takes `path` from `backup_folder`'s result.
  - **Every instance's server must reach the folder's server on its SSH port.** A firewall that lets only the control plane reach port 22 blocks backups, with rclone's connection error as the message.
