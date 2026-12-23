---
id: T-132
title: This cluster, added like a server
area: api
status: done
depends_on: [T-131]
---

# T-132: This cluster, added like a server

## Goal

The API and engine part of adding the cluster Zillsh runs on ([decision 0017](../decisions/0017-instances-in-a-cluster.md), points 6, 9, 15 and 25). One agent does both areas.

## Context

- `modules/servers/` (`this-server.service.ts` is the pattern: one team at a time), every reader of a server's SSH fields (`grep -rn 'sshUser\|hostKey\|\.host'`), `engine/processors/`, `config/config.ts`.

## Deliverables

1. The six `ZILL_CLUSTER_*` variables, read and validated at startup: all or none (class and annotations may be empty). A cluster that can't be reached, or a `KUBECONFIG` that doesn't exist yet, never stops the API. In development the client uses `KUBECONFIG`; in a pod, its own token.
2. A migration: `servers.kind`, `ssh` or `cluster`, `ssh` for every existing row. `host`, `ssh_user`, `private_key` and `public_key` become nullable, with a check that an `ssh` row has them. At most one `cluster` row.
3. `GET` and `POST /teams/{teamId}/this-cluster`, as `this-server` has them: available, taken by another team, or not set up. Adding queues a run.
4. The official client, `@kubernetes/client-node`, pinned, in one engine module that is the only code calling Kubernetes.
5. The run **checks the cluster**, each check a step in the log, going on after a failure so that one run names everything missing:
   - the rights, the namespace, and CloudNativePG's version against Kubernetes's
   - the Postgres cluster: ready, version 18, its keepalives, and CONNECT on `postgres` for an instance's role
   - the storage: a shared volume mounted by two pods, on two nodes if there are two, and the contended lock timed. A slow lock is a warning, recorded for login links in M33
   - the Ingress: a test one gets an address. None is a warning, since not every controller reports it and the Role can't read classes (T-131)
   - the runtime image, which must start as the `restricted` standard asks
   - T-131's Notes say how to check each without cluster-wide rights. Never ask for more rights
   - It deletes what it made, after a failure too. The server becomes `ready` or `failed`, and can be checked again
6. Everything that reaches a server over SSH leaves cluster rows out or refuses with a clear message: metrics, sizes, certificates, server edit, backup folders, the shell, logs, Ansible. Removing the cluster is refused while it has instances.
7. `openapi.json`, `schema.d.ts`, the API's README, `domain-model.md`, `server-layout.md` where it says a server is always SSH.

## Acceptance criteria

1. `tsc`, lint and unit tests pass, and the e2e files for servers.
2. On the `cluster` service: adding succeeds and leaves nothing behind. With the grant on `postgres` missing, and with a storage class that doesn't exist, it fails and names each.
3. One server spec that runs a playbook still passes, so SSH servers work as before.
4. No token or Secret's content in a log, an error or a job payload.

## Out of scope

- Instances (T-133) and the dashboard (T-134).

## Notes

### Results

1. `tsc` and lint: clean, api and web. The api's tests, all but the eight `instance-*` and `backup-jobs` specs that deploy Odoo: 616 of 617 passed in 8.4 minutes, `servers`, `this-server` and `this-cluster` among them. The one failure was a real one: on an instance without a database, login links gave another reason than the cluster. Fixed, and `this-cluster` and `login-links` passed again (15 of 15). Web's tests: 551 passed.
2. On the `cluster` service, through the API and its queue: `ready` after 12.6 seconds, with one warning (one node), and only what Postgres's own cluster has was left in the namespace. `cluster-check.spec.ts` does the same with objects left by an interrupted check, which are deleted too. With the grant revoked and the class `no-such-class`, one run failed and named both: "Zillsh: 2 things to put right, then check again". An image that can't be pulled is named once.
3. `server-bootstrap.spec.ts` passed (5 of 5) on the test server, as did `server-create.spec.ts`.
4. The job's payload is `{serverId, runId}`. The spec looks for the kubeconfig's token and the test role's password in the run and the server's row: neither is there. The API's output and the run's log of the real run had no password, token or key either.

### Choices

- **The check reuses a bootstrap's words** where the dashboard and the alerts know them: the status `bootstrapping`, the activity kinds `server.bootstrap_*` and the alert `bootstrap_failed`. Their messages say "Check of cluster K8s failed". Its run is `cluster_check`.
- **Warnings, not failures:** both storage pods on one node, a file lock that waits over 2 seconds or fails, an Ingress without an address after 60 seconds, a namespace without its `restricted` label.
- **For M33,** `servers.facts` has `lock` (`ok`, `slow` or `failed`) and `lock_wait_max_ms`. The API doesn't return them.
- **Keepalives** are read from the `Cluster`'s spec and must notice a dead node within 120 seconds.
- **Creating an instance in a cluster is a 409** until T-133, so nothing half works.
- **`apps/web`** got type-only changes, for a host, user and key that may be null: `command-menu`, `connect-server`, `edit-server-dialog`, `server-view`, and `kind` in two tests' data.

### For T-133

- `ClusterClient.connect()` once per run; it has create, get, list, delete, pods, logs, events and `may`. No patch, exec or log following yet: add them there.
- `pods.ts` has `restrictedPod` (a pod within the `restricted` standard), `runJob` and the label `MANAGED`. The checks' own objects also have the label `zillsh/check`, and a check deletes everything with it, so never put it on an instance's.
- Replace the 409 in `instances.service.ts`'s create.
- The engine runs one job at a time per server. In a cluster that should be per instance.
- An error of the client library holds the whole answer, headers included. `clusterError()` keeps only Kubernetes's message.
- `rights.ts` must equal the chart's Role: `rights.spec.ts` compares them.

### For T-134

- `GET`/`POST /this-cluster` answer as `this-server` does. `POST /servers/:id/bootstrap` is "Check again".
- A cluster has `kind: "cluster"`; `host`, `port`, `user`, `publicKey` and `hostKeyFingerprint` are null, so its page must not show `null@null:null`, as it does now, nor an edit of anything but the name.
- `facts` has `kubernetesVersion`, `cloudnativepgVersion` and `postgresVersion`. `bootstrapping` reads as "checking".
- `run-failure` reads its log as a playbook's. The last line names every failure.

### Not checked

- Storage pods on two nodes, NFS or another real shared class, a slow lock in earnest.
- The API in a pod with its own token: here it always had a kubeconfig.
- Kubernetes other than k3s 1.37.4, CloudNativePG other than 1.31.0, and an Ingress controller other than Traefik.
- The specs that deploy Odoo over SSH, and the browser tests: no playbook changed, and the dashboard only in its types.

### For the owner

- `docs/kubernetes.md` could say how to add the cluster once the dashboard can (T-134): Servers, then "This cluster", and that the run names what is missing.
