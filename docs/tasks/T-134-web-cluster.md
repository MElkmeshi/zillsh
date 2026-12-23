---
id: T-134
title: The cluster and its instances in the dashboard, and M31's full test
area: web
status: todo
depends_on: [T-133]
---

# T-134: The cluster and its instances in the dashboard, and M31's full test

## Goal

The dashboard's part of M31 ([decision 0017](../decisions/0017-instances-in-a-cluster.md), points 9 and 10), then the milestone's one full run.

## Deliverables

1. **Add server** offers "This cluster" when the API says it is there, as it offers "This server", marked Preview. Its page shows the check's run, what failed, and "Check again". Nothing of SSH, ports, provider, metrics or backup folders shows for it.
2. **New instance** lists the cluster among the servers and, when picked, asks for the volume's size.
3. **An instance's page** shows only what the API says the instance supports. Tabs that come later (backups, logs, shell) are absent, not broken.
4. `chart-test.sh` gains one check: installed with `instances.enabled`, Zillsh adds the cluster. The guide's preview section matches what is there.
5. The guide says how to add the cluster: Add server, then "This cluster", and that its check names what is missing.
6. A cluster's row says "checking" where a server's says bootstrapping, and never shows its missing address, user or key.

## Acceptance criteria

1. `tsc`, lint and Vitest pass.
2. A browser spec on the `cluster` service: add the cluster, create an instance, open it, stop, start, remove.
3. Screenshots at desktop and phone width: Add server, the cluster's page, New instance, the instance's page.
4. Once, at the very end: the full browser suite and `chart-test.sh`. Rerun only what failed.

## Out of scope

- M32 to M34.

## Notes
