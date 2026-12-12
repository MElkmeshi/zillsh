---
id: T-088
title: Stop and Start an instance, and removal that keeps what's asked
area: ansible
status: in_progress
depends_on: [T-087]
---

# T-088: Stop and Start an instance, and removal that keeps what's asked

## Goal

An instance's Odoo can be stopped and started without changing anything else. A removal can keep the database and the filestore, out of any new instance's way.

## Context

- [Decision 0010](../decisions/0010-instance-tools.md), points 2 to 4.
- `infra/ansible/roles/odoo_instance/`:
  - `tasks/remove.yml`, which deletes everything at once
  - `templates/nginx.conf.j2`, T-083's per-domain blocks
  - `tasks/domains.yml`
- `docs/architecture/playbook-contract.md` and `docs/architecture/server-layout.md`.
- **The contract rule:** never change a variable or result field the engine already uses. Add new ones.

## Deliverables

1. **New playbooks `instance_stop` and `instance_start`:**
   - **Stop:** stops and disables `zill-odoo@<id>`. Then it rewrites the instance's site so every domain answers a plain 503 page, "This instance is stopped." The page is Zillsh's own static file. `/.well-known/zillsh-check` and certbot's challenge keep working, and existing certificates are still served.
   - **Start:** writes the normal site, then enables and starts the unit, and waits for Odoo to answer, as a deploy does.
   - **Both** take what the site needs: `zill_domains` and the rest, as `instance_domains` does. Their result is `{status: stopped|running}`.
   - **A second run** of either reports `changed=0`.
2. **A stopped instance stays stopped** through `instance_domains`: its site keeps the 503 page.
   - Pass `zill_stopped: true`, or read the unit's state, whichever keeps the contract simplest.
   - Deploys and configures aren't run on a stopped instance: the engine refuses them.
3. **Removal options,** new variables for `instance_remove`, both off by default, so today's behaviour holds:
   - **`zill_keep_database`:**
     - Rename the database to `zill_<id>_removed_<yyyymmdd>`, with `-2`, `-3` if that name is taken.
     - Make `postgres` its owner, then drop the role as today.
     - Return the new name in the result.
   - **`zill_keep_filestore`:**
     - Before the home is deleted, move `<home>/data/filestore` to `/opt/zill/removed/<id>-<yyyymmdd>/filestore` (`root:root`, 0700, with the same suffix rule).
     - Return the path in the result.
   - The result's new fields are `kept_database` and `kept_filestore`, each null when nothing was kept.
4. **T-087's two follow-ups:**
   - **A domain of up to 253 characters passes `nginx -t`.** Today 111 characters fail with bucket 128. Raise `server_names_hash_bucket_size` in the nginx role's defaults; T-087 found 320 fits 253.
   - **One sentence in `playbook-contract.md`'s `server_bootstrap` section** naming the two files T-087 adds: the default HTTPS site and the server-name hash file.
5. **`server-layout.md`:**
   - `/opt/zill/removed/`
   - the renamed databases
   - the stopped site
   - the 503 page's path

## Acceptance criteria

1. **`ansible-lint` passes.**
2. **By hand on a fresh 24.04 test server,** with an instance deployed:
   - **Stop:** Odoo is down, and every domain answers 503 with the page. The check path still answers the id.
   - **Stop again:** `changed=0`.
   - **A domains run while stopped** keeps the 503.
   - **Start:** `/web/login` answers again.
   - **Removal** with both options: the renamed database exists, owned by `postgres`, and the filestore is under `/opt/zill/removed/`. The user, home, unit, site and role are gone.
   - **A second instance removed with no options** deletes everything, as today.

   Paste the trimmed outputs into the Notes.
3. **By hand:** a domain of 253 characters passes `nginx -t` after a bootstrap, and a second bootstrap gives `changed=0`.
4. **`instance-jobs.spec.ts` passes once,** unchanged, on 24.04.

## Out of scope

- The API, the engine and the dashboard (T-089, T-090).
- Restoring a kept database into a new instance.

## Notes
