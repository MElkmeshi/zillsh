import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { AddServer } from "@/components/add-server";
import { FormPage } from "@/components/kit/form-page";
import { PageSkeleton } from "@/components/kit/page-skeleton";
import { serverApi } from "@/lib/api/client";
import { getTeam } from "@/lib/current-user";
import { PROVIDERS } from "@/lib/providers";
import { canManageServers } from "@/lib/roles";

export const metadata: Metadata = { title: "Add server" };

export default function NewServerPage({ params }: PageProps<"/teams/[teamId]/servers/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewServer params={params} />
    </Suspense>
  );
}

async function NewServer({ params }: Pick<PageProps<"/teams/[teamId]/servers/new">, "params">) {
  const team = await getTeam((await params).teamId);
  const breadcrumb = [{ label: "Servers", href: `/teams/${team.id}/servers` }, { label: "Add server" }];
  if (!canManageServers(team.role)) {
    return <FormPage header={{ breadcrumb, description: "Only owners and admins can add servers." }} />;
  }
  const client = serverApi((await cookies()).toString());
  const path = { params: { path: { teamId: team.id } } };
  // Whether Zillsh's installer allowed adding the machine Zillsh runs on, or its chart the cluster; and the providers
  // the team connected, which the roles that add servers may list (T-110).
  const [{ data: thisServer }, { data: thisCluster }, { data: integrations }] = await Promise.all([
    client.GET("/teams/{teamId}/this-server", path),
    client.GET("/teams/{teamId}/this-cluster", path),
    client.GET("/teams/{teamId}/integrations", path),
  ]);
  const providers = PROVIDERS.filter((provider) => integrations?.some((integration) => integration.kind === provider));
  return (
    <AddServer
      teamId={team.id}
      breadcrumb={breadcrumb}
      thisServer={thisServer}
      thisCluster={thisCluster}
      providers={providers}
    />
  );
}
