import type { ReactNode } from "react";
import { PageMessage } from "@/components/kit/empty-state";
import type { components } from "@/lib/api/schema";
import { getInstance } from "@/lib/instance";

/**
 * A tab's page, for an instance that supports it where it runs. Another has no
 * such tab (instanceTabs), so its address says why it is empty and asks the API
 * nothing.
 */
export async function Supported({
  params,
  feature,
  children,
}: {
  params: Promise<{ teamId: string; instanceId: string }>;
  feature: keyof components["schemas"]["InstanceSupportsDto"];
  children: ReactNode;
}) {
  const { teamId, instanceId } = await params;
  const { supports, serverName } = await getInstance(teamId, instanceId);
  if (!supports[feature]) return <PageMessage>Instances in {serverName} don&apos;t have this yet.</PageMessage>;
  return children;
}
