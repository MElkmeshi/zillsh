import type { Metadata } from "next";
import { Suspense } from "react";
import { InstanceHistory } from "@/components/instance-history";
import { SectionSkeleton } from "@/components/kit/page-skeleton";

export const metadata: Metadata = { title: "Instance history" };

type Props = Pick<PageProps<"/teams/[teamId]/instances/[instanceId]/history">, "params" | "searchParams">;

// The instance's History tab: its updates, backups and restores (T-122). The old
// …/updates address comes here (next.config.ts).
export default function HistoryPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<SectionSkeleton />}>
      <History params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function History({ params, searchParams }: Props) {
  const [{ teamId, instanceId }, query] = await Promise.all([params, searchParams]);
  return <InstanceHistory teamId={teamId} instanceId={instanceId} query={query} />;
}
