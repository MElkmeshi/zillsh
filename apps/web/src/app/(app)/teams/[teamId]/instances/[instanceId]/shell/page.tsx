import type { Metadata } from "next";
import { Suspense } from "react";
import { InstanceShell } from "@/components/instance-shell";
import { PageMessage } from "@/components/kit/empty-state";
import { SectionSkeleton } from "@/components/kit/page-skeleton";
import { getTeam } from "@/lib/current-user";
import { getInstance } from "@/lib/instance";
import { canOpenShell } from "@/lib/roles";
import { Supported } from "@/components/supported";

export const metadata: Metadata = { title: "Instance shell" };

type Props = Pick<PageProps<"/teams/[teamId]/instances/[instanceId]/shell">, "params">;

// A shell as the instance's own user. The session ends when this tab's page is
// left (its effects are cleaned up) or the browser leaves the page (pagehide).
export default function ShellPage({ params }: Props) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <Supported params={params} feature="shell">
        <Shell params={params} />
      </Supported>
    </Suspense>
  );
}

async function Shell({ params }: Props) {
  const { teamId, instanceId } = await params;
  const [team, { production, status }] = await Promise.all([getTeam(teamId), getInstance(teamId, instanceId)]);
  if (!canOpenShell(team.role, production))
    return <PageMessage>Developers cannot open a shell on production.</PageMessage>;
  // The API refuses a shell while the instance is stopped; the band above offers Start.
  if (status === "stopped") return <PageMessage>Start the instance first to open a shell.</PageMessage>;
  return <InstanceShell teamId={teamId} instanceId={instanceId} />;
}
