---
id: T-134
title: The cluster and its instances in the dashboard, and M31's full test
area: web
status: done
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

Done on 2026-12-23.

### Results

1. `tsc`, lint: clean. The dashboard's Vitest: 561 passed. Of the API's tests, only what the change to `supports` touches: `instances`, `overview` and `this-cluster`, 52 passed.
2. `e2e/cluster.spec.ts` adds the cluster, creates an instance there, opens it through the Ingress, stops, starts and removes it, then removes the cluster: 4.7 minutes. Without the service it is skipped.
3. Screenshots, at 1440 and 390, light and dark: Add server, the cluster's page (ready, checking, failed), the servers list, New instance, the instance's Overview, Database and Settings, and its removal. In the worktree's `test-results/T-134/`, not committed.
4. Once, at the end:
   - **The browser suite,** without the project `screenshots`: 81 passed, and the new spec failed, so the 8 tests after it didn't run. `createInstance` had clicked the empty Overview's "New instance" link instead of the list's; it now waits for the list, as `addServer` does. Run again: the new spec passed, then 7 of those 8, and the 8th, About's screenshots, is skipped unless asked for. The 81 were not run again after that change to the helper.
   - **`chart-test.sh`** never had all of its 64 checks pass in one run. First run: only the new check failed, as it looked for the word CloudNativePG, and Zillsh says "This cluster has no Cluster (postgresql.cnpg.io/v1)". Second run: the new check passed, and "the account signs in", right after `helm upgrade`, got a 502. It had passed in the first run. By hand, three more upgrades: the first request got a 504 after one of them, and every later one a 200. For a moment after an upgrade, traffic still goes to the dashboard's old pod. That is older than this task, and not changed here.
   - **`cluster-instance.spec.ts`,** as `safe()` had changed since its last run: passed, 14.3 minutes.

### Choices

- **`supports` decides, not the server's kind.** What it says no to is absent: tabs, menu items, header buttons, the Overview's parts, a card's readings, the Settings section Backups, and the removal's boxes. The address of an absent tab says "Instances in <cluster> don't have this yet." (`components/supported.tsx`). Only wording looks at the kind (`lib/cluster.ts`).
- **The API changed a little:** `supports` moved from the instance's page to its card too, since lists and cards show backups, readings and a Mail link, and it gained `mail`. Off production, `mail: false` means that the instance can't send any, not that a catcher has it.
- **Add server** never picks the cluster by itself, as it does "This server": it is a preview.
- **One red word** changed for servers as well: a failed server on the Overview reads "Server failed", not "Bootstrap failed", as the API's attention item doesn't say which kind it is. The filter on the servers list still says Bootstrapping, which finds a cluster being checked.
- **The removal** of an instance in the cluster says that it can't be undone, as there is no backup to come back from.
- **`chart-test.sh`** adds the cluster with no CloudNativePG and a storage class that can't share, so its check ends failed, on purpose: that it names what is missing shows that the API's pod reached Kubernetes with its account. The `cluster` service covers a check that passes.

### What M32 to M34 need

- Turn the feature's word on in `supportsOf` (`not-a-cluster.ts`): its tab, actions and texts appear.
- **M32, backups:** New instance leaves the cluster out when it starts from a backup (`withoutClusters` in `new-instance.tsx`), by the server's kind, as there is no instance yet to ask.
- **The preview's texts** are in Add server, New instance's server hint and [the guide](../kubernetes.md).
- `e2e/cluster.spec.ts` lists the tabs, so it fails when one is added.

### Not checked

- Production in the cluster in a browser: its switch and restart texts have unit tests only.
- A failed check in a browser spec: photographed once, by taking the right to connect to the database `postgres` away.
- An amd64 cluster, and one with several nodes.

### Left for others

- **engine:** without CloudNativePG, the check says "This cluster has no Cluster (postgresql.cnpg.io/v1)", twice. It should say once that CloudNativePG isn't installed: it is the first thing an operator can miss.
- **platform:** a request in the moment after `helm upgrade` can get a 502 or 504, as above. The dashboard's pod could answer a few seconds longer while it stops, as Odoo's does.
- **the owner:** README says of instances in a cluster "not built yet: today … Odoo runs on servers", which is no longer true.
