import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { InstanceDatabase } from "@/components/instance-database";
import { SectionSkeleton } from "@/components/kit/page-skeleton";
import { serverApi } from "@/lib/api/client";
import { inCluster } from "@/lib/cluster";
import { getTeam } from "@/lib/current-user";
import { getInstance } from "@/lib/instance";
import { canOpenShell } from "@/lib/roles";

export const metadata: Metadata = { title: "Instance database" };

type Props = Pick<PageProps<"/teams/[teamId]/instances/[instanceId]/database">, "params">;

// The database's size over 30 days, from Zillsh's daily readings, and how to connect to it.
export default function DatabasePage({ params }: Props) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <Database params={params} />
    </Suspense>
  );
}

async function Database({ params }: Props) {
  const { teamId, instanceId } = await params;
  const [team, instance, database] = await Promise.all([
    getTeam(teamId),
    getInstance(teamId, instanceId),
    serverApi((await cookies()).toString()).GET("/teams/{teamId}/instances/{instanceId}/database", {
      params: { path: { teamId, instanceId } },
    }),
  ]);
  if (!database.data) throw new Error(`GET database answered ${database.response.status}`);
  return (
    <InstanceDatabase
      database={database.data}
      hasDatabase={instance.currentUpdate !== null}
      sizes={instance.supports.sizes}
      cluster={inCluster(instance)}
      shellHref={
        instance.supports.shell && canOpenShell(team.role, instance.production)
          ? `/teams/${teamId}/instances/${instanceId}/shell`
          : null
      }
    />
  );
}
