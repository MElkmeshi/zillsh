import type { Metadata } from "next";
import { Suspense } from "react";
import { FormPage } from "@/components/kit/form-page";
import { PageSkeleton } from "@/components/kit/page-skeleton";
import { TeamSetup } from "@/components/team-setup";
import { getTeam } from "@/lib/current-user";

export const metadata: Metadata = { title: "Team setup" };

// Step 2 of a new team, which New team opens once the team exists.
export default function TeamSetupPage({ params }: PageProps<"/teams/[teamId]/setup">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Setup params={params} />
    </Suspense>
  );
}

async function Setup({ params }: Pick<PageProps<"/teams/[teamId]/setup">, "params">) {
  const team = await getTeam((await params).teamId);
  const breadcrumb = [{ label: "Setup" }];
  if (team.role !== "owner") {
    return <FormPage header={{ breadcrumb, title: `Set up ${team.name}`, description: "Only owners set up a team." }} />;
  }
  return <TeamSetup team={{ id: team.id, name: team.name, role: team.role }} breadcrumb={breadcrumb} />;
}
