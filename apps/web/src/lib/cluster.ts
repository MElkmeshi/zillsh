import type { components } from "@/lib/api/schema";

// Odoo in the cluster Zillsh runs in (decision 0017), a preview: how the dashboard words it.

/** Where a cluster is, in place of an address: it has none. */
export const CLUSTER_PLACE = "The cluster Zillsh runs in";

/**
 * Whether an instance runs in the cluster: only there it has a volume. For its
 * words alone; what it can do is the API's to say, in `supports`.
 */
export function inCluster(instance: Pick<components["schemas"]["InstanceDetailDto"], "volumeGb">): boolean {
  return instance.volumeGb !== null;
}
