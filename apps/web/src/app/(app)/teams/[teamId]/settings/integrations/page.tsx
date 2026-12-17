import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { Integrations } from "@/components/integrations";
import { SectionSkeleton } from "@/components/kit/page-skeleton";
import { serverApi } from "@/lib/api/client";
import { getTeam } from "@/lib/current-user";
import { requestTime } from "@/lib/request-time";
import { canManageIntegrations } from "@/lib/roles";

export const metadata: Metadata = { title: "Integrations" };

type Props = Pick<PageProps<"/teams/[teamId]/settings/integrations">, "params">;

export default function IntegrationsPage({ params }: Props) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <TeamIntegrations params={params} />
    </Suspense>
  );
}

async function TeamIntegrations({ params }: Props) {
  const team = await getTeam((await params).teamId);
  // The API refuses developers even the list (T-104): they are told the tab isn't theirs.
  if (!canManageIntegrations(team.role)) {
    return <Integrations teamId={team.id} role={team.role} integrations={null} now={0} />;
  }
  const [integrations, now] = await Promise.all([
    serverApi((await cookies()).toString()).GET("/teams/{teamId}/integrations", {
      params: { path: { teamId: team.id } },
    }),
    requestTime(),
  ]);
  if (!integrations.data) throw new Error(`GET integrations answered ${integrations.response.status}`);
  return <Integrations teamId={team.id} role={team.role} integrations={integrations.data} now={now} />;
}
