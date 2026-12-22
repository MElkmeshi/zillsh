---
id: T-127
title: Zillsh's Helm chart
area: platform
status: todo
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
