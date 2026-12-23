import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { BackupStorages } from "@/components/backup-storages";
import { SectionSkeleton } from "@/components/kit/page-skeleton";
import { serverApi } from "@/lib/api/client";
import { getTeam } from "@/lib/current-user";
import { canManageStorages } from "@/lib/roles";

export const metadata: Metadata = { title: "Backup storages" };

type Props = Pick<PageProps<"/teams/[teamId]/settings/backup-storage">, "params">;

export default function BackupStoragesPage({ params }: Props) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <Storages params={params} />
    </Suspense>
  );
}

async function Storages({ params }: Props) {
  const team = await getTeam((await params).teamId);
  const manage = canManageStorages(team.role);
  const client = serverApi((await cookies()).toString());
  const [storages, servers] = await Promise.all([
    client.GET("/teams/{teamId}/backup-storages", { params: { path: { teamId: team.id } } }),
    // A new server folder goes on one of the team's ready servers, never on a cluster.
    manage
      ? client.GET("/teams/{teamId}/servers", {
          params: { path: { teamId: team.id }, query: { status: "ready", limit: 100 } },
        })
      : undefined,
  ]);
  if (!storages.data) throw new Error(`GET backup-storages answered ${storages.response.status}`);
  return (
    <BackupStorages
      teamId={team.id}
      manage={manage}
      storages={storages.data}
      servers={servers?.data?.filter(({ kind }) => kind === "ssh").map(({ id, name }) => ({ id, name })) ?? []}
    />
  );
}
