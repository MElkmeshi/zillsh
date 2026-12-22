# 0016: Zillsh on Kubernetes

Date: 2026-12-22

## Context

The owner raised Kubernetes on 2026-12-18 and took it up on 2026-12-22: a Helm chart that installs Zillsh on a cluster, and Odoo instances created and managed inside the cluster. [Decision 0001](0001-foundations.md) chose native instances with no Docker for Odoo, and rejected Kubernetes as too heavy for self-hosters.

## Decision

The owner's answers are marked (owner). The rest are the coordinator's calls; the owner approved stage 1's design as a whole on 2026-12-22.

**Clusters come beside servers.** Decision 0001 stands for servers: instances there stay native, with no Docker. This decision adds a second place to run.

### Direction

1. **Two stages, the chart first (owner).** The chart is released as its own milestone, M30: Zillsh runs on a cluster and manages servers over SSH, as today. Odoo instances in the cluster follow in later milestones.
2. **What instances in a cluster are for: scaling and failover (owner).** Several pods per instance, and moving to another node when one dies.
3. **Only Zillsh's own cluster at first (owner),** through a service account with limited rights. Other clusters may come later.
4. **The instances' databases are on CloudNativePG (owner),** installed in the cluster beforehand.

### Stage 1: the chart (M30)

5. **A small chart of our own,** `infra/helm/zillsh/`. Not third-party charts for Postgres and Redis (we would depend on their images and changes), nor an operator (too much for two images).
6. **What it installs:** the API (one pod), the dashboard (a Deployment, one or more pods), Postgres and Redis (a StatefulSet and a volume each, or the operator's own by URL, from a Secret), and an optional Ingress with its class, host, TLS and annotations (cert-manager works through them).
7. **The API is one pod, replaced and never doubled** (`Recreate`). On startup it fails every run left unfinished, so a second pod would fail the first one's runs. If its node dies, it starts on another; runs in progress fail, as on any restart.
8. **The operator makes the secret key.** The chart never generates `ZILL_SECRET_KEY`: a tool that renders charts without the cluster, such as Argo CD, would replace it, and everything encrypted with it would be lost. The chart refuses to install without the name of a Secret holding it.
9. **No secret in the values.** Keys, passwords and URLs that hold passwords are read from Secrets.
10. **Pods run as non-root** with no added capabilities, and get no service account token: Zillsh has no rights on the cluster in stage 1.
11. **Updates are `helm upgrade`.** A `kubernetes` install mode (`ZILL_MODE`) makes the About page say so in place of the Update button. Updating from the dashboard is refused.
12. **"This server" is not offered:** a pod has no host to manage.
13. **Published with each release** to Docker Hub as an OCI chart, `oci://registry-1.docker.io/herawais/zillsh`, by the workflow that pushes the images, with the same credentials. The chart's version is Zillsh's.

### Stage 2: instances in the cluster (M31 onwards)

Designed in [decision 0017](0017-instances-in-a-cluster.md), which settles the open point below. Known when this was written:

- Several pods of an instance share one filestore volume, which holds Odoo's sessions too, so the cluster needs storage many pods can mount (RWX).
- Upgrading modules stops the instance for a short time: old and new code can't safely share a database while it changes.
- **Open:** how custom modules and Python packages reach the pods: an image built per deploy, which needs a registry, or a shared volume.
- The likely order: create and update; domains and backups; shell, logs and metrics; scaling.

## Consequences

- M30: T-126 (api and web: the `kubernetes` mode), T-127 (platform: the chart, its guide, its test on k3s and its publishing).
- 0001's "rejected: Kubernetes" now holds for servers only.
