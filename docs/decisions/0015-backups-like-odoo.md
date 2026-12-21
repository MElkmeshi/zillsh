# 0015: Backups like Odoo's, and a new instance from a backup

Date: 2026-12-21

## Context

The owner, 2026-12-21, before M24, asked for two things:

1. "There should be an option when taking a backup: with filestore or without filestore, the same as Odoo's database manager backups." Today every backup holds both: `<key>/database.dump` (pg_dump's custom format) and `<key>/filestore.tar.gz`. Download gives the two files.
2. "We should be able to create a new instance from the backup of one instance. Take care of the versions, custom modules and Python packages too." Today a backup is restored only into an instance that exists and runs the same Odoo version (`instance_restore`). A backup holds no record of the code the instance ran: its repositories and their commits, its `requirements.txt` or its `odoo.conf` lines.

## Decision

The owner's answers are marked (owner). The rest are the coordinator's calls, open to the owner's change.

### With or without filestore

1. **Back up now asks: with filestore, or database only (owner).** With filestore is the default. **Scheduled backups always include the filestore (owner).**
2. **A database-only backup** holds `<key>/database.dump` alone. It is marked so wherever backups are listed (the Backups tab, History, the restore and new-instance pickers), and its filestore size is empty.
3. **Restoring a database-only backup into an instance keeps that instance's own filestore** (coordinator). The Restore dialog says so before it starts.

### Download in Odoo's format (owner)

4. **A full backup downloads as Odoo's own zip:** `dump.sql`, `filestore/` and `manifest.json`, as Odoo's database manager makes them, so Odoo's database manager or odoo.sh restores it. **A database-only backup downloads as its `.dump`**, which Odoo's database manager also restores.
5. **The zip is built on a server when first asked for** (coordinator): a run (playbook `backup_export`) reads the backup from its storage, writes `dump.sql` with `pg_restore -f`, adds the filestore and the manifest, and puts `<key>/odoo.zip` in the same storage. Download then links to it, as it links to the other files today. The run is on the backup's instance's server if it still exists, else the folder's own server for a server folder, else any ready server of the team.
6. **The zip is kept beside the backup and deleted with it** (coordinator). Once built, a backup takes about twice its space in the storage. If that matters, the daily cleanup can remove zips older than a day later; not now.
7. The dashboard's Download offers the zip and the `.dump`, not `filestore.tar.gz` alone. The API keeps all three.

### A new instance from a backup

8. **Any of the team's backups can start a new instance, on any ready server of the team (owner)**, including backups of removed instances, for recovery. A backup in a server folder works where that folder can be reached (see the roadmap's "A server folder used from another server").
9. **Each backup records what the instance ran** (coordinator), when it is queued: its Odoo version, its repositories in order (each with its branch and the commit last deployed), and its own `odoo.conf` lines (encrypted, as the instance's are) and `requirements.txt`.
10. **The new instance gets all of it** (coordinator):
    - The backup's Odoo version, which the form shows and cannot change.
    - The same repositories, in the same order, on the same branches, **at the backup's commits**, so the code matches the database. The next Update now brings them to their branch heads, as for any instance. A repository removed from the team since is listed in the form as missing and left out.
    - The backup's `odoo.conf` lines and `requirements.txt`. The repositories' own `requirements.txt` come with their commits, as on every deploy.
    - Its own name, server, domain and Production, chosen in the form as for any new instance.
11. **One run creates it** (coordinator): its create update (trigger `create`, database `restore`) deploys the code and puts the backup's database and filestore in place instead of creating a database. No module is upgraded. Its users and passwords are the backup's, so no admin password is made or shown.
12. **It is neutralized and its mail caught, as a copy is, unless the form marks it Production (owner).** Production keeps the database as backed up, for moving or recovering production.
13. **From a database-only backup,** the new instance starts with an empty filestore, and Odoo's asset bundles are cleared so Odoo builds them again (coordinator). The form says attachments will be missing.
14. **Backups from before this decision** recorded nothing of the code. The form fills what it can from the backup's instance if it still exists (its Odoo version, repositories at their deployed commits, settings); otherwise it asks for the Odoo version and starts with no repositories, which can be attached afterwards (coordinator).
15. **Where to start one** (coordinator): New instance gets "Start from: a new database / a backup", with a picker of the team's backups grouped by instance. A backup's "⋯" on the Backups tab gets "New instance from this backup…", which opens that form with the backup chosen. Who may: those who may create instances.

## Consequences

- Milestone **M29**, before M24 (the owner, 2026-12-21): T-123 (ansible: database-only backups and restores, `backup_export`, deploy from a backup), T-124 (api and engine: the backup's choice and record, the zip's run and download, a new instance from a backup), T-125 (web: the choice, Download, the new-instance form; M29's full browser suite).
- `docs/architecture/playbook-contract.md`: `instance_backup` without filestore, `instance_restore` of a database-only backup, `backup_export`, and `instance_deploy`'s database `restore`.
- The domain model: a backup's contents (full or database only), what it records of the instance, and a new instance's database `restore`.
