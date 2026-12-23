# An instance in the cluster

What Zillsh makes in the instances' namespace for one Odoo instance, and what each run does there ([decision 0017](../decisions/0017-instances-in-a-cluster.md), T-133). The same for a server is in [server-layout.md](server-layout.md). Owned by the engine area; the code is `instance-objects.ts`, `instance-files.ts` and `cluster-instances.ts` in `apps/api/src/engine/cluster/`.

## What it is made of

Everything is named `zill-<id>…` and has the labels `zillsh/instance=<id>`, `zillsh/run=<the run that last wrote it>` and `app.kubernetes.io/managed-by=zillsh`:

```sh
kubectl -n zillsh-instances get all,ingress,pvc,secret,configmap,networkpolicy,database,databaserole -l zillsh/instance=k3x9m2pa
```

| Name | What |
|---|---|
| `zill-<id>` | **The volume** (`PersistentVolumeClaim`, on many nodes at once): `data`, Odoo's filestore and sessions, and `releases`, its last two [releases](runtime-image.md). Its size is asked for at creation |
| `zill-<id>` | **The database** `zill_<id>` and its role of the same name (`Database`, `DatabaseRole`). UTF-8, with Postgres's own `C.UTF-8` locale. Only its role may connect to it |
| `zill-<id>-password` | The role's password (`Secret`), made by CloudNativePG. Pods get it as `PGPASSWORD`, so it is in no file and no argument |
| `zill-<id>-odoo` | **Odoo**: a `Deployment` of one pod until M34, and a `Service` without an address of its own, which names the pods that are ready |
| `zill-<id>-odoo-<run>` | `odoo.conf` (`Secret`), one per run, so the previous one is there to go back to |
| `zill-<id>-nginx` | **Its site**: two Nginx pods and their `Service` |
| `zill-<id>-nginx-<hash>` | The site's file (`ConfigMap`), named after what it holds: only a new one starts new pods |
| `zill-<id>` | **The Ingress**, which sends the main domain to Nginx, with the chart's class and annotations |
| `zill-<id>`, `-odoo`, `-nginx` | **Network policies**: nothing reaches the instance's pods, but anybody Nginx, and Odoo only its own Nginx |
| `zill-<id>-mail`, `-mail-guard` | Off production only: what keeps mail in, below |
| `zill-<id>-build-<run>`, `-database-<run>` | A run's Jobs with the `ConfigMap` and `Secret` they read. Gone when the run ends |

- **Every pod** meets the `restricted` standard, runs as user 1000 with a read-only root, and has no Kubernetes token.
- **Odoo's pod** first unpacks the release to its own disk. It may use 2 GB of memory, as on a server, and runs only on nodes with the processor its release was built on. It leaves a node that stops answering after 30 seconds.
- **Nginx** serves what a server's site does, but not certificates. It asks the DNS for Odoo's pods, gives up on one after 2 seconds and tries another. What the Ingress says of the visitor's address and scheme counts.
- **`odoo.conf`** has Zillsh's lines, then the instance's own, as on a server. There are no login lines yet (M33).
- **In Zillsh's database,** `instances.cluster` holds the release that runs, the commits and requirements it was built from, Odoo's commit, and the git hosts' keys.

## What a run does

| Run | In the cluster |
|---|---|
| Create, update | Builds a release in a Job while Odoo runs. Then stops Odoo, fills the new database or upgrades the modules in a second Job, and starts the new release |
| Settings, restart | Starts a new Odoo pod with the new `odoo.conf`; the old pod stops once the new one has answered for 10 seconds. Other Python requirements first build a new release with the same commits |
| Stop | The site answers with Zillsh's page, then Odoo has no pod |
| Start | The site goes to Odoo again, and Odoo gets its pod |
| Remove | Deletes everything with the instance's label: pods first, then the database, its role, then the rest. Run again, it goes on |

- **A restart loses no request:** a new pod is known before the old one stops, and a stopping pod goes on answering for 8 seconds, until Nginx has forgotten it. A pod that dies can cost each Nginx a request.
- **A build that fails** changes nothing: Odoo keeps running.
- **After Odoo stopped, nothing is undone,** as on a server. If an upgrade fails, Odoo stays stopped; if Odoo doesn't start, its pod keeps trying. Either way the new release is the instance's from then on, and the next update or restart uses it.
- **Settings that Odoo doesn't start with** are undone. The pod with the previous ones never stopped.
- **A creation that failed** starts again with a new database.
- **Odoo's own commit** is the first build's. Updates change the repositories, never Odoo, as on a server.
- **Deploy keys** are in a Secret that only the build's `fetch` step mounts. That step runs none of the instance's code.
- **What a Job prints** is data from the instance: commits and modules are read from `fetch` alone. Known secrets are hidden in the run's log, and past 5 MB a step's output is left out.
- **When Zillsh restarts during a run,** the run fails. Zillsh deletes its Jobs and what they read, and brings Odoo back as it is recorded: its release, its applied settings, running or stopped. If Zillsh doesn't come back, a Job ends after `ZILL_PLAYBOOK_TIMEOUT` and Kubernetes deletes it, and its Secret, 10 minutes later.

## No mail off production

A server hands such an instance's mail to its mail catcher. The cluster gets one with M33; until then **an instance that isn't Production can't send mail at all**:

1. **In Python:** its pods run a `sitecustomize.py` that makes every `smtplib` connection fail, on any port. Odoo sends all its mail through `smtplib`, so this covers `odoo.conf` and the mail servers recorded in the database. Odoo shows the reason: "Zillsh sends no mail from this instance, because it is not marked Production".
2. **On the network:** its pods reach no port 25, 465, 587 or 2525, for code that goes around the first.

Neither stops a module that sends mail through a provider's web API. Nor does a server.
