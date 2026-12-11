import { Suspense } from "react";
import { InstanceRecord } from "@/components/instance-record";
import { PageSkeleton } from "@/components/kit/page-skeleton";
import { getTeam } from "@/lib/current-user";
import { getInstance, getUpdateFailure } from "@/lib/instance";

type Props = LayoutProps<"/teams/[teamId]/instances/[instanceId]">;

// An instance as a record: its page bar, record header and tabs stay while its
// tabs, each a page of its own below, change.
export default function InstanceLayout({ children, params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Instance params={params}>{children}</Instance>
    </Suspense>
  );
}

async function Instance({ params, children }: Pick<Props, "params" | "children">) {
  const { teamId, instanceId } = await params;
  const [team, instance] = await Promise.all([getTeam(teamId), getInstance(teamId, instanceId)]);
  // When its last update failed, the record's banner says where and why, and offers Retry.
  const latest = instance.latestUpdate;
  const failure = latest?.status === "failed" ? await getUpdateFailure(teamId, instanceId, latest.id) : null;
  return (
    <InstanceRecord teamId={teamId} role={team.role} instance={instance} failure={failure}>
      {children}
    </InstanceRecord>
  );
}
