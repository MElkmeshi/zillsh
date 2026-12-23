---
id: T-131
title: The chart's rights for instances, the guide, and a cluster for development
area: platform
status: done
depends_on: [T-130]
---

# T-131: The chart's rights for instances, the guide, and a cluster for development

## Goal

What the operator turns on, and a cluster in the development stack on which the engine's part is built ([decision 0017](../decisions/0017-instances-in-a-cluster.md), points 1 to 8).

## Deliverables

1. **The chart's values** under `instances`: `enabled` (false), `namespace`, `postgresCluster`, `storageClass`, `ingress.className` and `ingress.annotations`. When enabled: a ServiceAccount for the API, a Role and a RoleBinding in the instances' namespace, and the API's token. Every other pod stays without one. Off, the chart renders exactly what it does today.
2. **The Role** lists the least that points 6 and 11 need: no wildcard, nothing cluster-wide, nothing in Zillsh's own namespace.
3. **The API's variables**, set only when enabled, and each documented in the values:
   - `ZILL_CLUSTER_NAMESPACE`, `ZILL_CLUSTER_POSTGRES`, `ZILL_CLUSTER_STORAGE_CLASS`, `ZILL_CLUSTER_INGRESS_CLASS`, `ZILL_CLUSTER_INGRESS_ANNOTATIONS` (JSON), `ZILL_CLUSTER_RUNTIME_IMAGE`.
   - The API validates them in T-132.
4. **The guide**, a section of `docs/kubernetes.md`: what to install first, the namespace with the `restricted` label, the Postgres `Cluster` manifest with its keepalives and the grant on the database `postgres`, the storage and what depends on it, that Zillsh can read every Secret in that namespace, and that network policies need a network that enforces them. It says "preview".
5. **A `cluster` service** in `compose.dev.yml`, never started by a plain `up`: `dc up -d --wait cluster` gives one k3s node with CloudNativePG, the guide's Postgres manifest with one pod, a class for shared volumes (one node, so a folder is enough), an Ingress controller, the runtime image built from the checkout, and the chart's own Role with a kubeconfig for that ServiceAccount, mounted in `dev` and `api`. So the engine is always tested with the rights the chart gives. The six variables are set in `dev`, `api` and `e2e` when it runs, or harmless when it doesn't. AGENTS.md's tables describe it.

   - User 1000 must be able to write to a volume's top folder (`docs/architecture/runtime-image.md`), so the guide says how for NFS, where `fsGroup` does nothing.

## Rules

- Never the host's kubeconfig, never a real cluster. `chart-test.sh` keeps working beside it.
- Reuse the pinned k3s, Helm and registry of `chart-test`, and T-128's Postgres manifest.

## Acceptance criteria

1. `chart-test.sh render` passes, with new checks: off renders no token, Role or ServiceAccount; on renders them in the right namespace.
2. `dc up -d --wait cluster` becomes ready from nothing. With the API's kubeconfig, `kubectl auth can-i` allows what the engine needs and refuses Secrets in another namespace, nodes, and cluster roles.
3. The guide's Postgres manifest is the file the `cluster` service applies, not a copy.
4. Notes give its memory use and start time.

## Out of scope

- The full k3s chart test: it runs once, at the end of T-134.

## Notes

Done on 2026-12-23, on an arm64 Mac.

### Results

1. **Passed.** `chart-test.sh render`, all checks. Off, the chart renders byte for byte what it did before. On, the ServiceAccount is in Zillsh's namespace, the Role and RoleBinding in the instances', and only the API's pod has a token.
2. **Passed.** `dc up -d --wait cluster` from no volumes. With the API's kubeconfig, 77 questions of `can-i` that must be allowed are, and 196 that must be refused are, among them Secrets elsewhere, nodes, cluster roles, and changing the Postgres `Cluster`. Beyond `can-i`, real calls with those rights: volumes, Deployments, Jobs, Services, Ingresses, network policies, disruption budgets, databases and roles, created and deleted, Job logs, and a shell over a WebSocket. Secrets and ConfigMaps by `can-i` alone.
3. **Passed.** The guide's manifest is `infra/helm/instances-postgres.yaml`. The service mounts that file and changes only `instances: 3` to `1`.
4. **Memory:** 0.9 to 1.5 GB idle, with Postgres, the operator and Traefik. The limit is 4 GB. **Start:**

| Start | Time |
|---|---|
| First ever, its images downloaded, the runtime image's layers already built | 2 min 28 s |
| From no volumes, images already in the host's Docker | 78 and 98 s |
| After `stop` or `down` | 19 to 23 s |
| Already running | 2 s |

A runtime image never built on the machine adds about 2 minutes (T-130). Disk: about 6 GB per checkout.

### Choices

- **The names have defaults:** namespace `zillsh-instances`, Postgres cluster `postgres`, as in the guide. Only `storageClass` must be given. The chart refuses Zillsh's own namespace.
- **`cluster` is in a compose profile,** so that no plain `up` starts it. The cost: a plain `down` leaves it running. `dc --profile cluster down` takes everything down.
- **Its state is in volumes,** like the development database that will name its instances. Every start applies the chart's Role and the Postgres manifest again, and writes a new token.
- **`cluster-images` uses the host Docker's socket,** to hand k3s the runtime image compose built and the others, which that Docker downloads once for all checkouts. Development only.
- **The node has a fixed address,** 10.99.0.1: k3s stops when its node's address changes, and Docker gives a new container another one.
- **k3s's list of images** moved to `infra/docker/k3s-images.txt`, which `chart-test.sh` reads too. The same seven images as before.

### For T-132: what a check can see

Four things are cluster-scoped, so the Role can't read them. Each has another way, tried here:

| Check | Not possible | Instead |
|---|---|---|
| CloudNativePG's version | Its Deployment, in its own namespace | The annotation `cnpg.io/operatorVersion` on a pod of the Postgres cluster (label `cnpg.io/cluster`) |
| Kubernetes's version | | `GET /version` is open to every account |
| How many nodes | `nodes` | Give the two storage pods a preferred anti-affinity and compare their `spec.nodeName`. The same node means one node or no room on another: say it as that, a warning |
| The storage class exists | `storageclasses` | Make the volume and read its events: `ProvisioningFailed`, `storageclass.storage.k8s.io "x" not found`, within seconds |
| The Ingress class exists | `ingressclasses` | Nothing reports a wrong one: no event, no error. Make an Ingress and wait for an address in `status.loadBalancer`; Traefik gave one, and none for a wrong class. Not every controller sets it, so none is a warning, not a failure. With no class set, a dry-run create returns the default class, or nothing if there is none |

- **Rights:** a `SelfSubjectAccessReview` for each works. `metrics.k8s.io` answers "allowed" without a metrics-server.
- **The namespace** can be read by name, for its `restricted` label. No other can.
- **Keepalives** are in the `Cluster`'s `spec.postgresql.parameters`, and `SHOW` gives them to an instance's role. Readiness and the major version are in its `status` (`conditions`, `pgDataImageInfo.majorVersion`).
- **CONNECT on `postgres`** needs a role: make a `DatabaseRole`, and a Job with `psql`. Without the grant it says `permission denied for database "postgres"`. For that test: `dc exec cluster kubectl -n zillsh-instances exec service/postgres-rw -- psql -c 'REVOKE CONNECT ON DATABASE postgres FROM PUBLIC'`.
- **The six variables are always set in development,** with the cluster running or not. `KUBECONFIG` then names a file that doesn't exist, which must read as "can't be reached", not stop the API.

### For T-133

- **Jobs are made with a plain create.** The Role has no `patch` on them, so server-side apply is refused for Jobs. It works for the rest, where there is no `update`: use `patch`.
- **Pods can't be made directly,** only by Jobs and Deployments.
- **A shell needs both `get` and `create` on `pods/exec`.** With `create` alone, a WebSocket gets 403.
- **Delete the `Database`, wait until it is gone, then the `DatabaseRole`.** Deleted together, the role failed with "objects depend on it" and stayed for minutes until the operator tried again. In order: 1 second.
- **Make them in order too:** role, wait for `status.applied`, database. `applied: false` with a message is often not final: the operator tries again after about 30 seconds. After a restart of the cluster, a role with a generated password always took that long, and a database made beside it up to 60 seconds.
- **`password: { mode: generate }`** puts the password in the Secret `<name>-password`, deleted with the role. CloudNativePG itself keeps other roles out of a new database.
- **Network policies are enforced** in the `cluster` service. The Ingress controller is in a namespace Zillsh doesn't know, so the policy of an instance's Nginx has to allow its port from anywhere.
- **From `dev`, `api` and `e2e`,** the Ingress is `http://cluster/` with the domain as `Host`. Pods reach `mirror` and `testserver` by name.

### Not checked

- The whole `chart-test.sh`: it runs at the end of T-134. Of my change to it, the list of images, only the linting ran.
- The chart with instances installed by Helm in a real cluster, so the API's pod reading its token. Here the same Role was used through a kubeconfig.
- The Postgres manifest with three pods, an NFS class, cert-manager, a pull secret, metrics-server, an amd64 machine, and Docker on Linux.
- A build in the cluster, which may use 2 GiB of the 4.
