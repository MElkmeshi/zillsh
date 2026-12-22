---
id: T-128
title: A throwaway test of Odoo in several pods on several nodes
area: platform
status: ready
depends_on: [T-127]
---

# T-128: A throwaway test of Odoo in several pods on several nodes

## Goal

Answer, with measurements, whether [decision 0017](../decisions/0017-instances-in-a-cluster.md) holds up before anything is built on it: a release archive on a shared volume, unpacked by each pod. The owner sees the results before M31 goes on.

The answers are the product. The code is thrown away: only this file's Notes reach `main`.

## Context

- Decision 0017: Approaches, points 11 to 17, 25, 26, and Risks.
- `compose.dev.yml`'s `chart-test` profile and `infra/docker/chart-test.sh`: the pinned k3s, Helm, registry and skopeo, and how they run with nothing on the host.
- `infra/ansible/roles/odoo_deps`, `odoo_source`, `odoo_instance` and `docs/architecture/server-layout.md`: what Odoo 17.0 needs, its configuration, how a database is created, and `zillsh_login`.
- The `mirror` service: Odoo's code and Python's packages, so downloads are cached.

## The setup

- k3s in Docker, one server and two agents, in a compose project of its own, publishing no host ports. An NFS server container (Docker Desktop's kernel has `nfsd` and `nfs4`), NFSv4, mounted by every node as an RWX volume.
- CloudNativePG with one Postgres 18 pod, on a node that is never cut off. A version that supports the k3s version used.
- One runtime image as small as the test allows, Odoo 17.0 with `base`, `web`, `mail`, `bus`, `im_livechat` or `website` as the checks need, `zillsh_login`, one small addons repository and one extra Python package.
- Odoo threaded (`workers = 0`), 3 pods on 3 nodes, sessions and filestore on NFS, the release unpacked to each pod's own disk.

## Questions to answer

1. **The release and a pod's start.** The archive's size packed and unpacked, the time to build it, to unpack it, and from a pod's creation to its first good answer. Measure 5 starts, from NFS, with nothing of it cached on the node where possible. Try what is cheap to try: zstd against gzip, leaving out what Odoo doesn't need at run time (`.git`, tests, translations not used), Python's bytecode compiled in the build. Compare with one start that runs Odoo straight from NFS, and one from an image that holds the release (approach B), if each takes little to set up.
2. **Sessions.** Sign in once, then send 200 requests spread over the 3 pods: none signed out.
3. **Attachments.** Upload through one pod, read at once through the other two, 50 times, comparing content.
4. **Live messages.** A websocket on pod A gets a message posted through pod B, 50 times, with the delay.
5. **Scheduled jobs.** A job due every minute over at least 5 minutes on 3 pods: it runs once each time, never twice at once.
6. **Assets.** Clear Odoo's asset bundles, then load a page from all 3 pods at once: no error, no broken page.
7. **Login links.** The same link sent to the 3 pods at the same moment, 30 different links: exactly one accepted each time, by `flock` over NFSv4.
8. **A node cut off** (its container disconnected or paused, not a pod deleted), with requests twice a second through a Service or the Ingress:
   - with 2 pods: how many requests fail and for how long, the outage as a user would see it;
   - with 1 pod and a 30-second toleration: the time until Odoo answers again from another node, split into detecting, scheduling and starting;
   - when the node comes back: nothing runs twice and nothing is damaged.
9. **A sudden end of an NFS client** leaves no lock that blocks the others (part of 8).

## Rules

- **Nothing runs on the host but `docker`, `git` and shell scripts.** No python, node, helm or kubectl on the host, and never the host's kubeconfig.
- **Memory:** the whole test stays under 6 GB. Other projects' containers are running; never touch them. Free your own at the end.
- **Time:** run independent checks at the same time; keep a check to about a minute unless its answer needs longer (5 and 8 do). Look at the first failure instead of rerunning everything.
- No product code: nothing in `apps/`, `infra/ansible/` or `infra/helm/` changes.

## Acceptance criteria

1. Every question has an answer with its numbers in Notes, or says plainly what could not be measured and why.
2. Notes say what these numbers do not show: every node, the storage and the database share one Mac's disk and memory, on arm64, with NFS on the same machine.
3. A recommendation: go on with approach A, go on with changes, or look again at approach B. Anything in decision 0017 that proved wrong is named by its point.

## Out of scope

- The runtime image, the chart, Zillsh's code, HTTPS, backups, 16.0, 18.0 and 19.0.

## Notes
