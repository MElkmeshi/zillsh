---
id: T-123
title: Database-only backups and restores, Odoo's zip, and an instance deployed from a backup
area: ansible
status: done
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

Done by the ansible agent, 2026-12-21, on branch `ansible/T-123-backups-like-odoo`. The contract (`docs/architecture/playbook-contract.md`) and `server-layout.md` (Backups) say all of this in full.

**What the engine calls (T-124)**

- **`instance_backup`:** new optional `zill_backup_filestore` (default `true`). `false` writes `<key>/database.dump` alone; the result's `filestore_bytes` is `null` (the engine's `bytes()` already maps it to `null`). Anything but a boolean fails the variables check.
- **`instance_restore`:** the same `zill_backup_filestore`, the backup's recorded kind: pass `false` for a database-only backup. The run never guesses: a full backup missing `filestore.tar.gz` still fails "Check the backup is complete". Database only: the database is swapped in, the instance keeps its own filestore (log: "Keep the instance's own filestore"). Result `{}` as before.
- **`backup_export`** (new): variables `zill_backup_key` plus the storage's, exactly what `stores.playbookVars(storage, server)` gives a backup. Runs on any bootstrapped server (rclone, `pg_restore`, Python; no instance). Result `{"zip_bytes": <size of <key>/odoo.zip>}`. A database-only backup fails at "Check the backup is complete" (`… has no filestore.tar.gz under …`): the API's 409 comes first. A failed build ends at "Report a zip that could not be built" with `msg` as a list of lines (the tool's lines, then `Could not build odoo.zip: <why>`), which `runError` joins.
- **`instance_deploy` with `zill_database: restore`:** pass `zill_backup_key`, the storage's variables (`playbookVars(backup.storage, server)`), `zill_backup_filestore` (the backup's kind), `zill_upgrade: none`, the repositories at the backup's commits, and as for any deploy `zill_mail_catcher: !production`, which decides the neutralizing. `zill_language`, `zill_country`, `zill_demo` and `zill_admin_password` aren't needed (not checked, unused). Result `database: "restored"`; the rest as for `create`.
- **What T-124 must also change:** S3's `deleteBackups` (`modules/backups/storage.ts`) deletes only `BACKUP_FILES`, so `odoo.zip` stays in the bucket unless it is added there (SFTP's `purge` removes the whole key folder already). The API's `GET …/files/:file` (SFTP download) takes only `BACKUP_FILES` too. The Odoo version check needs the unpacked database, so a backup of another version fails late (after code and venv): the API should refuse it from the backup's recorded version. A deploy from a backup that fails leaves the new instance without a database (stopped, as any deploy failing at its database step), so its retry must be `restore` again, not `keep`. Export time grows with the backup (it reads both files and deflates them once): the 60-minute playbook timeout may be short for very large backups.

**Design**

- The restore's steps are split for reuse: `roles/backup/tasks/find.yml` (list, complete, Postgres version: before anything changes), `unpack.yml` (beside the instance as `zill_<id>_restore`, Odoo version check, asset bundles cleared for a database-only backup), `unpacked_absent.yml` (drops the side database and folders, always), `secrets_folder.yml` (the private `/run/zill-rclone.*` folder). `instance_restore`, the deploy's `restore` and `backup_export` all use them, with `instance_restore`'s messages.
- **Deploy from a backup** (`roles/odoo_instance/tasks/from_backup.yml`): the backup is checked early in `main.yml` (credentials written, checked, removed), then at the database step unpacked beside the instance, neutralized there by `neutralize.yml` (copy's three tasks moved out of `copy.yml`, on `odoo_instance_neutralized_database`) when `zill_mail_catcher`, and only then put in place (`DROP` of the instance's database, `RENAME` of the side one). So a failure never leaves a half-made instance database; the side database, folder and credentials go in `always`.
- **Asset bundles** are cleared with `DELETE FROM ir_attachment WHERE res_model = 'ir.ui.view' AND url LIKE '/web/assets/%'` (the rows Odoo's own `regenerate_assets_bundles` targets), in the database-only case of both the deploy and `instance_restore`: in the latter the instance's filestore may not hold the files those rows name. One step beyond the task's "everything else as today", noted in the contract.
- **The zip** (`roles/backup/files/odoo_zip.py`, run by `ansible.builtin.script` as `dump_versions.py` is) streams: `rclone cat database.dump | pg_restore --no-owner --file=-` (as `nobody`) into the zip's `dump.sql`, scanning `ir_module_module`'s COPY rows as they pass; `manifest.json`; then `filestore.tar.gz` read as a stream into `filestore/…`; the zip goes out through `rclone rcat <key>/odoo.zip`. Members in Odoo's order (dump.sql, manifest.json, filestore/), deflated, ZIP64. On failure it stops rclone before its input ends and deletes `odoo.zip`. `dump_versions.py` now also prints the dumped database's name, for the manifest's `db_name`.
- **Manifest:** read from Odoo's own code: `dump_db_manifest`, `dump_db` and `release.py` in the test server's 17.0 source, and 16.0, 18.0 and 19.0 on GitHub (the mirror holds only 17.0): the same keys, order and formulas in all four. `version_info` is `[<major>, 0, 0, "final", 0, ""]` (stable releases), `pg_version` `"<major>.0"` (Odoo's `"%d.%d" % divmod(server_version / 100, 100)` from Postgres 10 on).

**Free space**

- Export: none on disk; in memory rclone's upload buffers (4 × 32 MiB for S3), the `ir_module_module` rows and Python's.
- Deploy from a backup: room for one restored database and the unpacked filestore (two copies only when it replaces an existing instance's data). `instance_restore` unchanged: a second copy of both.

**By hand on the test server** (24.04, Postgres 16.16; dev S3 and a server folder `/srv/zillsh-backups` from `backup_folder`, reached over SFTP at 127.0.0.1 as the engine does for its own server). Source `srcaaaa1`: Odoo 17.0, production, the sample addons with `zill_sample` installed, an attachment `t123.txt`, a mail server `prod smtp`, a parameter `zill.t123 = source`, 3 built asset bundles.

1. Database-only backup to S3 (`zill_backup_filestore: false`): "Back up the filestore …" skipped; `ok=15 changed=4 failed=0 skipped=7`; `"database_bytes": 1125817, "filestore_bytes": null`.
2. Full backups: server folder `ok=19 changed=7 failed=0` (`1125778` / `522880` / `"17.0"`), S3 `ok=17 changed=5 failed=0` (`1125817` / `522935` / `"17.0"`).
3. Database-only restore into `srcaaaa1` after setting `zill.t123 = after` and adding a marker file to its filestore: `ok=33 changed=10 failed=0 skipped=10`, "Keep the instance's own filestore" logged, "Check Odoo's login page answers" ok. After: `zill.t123 = source`, the marker and `t123.txt` still in the filestore, 0 asset rows, then the login page's three bundles 200 at their full sizes (496797, 11809, 1557706 bytes); no side database, folder or credentials left.
4. `backup_export` from S3 (`ok=17 changed=4 failed=0`, `"zip_bytes": 1002754`) and from the server folder (`ok=19 changed=6 failed=0`, `"zip_bytes": 1001847`). The folder's zip: Python's `testzip()` clean; members `dump.sql`, `manifest.json`, then 14 `filestore/…` files. **Its `manifest.json` equals Odoo's own `dump_db_manifest(cr)`** run in an Odoo shell on the source database: no key differs, same key order, same modules in the same order. **Odoo's own restore:** in an Odoo 17.0 shell as the instance's user (its role given `CREATEDB` for the check, then taken back: `rolcreatedb` `f`), `odoo.service.db.restore_db('zill_t123zip', zip)` logged `RESTORING DB` / `RESTORE DB`, and the restored database had `zill.t123 = source`, `t123.txt` read back as `b'T-123 attachment'` from its filestore, `zill_sample` installed, 14 files; then dropped. (`/web/database/restore` needs `list_db`, which Zillsh turns off; `restore_db` is the code behind it.)
5. Export failures: a database-only backup, `Bucket zill-backups has no filestore.tar.gz under t123/srcaaaa1/dbonly.`; a backup whose `database.dump` isn't a dump, `["pg_restore: error: input file does not appear to be a valid archive (too short?)", "Could not build odoo.zip: pg_restore could not read database.dump"]`, no `odoo.zip` left, credentials removed.
6. **Deploy from the full backup** (server folder), new non-production instance `rstfull1` at the backup's commit, 4 min 11 s: `ok=91 changed=37 failed=0 skipped=45`, `"database": "restored"`. `/web/login` through Nginx 200; `database.is_neutralized` true; `prod smtp` inactive, 1 active cron; its own `database.secret`; `zill_sample` installed; `t123.txt` from the backup's filestore; 3 smtp lines in `odoo.conf`; a mail sent from its Odoo caught by Mailpit under tag `zill_rstfull1`.
7. **Deploy from the database-only backup** (S3), `rstdbon1`, 4 min 10 s: `ok=86 changed=31 failed=0 skipped=50`, `"database": "restored"`, "Start with an empty filestore" logged. 200 through Nginx; 0 files and 0 asset rows; the login page's three bundles 200 at full size, rebuilt (3 rows after); neutralized; mail caught; `t123.txt`'s file missing, as expected.
8. Failures: a deploy of a new instance from the database-only backup told it is full fails at "Check the backup is complete" (`ok=12 changed=3 failed=1`) with no user, home or credentials left; `instance_restore` the same (`ok=14 changed=3 failed=1`). A redeploy of `rstfull1` from the broken dump fails at "Restore the backup's database" (`ok=60 changed=16 failed=1`); its side database is dropped and `rstfull1` keeps its previous, complete database (`zill.t123 = source`, 14 files).
9. The same deploy run again with the good backup: `ok=88 changed=24 failed=0`, 29 s, same checks as in 6. Production: `rstdbon1` redeployed from the full backup with `zill_mail_catcher: false`: "Keep the production database as backed up", not neutralized, `prod smtp` active, the source's secret, no smtp lines.

Then the three instances were removed (`instance_remove`) and the folder taken down, so the specs started on a clean server.

**ansible-lint:** `Passed: 0 failure(s), 0 warning(s) in 100 files processed of 110 encountered. Profile 'production' was required, and it passed.`

**Engine deploy specs, once, unchanged** (`dc run --rm dev pnpm --filter @zill/api exec vitest run src/engine/processors/instance-jobs.spec.ts src/engine/processors/backup-jobs.spec.ts`, 20:52 to 21:09): `instance-jobs.spec.ts (1 test) 639023ms` ✓, `backup-jobs.spec.ts (4 tests) 361364ms` ✓; `Test Files 2 passed (2)`, `Tests 5 passed (5)`, `Duration 1005.03s`.
