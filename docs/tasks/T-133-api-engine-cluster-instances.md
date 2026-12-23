---
id: T-133
title: An instance's life in the cluster
area: engine
status: todo
depends_on: [T-132]
---

# T-133: An instance's life in the cluster

## Goal

Create, update, change settings, restart, stop, start and remove an instance in the cluster, on its main domain ([decision 0017](../decisions/0017-instances-in-a-cluster.md), points 8 and 10 to 19). One agent does the API's and the engine's part.

## Context

- `engine/processors/instance-jobs.ts`, `instance-configure.ts`, `instance-stop-start.ts`, `playbook-runs.ts`, `engine.processor.ts`, `stale-runs.ts`; `modules/instances/`.
- `docs/architecture/runtime-image.md` (T-130), and for the site's rules `infra/ansible/roles/odoo_instance/templates/nginx.conf.j2`.

## Deliverables

1. **Where the split is:** what a run prepares and records (what it deploys, statuses, History, alerts) stays one piece of code. Only "carry it out" differs: a playbook on a server, Kubernetes calls in the cluster, both giving the same outcome and result. No second copy of the bookkeeping.
2. **A migration:** an instance's ports become nullable, and a cluster instance has a volume size in GB, asked for at creation, 1 to 1000, default 10.
3. **Its parts** as point 11 has them: volume, database, role and password, Odoo, two Nginx pods, Ingress, network policies. Named after its id, labelled with it and the run. All pods pass the `restricted` standard and get no token. Nginx addresses pods themselves, gives up after 2 seconds and tries another. One Odoo pod, with the 30-second toleration.
4. **Runs** as points 14, 16, 17 and 19 have them:
   - The build runs while Odoo runs; a failed build changes nothing. Then Odoo stops, modules are upgraded in a Job, and the new release starts. The last two releases are kept.
   - Odoo's own commit is recorded at the first build and kept by later ones (`odoo_commit` in `fetch.json`), as a server keeps its source: an update of the repositories never changes Odoo. So is `known_hosts`.
   - A change of the Python requirements is a new release with the same commits. A create that failed drops its database and starts with a new one. `addons_path` is not in `odoo.conf`: the release brings it.
   - Deploy keys are in a Secret that only the fetch step mounts, deleted when the run ends, however it ends.
   - Settings, restart, stop and start do what they do on a server. A settings change that Odoo doesn't start with is undone, as there.
   - Job output is streamed to the run's log, with step headers the dashboard already reads, and secrets hidden.
   - One run at a time per instance; the cluster's instances run side by side.
   - At startup, an interrupted run's Jobs and Secrets are deleted.
5. **Removal** deletes everything of the instance, and is safe to run again. Keeping the database or filestore, and a final backup, are refused until M32.
6. **Mail:** until M33 brings the mail catcher, an instance not marked Production can't send any. It must never send real mail.
7. **Refused with a clear message** for a cluster instance, and left out of every schedule: backups, restores, copies, from backup, further domains and their HTTPS, logs, shell, metrics, sizes, login links. The instance's API answer says which it supports, so the dashboard doesn't decide by itself.

## Acceptance criteria

1. `tsc`, lint and unit tests pass, and the e2e files for instances.
2. One spec on the `cluster` service, with 17.0: create with one repository and one extra package; the main domain answers through the Ingress; an update to a new commit with a module upgrade; a build that fails leaves Odoo running; settings, one good and one that is undone; restart; stop shows the stopped page; start; remove leaves nothing with its label, no database and no role.
3. Killing the API mid-build and starting it fails the run, deletes its Job, and the next update works.
4. Another instance's pod can't reach this one's Odoo or database.
5. The existing instance specs for servers pass unchanged.
6. No deploy key or password in a log, an error, a job payload or a pod's arguments.

## Out of scope

- Several Odoo pods and the memory setting (M34). The dashboard (T-134).

## Notes
