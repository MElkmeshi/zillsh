---
id: T-132
title: This cluster, added like a server
area: api
status: todo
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
