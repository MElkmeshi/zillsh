---
id: T-092
title: Backups over SFTP, and a backup folder on a managed server
area: ansible
status: in_progress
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
