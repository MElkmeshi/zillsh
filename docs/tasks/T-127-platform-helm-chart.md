---
id: T-127
title: Zillsh's Helm chart
area: platform
status: done
depends_on: [T-126]
---

# T-127: Zillsh's Helm chart

## Goal

[Decision 0016](../decisions/0016-kubernetes.md), stage 1: install Zillsh on a Kubernetes cluster with Helm.

## Context

- Decision 0016, all of it.
- `compose.prod.yml`, `infra/docker/api.Dockerfile` and `web.Dockerfile`: the images, settings and health checks the chart mirrors.
- `install.sh`: how the setup token for the first account is made and shown.
- `.github/workflows/release-images.yml`, `scripts/release.sh`, and [decision 0014](../decisions/0014-prebuilt-images.md).

## Deliverables

1. **The chart,** `infra/helm/zillsh/`, per points 5 to 12 of the decision:
   - The images default to the chart's app version. Postgres and Redis are pinned to `compose.prod.yml`'s versions and settings.
   - A `values.schema.json` that refuses wrong values, with clear messages for a missing Secret or public URL.
   - Probes, resource requests an operator can change, and the pods' security settings. The API can write only where it must (`/tmp`, in memory, since keys pass through it).
   - The Ingress lets live logs and the web shell work: long-lived responses and WebSockets if used.
   - Volumes survive `helm uninstall`.
   - `NOTES.txt` says how to reach the dashboard and create the first account.
2. **The test:** a script beside the installer's, on a pinned k3s in Docker, with images from a registry of its own, never Docker Hub. It checks:
   - installing without the Secret is refused with a clear message;
   - install, the first account through the Ingress, sign in;
   - the test server added and its connection checked from the API's pod;
   - `helm upgrade`, and the API's and Postgres's pods deleted: the data is kept;
   - an external Postgres and Redis by URL;
   - no container runs as root and none has a service account token.
3. **The guide:** `docs/kubernetes.md`, and a line in the README's Install section: requirements, creating the Secret (and backing the key up), install, HTTPS with cert-manager, upgrading, backing up, uninstalling, and what differs (one API pod, no "This server").
4. **Publishing:** `release-images.yml` packages the chart with the release's version and pushes it after the images. `helm lint` runs before the push.
5. `AGENTS.md`'s Platform section: the chart, its test, and that nothing of it runs on the host.

## Acceptance criteria

1. `helm lint --strict` and rendering with default, external-database and Ingress values pass.
2. The k3s test passes once, from nothing. Record its time.
3. The workflow file is valid; pushing itself is seen only at the next release: say so.
4. **M30's full browser suite** passes once on the usual development stack.

## Out of scope

- Odoo instances in the cluster (stage 2). More than one API pod.

## Notes

**From T-126 and its review (the coordinator, 2026-12-22):**

- T-126's Notes list the variables the chart sets and leaves out. `ZILL_REPO_URL` is needed for the release check.
- **The update command becomes `--reset-then-reuse-values`** (Helm 3.14 or later, the chart's minimum) in place of `--reuse-values`, which ignores the defaults a newer chart adds. Change it in `apps/web/src/lib/about.ts` and its test, and use it in the guide.
- **`/setup` without a valid link** explains only Docker and native. Add Kubernetes: `kubectl exec` into the API's pod, `node dist/cli.js setup-token`. `NOTES.txt` and the guide say the same.
- **The guide says** that a database moved from a Docker or native install keeps its "This server" row, which a pod can't reach.
- These two dashboard edits are part of this task; nothing else in `apps/` is.

**Hand-off (2026-12-22):**

*Choices*

- **One Secret, five possible keys,** named as the variables are: `ZILL_SECRET_KEY`, and `POSTGRES_PASSWORD` and `REDIS_PASSWORD`, or `DATABASE_URL` and `REDIS_URL` for the operator's own. The guide makes it from an env file, so no key is a command-line argument, and that file is the backup.
- **Redis has a password,** unlike `compose.prod.yml`'s: every pod in the cluster can reach its Service, as every user can on a native install. It goes in on stdin, not as an argument.
- **The API has two folders in memory,** `/tmp` and `/home/node`, not `/tmp` alone. Ansible's local tasks write under the home that `/etc/passwd` names, whatever `HOME` says: with `HOME=/tmp`, the test's first run failed at the bootstrap's last step.
- **Probes.** The API's startup probe allows an hour for migrations. Its liveness only checks the port: `/health` asks the database, and a database away for a moment would restart the API and fail its runs. Postgres and Redis have no liveness probe, which would kill a long recovery.
- **`shareProcessNamespace`** on the API's pod does what `init: true` does in Compose: it reaps Ansible's SSH processes.
- **The Ingress takes its host from `publicUrl`,** so the two can't differ. It needs no setting for live logs and the shell: they are server-sent events with a ping every 15 s and `X-Accel-Buffering: no`, and Zillsh uses no WebSockets.
- **`Chart.yaml` says 0.0.0.** The workflow sets both versions from the tag, so `scripts/release.sh` is unchanged. From a checkout, set `image.tag`.
- **Clear refusals are the templates',** for a missing `secretName` or `publicUrl`; the schema refuses unknown names and wrong types. A Secret that is named but missing can't be refused at render time: the pods wait and say `secret "…" not found`.
- **Resources are named after the release** (`<release>-api`), so `/setup` can show one command.

*The test,* `infra/docker/chart-test.sh`: 15 rendering cases, then k3s v1.37.4+k3s1 with Helm 4.3.3 and both images built from the tree. k3s can't fall back to Docker Hub. Its namespaces enforce the `restricted` Pod Security Standard.

- From nothing, it passed once in full: 617 s, all checks.
- Before that, while building: one run stopped at its first push, as the host's Docker can't reach a port on 127.0.0.1 here (now skopeo copies the images); one ended early on a quoting bug of the script's; one found the `/home/node` failure above.
- By hand on the same cluster: the guide's backup and restore, a changed `postgres.storage` being refused, and a changed Postgres password locking the API out.
- Helm 3.14.0, the minimum: lint and rendering only, not an install.

*Checks:* actionlint 1.7.12 and ShellCheck clean; web ESLint and `tsc` clean, Vitest 551 passed in 88 files.

*M30's full browser suite:* 88 passed, 13 skipped (all screenshot tests, which run only when `ZILL_E2E_SCREENSHOTS` is set), 0 failed, in 41.0 min, from a fresh stack.

*Unproven until a real release or cluster:* the workflow's chart steps (the push, and Docker Hub's login from Helm); cert-manager and TLS; Ingress controllers other than k3s's Traefik; amd64; several nodes and a node's death; the web shell through an Ingress (live events were tested for 70 s, the shell itself was not).

*For the owner:* before the next release, create the public repository `zillsh` in the Docker Hub account `herawais`, or check that the token may create it. The README's Releases section says so.
