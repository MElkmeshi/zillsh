---
id: T-128
title: A throwaway test of Odoo in several pods on several nodes
area: platform
status: done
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

Run on 2026-12-22 and 23. The test is in `infra/docker/cluster-test/` on the branch `platform/T-128-cluster-instance-test` only, never merged.

**In short:** approach A holds up. A pod answers 4 to 12 seconds after it is asked for, and sessions, files, live messages, jobs and assets work on 3 pods. Four things need a change before building on it: Nginx must try another pod quickly, Postgres must notice dead connections, instance roles need the `postgres` database, and login links must not wait for a file lock. Failover with 1 pod takes about 86 seconds, not "30 seconds plus its start".

### Setup used

k3s v1.37.4 on three nodes, CloudNativePG 1.31.0 (supports Kubernetes 1.35 to 1.37; 1.30 stops at 1.36), Postgres 18, NFSv4.2 from the kernel's own server. Odoo 17.0 with `website`, `im_livechat`, `mail` and what they need (43 modules), `zillsh_login`, a small addon and `phonenumbers`. From the end of question 1 on, the NFS server's network was slowed to 1 Gbit/s with 0.5 ms delay, to be closer to a real one. Container memory limits added up to about 5.3 GB; samples between checks showed 2.0 to 2.4 GB in use.

### Results

| # | Question | Result | How |
|---|---|---|---|
| 1 | Release and start | See the next two tables. Best archive: 4.4, 5.1, 6.1, 6.2 and 10.6 s | Time from scaling 0 to 1 until `/web/login` answers inside the pod; the archive dropped from the NFS server's cache first |
| 2 | Sessions | 200 of 200 requests signed in. A session changed on one pod: 0 of 100 reads on the others stale. Signed out on one pod: 0 of 60 uses on the others accepted | One session over 3 pods; 50 changes; 30 sign-outs |
| 3 | Attachments | 0 of 100 reads wrong, median 23 ms | 50 files, 1 KB to 2 MB, read at once through the two other pods, SHA-256 compared |
| 4 | Live messages | 100 of 100 arrived, none twice. Median 63 ms from sending, 4 ms after the post's answer | 50 messages, websockets on the two other pods |
| 5 | Scheduled jobs | 7 runs for 7 scheduled times, on all 3 pods, no overlap | A job due each minute for 6 minutes, storing the time it was scheduled for |
| 6 | Assets | No error, no bundle that differed between pods. The pods made duplicates: 13 or 14 stored bundles for 5 addresses | 3 rounds: bundles deleted, 9 pages at once on 3 pods, then every bundle from every pod |
| 7 | Login links | Accepted exactly once, 30 of 30. **But as shipped, 22 of the 90 requests got no answer in 60 s.** With a retry every 50 ms instead of a waiting lock: 30 of 30, median 0.14 s for all three answers | 30 links, each to 3 pods at once |
| 8a | Node cut, 2 pods | Through the Service: 39 of 84 requests failed over 42 s; second run 46 over about 54 s. Through Nginx with a 2 s connect timeout and a second try: none failed; 5 and 6 requests took 2 s longer. The replacement pod was ready at +77 and +90 s | Two requests a second, on new connections; 10 s client timeout |
| 8b | Node cut, 1 pod | Out for 83 and 86 s: 48 to 51 s until Kubernetes marks the node, 30 s of toleration, 4 to 5 s to start | Same, two runs |
| 8c | Node comes back | No job overlapped. 76 of 76 stored files match their checksums, 512 database indexes pass `amcheck`, no empty session. One leftover temporary session file | Node back after 125 to 180 s |
| 8d | Job running on the cut node | **Postgres's defaults: blocked until the node came back (ran again 209 s after it first started).** With keepalives of 15 s, 5 s, 3 tries: connections gone after 33 s, job ran again 60 s after its first start | The job was mid-run when the node was cut |
| 9 | NFS lock of a dead node | Free for the others after 91 s: the NFS server's 90 s lease. Login links would wait or be refused meanwhile | agent2 held the login links' lock when cut |

**Archives** (32,600 files in the best one). The build took 5 minutes, 4 of them installing Python packages, part of that compiling. Packing takes 2 to 10 s.

| Archive | Unpacked | Packed | Unpack | Start |
|---|---|---|---|---|
| Everything, with `.git`, pigz | 1330 MB | 437 MB | 7.1 to 8.3 s | 11.0 to 12.0 s |
| Everything, zstd -3 | 1330 MB | 397 MB | 2.5 to 2.7 s | 6.4 to 7.0 s |
| No `.git`, zstd | 1147 MB | 209 MB | 3.7 to 4.2 s | 8.0 to 8.1 s |
| Also no translations or tests, zstd | 412 MB | 134 MB | 1.5 to 2.3 s | 5.6 to 6.3 s |
| The same with bytecode, zstd | 431 MB | 141 MB | 1.4 to 3.1 s | 4.4 to 10.6 s |
| The same with bytecode, pigz | 431 MB | 149 MB | 2.1 to 3.8 s | 5.4 to 7.2 s |

Three starts each, five for the zstd archive with bytecode. That one unpacking faster than the one with `.git` removed shows how much these numbers vary; only pigz on the big archive is clearly slower. Bytecode saves 0.5 s of Odoo's own start. Translations are 703 MB of the source, tests 33 MB.

**Other ways to start:**

| Way | Fast network | 1 Gbit/s, 0.5 ms |
|---|---|---|
| Best archive (A) | 4.4 to 10.6 s | 5.5 and 6.9 s |
| Everything, pigz (A) | 11.0 to 12.0 s | 13.1 and 13.6 s |
| Image not on the node, runtime layers there (B) | 7.7 to 8.2 s | 7.4 and 7.6 s |
| Image already on the node (B) | 2.1 s | not measured |
| Odoo run straight from NFS | 3.6 to 3.7 s | 17.6 and 18.2 s |

A node that has never run the runtime image (298 MB) needed 9 more seconds to pull it.

### What was wrong in decision 0017

- **Point 26, 1 pod:** "about 30 seconds plus its start" leaves out the 43 to 54 s Kubernetes takes to notice. Say about 90 s. A shorter toleration saves at most 30 s; the rest is the cluster operator's setting.
- **Point 26, 2 pods:** "the others keep serving" is only true with help. A plain Service keeps sending about half of new connections to the dead pod for 42 to 54 s.
- **Point 11, Nginx:** it must address the pods themselves (a headless Service), with a short connect timeout and a second try.
- **Points 2 and 11, database:** Odoo needs CONNECT on the database named `postgres`: it opens it at start and sends live messages through it. CloudNativePG 1.31 doesn't give that to instance roles, so Odoo's first start failed, and its `Database` resource refuses that name. It took SQL as superuser. The guide's Postgres manifest must grant it, and adding the cluster must check it. From the code: all instances then share one notification channel and could see each other's channel names.
- **Point 2, version:** Kubernetes 1.37 needs CloudNativePG 1.31.
- **Point 2, manifest:** it needs TCP keepalives. By default Postgres waits 2 hours before it checks a silent connection, so a job or record in use on a dead node would stay locked about that long (worked out from the setting; the test saw 180 s).
- **Point 12:** some of 17.0's Python packages are compiled, so the build needs a compiler the runtime list doesn't have.
- **Point 25:** locks are honored between nodes, but a waiting `flock` on NFS 4.1 and 4.2 took 30 s here even when the lock was free after 1 s (4.0: 1 s). The check should time a contended lock, and `zillsh_login` should retry without waiting.

### Also seen

- The unpack step was killed for memory at a 400 MiB limit with the 1147 MB archive: files not yet written to disk count against it. It passed at 700 MiB.
- NFS ignores a pod's `fsGroup`, so the instance's folder must belong to Odoo's user beforehand.
- A pod that comes back with its node is stopped within 2 to 17 s, but in one run it started the job once more first. The row lock kept that safe.
- With keepalives, Postgres frees a cut-off pod's locks while that pod may still be working. A long job that sends mail or calls other services could then do that part twice. Not tested.
- **Unexplained:** through the plain Service, 1 request failed 26 s after the node came back in one run, and 6 failed around its return in another. None did through Nginx.
- A node whose NFS server is gone could not be shut down until the server was back.

### What these numbers don't show

- Nodes, NFS and database share one Mac's fast disk, processor and memory, on arm64. Slower disks make unpacking slower; a busy network makes everything on NFS slower.
- Unpacked files were timed when written to memory, not when safe on disk.
- One small database, one user, `workers = 0`. No load, no big filestore, no many instances starting at once after a node dies.
- Nginx, the operator and Postgres were never on the cut node, and there was no Ingress controller. If the Ingress or an Nginx pod dies with the node, the same problem returns one step earlier.
- Only page requests were probed during the cut. Not measured: requests already running on the dead pod, uploads, open websockets, the NFS server or Postgres failing.
- The 30 s lock wait was seen on one kernel (6.12, server and clients the same). Other NFS servers may differ.

### Recommendation

**Go on with approach A, with these changes:**

1. zstd, without `.git` and tests, with bytecode. Keep the translations: leaving them out saves about 2 s, but then adding a language needs a new build.
2. Nginx as above, and the same thought given to the Ingress in front of it.
3. Keepalives and the grant on `postgres` in the guide's manifest, both checked by "This cluster".
4. `zillsh_login` retries its lock instead of waiting. A small change, but it touches servers too, so a task of its own.
5. Point 26 corrected to what was measured.

Approach B is not faster where it matters: 8 s on a node without the image, against 4 to 12 s. It wins only when the node already has the image. That doesn't pay for a registry.

Before M34, repeat question 8 on real machines, with an Ingress controller, and with Nginx on the node that is cut.
