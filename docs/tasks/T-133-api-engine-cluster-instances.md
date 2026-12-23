---
id: T-133
title: An instance's life in the cluster
area: engine
status: done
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

Done on 2026-12-23. What an instance looks like in the cluster is in [cluster-layout.md](../architecture/cluster-layout.md).

### Results

1. `tsc`, lint and formatting: clean, the dashboard's types and lint too. The API's whole suite but `cluster-instance.spec.ts`: 646 of 657 passed in 44 minutes, `cluster-check.spec.ts` among them. The 11 failures were in `domains`, `destinations` and `backup-storages`, whose migration tests count the migrations after theirs. With the new one counted, all 34 of those three passed.
2. `cluster-instance.spec.ts` passed on the `cluster` service (16.7 minutes, 17.0, arm64) at its fifth run; the first four found the problems below, and that a new domain answers a few seconds after its run ends, once the Ingress controller has noticed it. Two instances side by side, from the API to their pods:

   | Run | Time |
   |---|---|
   | Create, two at once | 287 s and 286 s |
   | Update with a module upgrade | 284 s |
   | An update whose build fails | 4 s |
   | `odoo.conf` | 19 s |
   | `odoo.conf` that is undone | 24 s |
   | Python requirements | 253 s |
   | Restart | 16 s, and all of 77 requests during it were answered |
   | Stop, start | 12 s, 6 s |
   | Remove | 60 s, and 12 s for the other one |

   Nearly all of a build is compiling `gevent` and `libsass`, for which PyPI has no arm64 package with Python 3.10.
3. The `api` container killed (SIGKILL) during a build, twice, and started again. In a creation, and in an update while Odoo ran: the run failed with "Interrupted: Zillsh restarted during this run", its Job, Secret and ConfigMap were gone, Odoo's pod was the same one, and the next update worked (225 s and 210 s).
4. From another instance's Odoo pod: no connection to this one's Odoo, and "permission denied for database" for its database. From this one's own Nginx, Odoo answers.
5. `backup-jobs`, `instance-jobs`, `instance-configure`, `instance-tools`, `instance-domains`, `instance-restart`, `instance-stop-start` and `instance-remove` passed unchanged at their first run.
6. The spec looks for the deploy keys, admin passwords, database passwords and a value of `odoo.conf`, plain and in base64, in every object of the cluster but its Secrets, in the runs, their logs and results, the job payloads, activity, notifications and settings versions: none is there. The API's own output in point 3 had none either.

### Mail

- **On a server** `odoo.conf` sends mail to the mail catcher, but a mail server recorded in the database goes first, so a copied database could still send. Not changed here.
- **In the cluster, off production,** two things keep it in, both described in cluster-layout.md: every `smtplib` connection fails, and the pods reach no port 25, 465, 587 or 2525.
- **Tested** with a mail server recorded in the database, sending through Odoo's own `ir.mail_server`: refused with Zillsh's message, and the listening server saw no connection, on a port the network leaves open. Without the first guard, those four ports can't be reached and another port of the same host can. The same mail from a Production instance arrives.
- **Not covered:** a module that sends through a provider's web API, or one that opens its own connection to an unusual port. M33 keeps the network rule and replaces the first guard with the catcher.

### Problems the spec found

- **Any pod could reach any instance's Odoo.** The Kubernetes client drops fields it doesn't know, and calls a network policy's `from` `_from`. Fixed, and a unit test now compares every object with what is sent.
- **A restart cost requests,** a 504 for one that was with the old pod. A stopping Odoo pod now answers for 8 seconds more. That makes a stop and an update's stop 8 seconds longer, with Odoo still answering.

### Choices

- **The seam** is `PlaybookRuns.execute`: a processor prepares a playbook's variables and records its result as before. For a server of kind `cluster`, `ClusterInstances.run` carries them out instead of Ansible.
- **When something fails after Odoo stopped,** nothing is undone, as on a server: the new release is the instance's, a failed upgrade leaves Odoo stopped with the database as the upgrade left it, and the next update or restart uses the new code.
- **A failed create** keeps its volume and role, and the next one starts with a new database.
- **Interrupted runs** are put right in the background at startup, for up to 10 minutes while Kubernetes doesn't answer. The instance's next run waits for it.
- **The database** has the locale `C.UTF-8` of Postgres itself, not the image's: the same on every system.
- **`volumeGb`** is refused with a server. It has no change yet.

### Outside `apps/api`

- `compose.dev.yml` and `.env.example`: `ZILL_PACKAGE_INDEX_URL`, so builds in development use the mirror. Unset in production.
- `apps/web`: `schema.d.ts`, and two fields in the data of `instance-record.test.tsx`.
- The chart, its Role, the runtime image and the cluster service are unchanged.

### For T-134

- `POST /instances` takes `volumeGb`. `supports` on one instance says which tabs and actions work; `volumeGb` is null on a server.
- `loginLinks.reason` says why there are none. The other refusals are 409 without a `code`.
- Runs keep their playbooks' names and `TASK [...] ***` headers, with steps of their own. A failure is a `fatal: [cluster]: FAILED! => {"msg": ...}` line; `msg` may be a list of lines, as Ansible's.

### For M32 to M34

- **M32:** `zill_database` other than `create` and `keep`, and the `zill_keep_*` variables, are refused in `cluster-instances.ts`; `refuseClusterInstance` in the API. `supportsOf` turns each on.
- **M33:** the mail guard is `MAIL_GUARD` and `noMail()`. Other pods can reach an instance's Nginx, so they could send it a false `X-Forwarded-For`: count on it for nothing that matters, or let only the Ingress controller in.
- **M34:** replicas, a `PodDisruptionBudget` and the memory limit are in `instance-objects.ts`. Odoo's pod has 2 GB, as a server's unit.

### For the owner

- **Every update builds everything again,** 3 to 5 minutes here. A pip cache on the instance's own volume would leave seconds of it, for some hundred MB. It needs a decision, since the volume's size never changes.
- The engine still runs four jobs at a time in all, servers and cluster together.

### Not checked

- More than one node: the volume on two nodes, a node that dies, the 30 seconds. Storage and an Ingress controller other than the cluster service's.
- amd64, Odoo versions other than 17.0, and a real instance's upgrade that fails halfway.
- The API in a pod with its own token, and builds from the real PyPI and GitHub.
- The browser tests: the dashboard changed only in its types.
- A commit that a force push removed: an update to it, or new requirements for it, should fail in its build.
