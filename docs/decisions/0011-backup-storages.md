# 0011: Several backup storages (M19)

Date: 2026-12-13

## Context

The owner's item 5 of [decision 0008](0008-owner-batch-2026-12-11.md): several backup storages, not just one. Decision 0008 already holds the owner's first answer: a team has several storages and marks one as the default, and each instance backs up to the storage it chooses, the default unless changed.

**What exists today:**
- **One storage per team:** the `backup_storages` table is keyed by team, and it's always S3-compatible: endpoint, region, bucket, prefix and keys.
- **Retention** (keep daily, weekly, monthly) is set on the storage.
- **Uploads and restores** run on the instance's server with rclone 1.76.0, pinned by the backup role. The credentials are written to a root-only file for the run, and removed after.
- **The control plane** prunes and deletes with the AWS SDK. A download is a presigned URL.

## Decision

The owner's answers are marked (owner). The rest are the coordinator's calls, which follow from them.

1. **Three kinds of storage (owner):**
   - **S3-compatible,** as today.
   - **SFTP:** any SSH server, such as a Hetzner Storage Box or a NAS.
   - **A folder on one of the team's managed servers.**
2. **The folder on a server is SFTP set up by Zillsh (owner):** any instance, on any server, can back up to it.
   - **On the chosen server,** Zillsh creates an SFTP-only user, `zillsh-backup`, chrooted to the folder, through a drop-in in `/etc/ssh/sshd_config.d/`, checked with `sshd -t` before the reload.
   - **The host key** is the server's own, already recorded by Zillsh.
   - **Removing the storage** removes the user and the drop-in. It never removes the folder's backups unless asked.
3. **One key per storage,** not one per instance server. This was the coordinator's call, narrowing what the owner's option described; the owner confirmed it on 2026-12-14, with a "new key" action to come for a storage whose key may have leaked. The reason: the key reaches an instance's server only for the length of a run, in a root-only file, as S3 keys do today, so per-server keys add nothing but more keys to manage.
4. **SFTP logs in with a key by default, and a password is allowed (owner):**
   - **The key:** Zillsh generates an ed25519 key per storage and shows its public part to add on the SFTP server.
   - **A password** can be entered instead, for boxes that need one.
   - **Both are stored encrypted,** and neither ever appears in a log, a payload or a command line.
   - **The host key** is recorded by "Test connection" when the storage is added, and checked on every use after, as for servers.
5. **Several storages, one default (owner):**
   - **The default:** each team has at most one, and the first storage added becomes it.
   - **Instances:** each one either follows the default or picks a storage.
   - **Changing the default** moves the instances that follow it.
   - **What exists today** becomes a storage named "Backups", the default, followed by every instance.
6. **Old backups stay where they are (owner):** when an instance changes storage, new backups go to the new one.
   - **Each backup records its storage.** It stays listed with its storage's name, and can still be restored, downloaded or deleted.
   - **Retention** applies within each storage, to the backups that storage holds.
7. **One storage per instance (owner).** A second, off-site copy of each backup can come later.
8. **Retention is set per storage, as today (owner).**
9. **Removing a storage:**
   - **While instances pick it,** removal is refused with a list of them. Instances that follow the default move to the new default.
   - **The default can't be removed** while other storages exist. Make another one the default first.
   - **When it still holds backups,** the dialog says how many and needs "Delete its N backups too". Without that box, removal is refused, so no backup is left without its storage.
10. **The control plane reaches SFTP with rclone,** the same pinned version the servers use, for pruning, deleting and downloading.
    - **SFTP downloads** stream through the API, as the log download does. S3 keeps its presigned URLs.
    - **The S3 code isn't rewritten.**

## Consequences

**Four tasks, one after another:**

| Task | Area | What it does |
|---|---|---|
| T-091 | platform | rclone in the API's image, the dev image and native mode, pinned to the servers' version |
| T-092 | ansible | SFTP for backups and restores, and the `backup_folder` playbook that sets up a folder on a managed server |
| T-093 | api, engine | several storages with a default, the instance's storage, SFTP keys, Test connection, retention and deletion per storage, and the migration |
| T-094 | web | the storages list in Settings, the add dialog for three kinds, the instance's storage, and backups showing their storage. M19's single full browser suite |
