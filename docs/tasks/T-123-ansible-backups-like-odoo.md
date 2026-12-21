---
id: T-123
title: Database-only backups and restores, Odoo's zip, and an instance deployed from a backup
area: ansible
status: todo
depends_on: []
---

# T-123: Database-only backups and restores, Odoo's zip, and an instance deployed from a backup

## Goal

[Decision 0015](../decisions/0015-backups-like-odoo.md), the playbooks' part. The owner, 2026-12-21: a backup with or without the filestore, as Odoo's database manager does, downloadable in Odoo's own format, and a new instance made from any backup, with its version, custom modules and Python packages taken care of.

## Context

- Decision 0015, all of it.
- `docs/architecture/playbook-contract.md`: `instance_backup`, `instance_restore`, `instance_deploy` (its `zill_database` modes, `copy`'s neutralizing), and the rules for every playbook.
- `infra/ansible/roles/backup/` (backup, restore, credentials, check_storage), `roles/odoo_instance/` (`copy.yml` neutralizes), `playbooks/`.
- `apps/api/src/engine/` reads the contract; T-124 changes it after you. Don't edit it.

## Deliverables

1. **`instance_backup` without the filestore:** a new variable (`zill_backup_filestore`, default `true`). `false` writes `<key>/database.dump` alone; the result's filestore size is `null`.
2. **`instance_restore` of a database-only backup:** it finds no `filestore.tar.gz` and keeps the instance's own filestore; everything else as today. A full backup missing its filestore still fails as incomplete: the playbook is told which kind it restores (a variable), rather than guessing from what it finds.
3. **`backup_export`, a new playbook:** builds `<key>/odoo.zip` from a full backup, in the same storage: `dump.sql` (`pg_restore -f` from `database.dump`), `filestore/` (the tar's contents) and `manifest.json` with the keys Odoo's database manager writes (`odoo_dump`, `db_name`, `version`, `version_info`, `major_version`, `pg_version`, `modules`). Odoo's database manager of that version must restore it: check by restoring it through Odoo's `/web/database/restore` on the test server, or Odoo's own restore code, and say how in Notes. It runs on any server that can reach the storage; its working files go in a temporary folder removed at the end, success or failure. Result: the zip's size.
4. **`instance_deploy` with `zill_database: restore`:** creates the instance as for `create`, but puts a backup's database and filestore in place instead of creating a database (the storage's variables as for `instance_restore`, plus the backup's kind). No module is upgraded. Then:
   - **Neutralized as a copy is** when `zill_mail_catcher` is `true` (not production); left as backed up otherwise.
   - **From a database-only backup:** an empty filestore, and Odoo's asset bundles cleared (their `ir_attachment` rows) so Odoo builds them again.
   - The backup must be of the deploy's Odoo version, and the server's Postgres new enough, with `instance_restore`'s checks and messages.
   - A failure leaves no half-made instance database behind, as a failed `create` does.
5. **The contract** in `docs/architecture/playbook-contract.md`: the new variables, `backup_export`, `restore` among `zill_database`'s modes, each result.

## Acceptance criteria

1. **ansible-lint** reports 0 failures.
2. **By hand, on the test server,** with the dev S3 and a server folder, each recorded in Notes with its run's last lines:
   - A database-only backup, and its restore into an instance whose filestore stays.
   - A zip from a full backup, restored by Odoo's own restore of that version.
   - An instance deployed from a full backup, not production: it answers `/web/login`, its mail is caught and it is neutralized. One from a database-only backup: it answers, and its pages load their assets.
3. **The engine's deploy specs** `instance-jobs.spec.ts` and `backup-jobs.spec.ts` pass once, unchanged: today's backups, restores and deploys still work.

## Out of scope

- The engine, the API and the dashboard (T-124, T-125).
- A zip of a database-only backup: it downloads as its `.dump`.

## Notes
