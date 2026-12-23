---
id: T-131
title: The chart's rights for instances, the guide, and a cluster for development
area: platform
status: todo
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
