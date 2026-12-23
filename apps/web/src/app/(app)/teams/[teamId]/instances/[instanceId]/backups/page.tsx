import type { Metadata } from "next";
import { Suspense } from "react";
import { InstanceBackups } from "@/components/instance-backups";
import { SectionSkeleton } from "@/components/kit/page-skeleton";
import { Supported } from "@/components/supported";
import { getTeam } from "@/lib/current-user";

export const metadata: Metadata = { title: "Instance backups" };

type Props = Pick<PageProps<"/teams/[teamId]/instances/[instanceId]/backups">, "params" | "searchParams">;

export default function BackupsPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <Supported params={params} feature="backups">
        <Backups params={params} searchParams={searchParams} />
      </Supported>
    </Suspense>
  );
}

async function Backups({ params, searchParams }: Props) {
  const [{ teamId, instanceId }, query] = await Promise.all([params, searchParams]);
  const team = await getTeam(teamId);
  return <InstanceBackups teamId={teamId} instanceId={instanceId} role={team.role} query={query} />;
}
