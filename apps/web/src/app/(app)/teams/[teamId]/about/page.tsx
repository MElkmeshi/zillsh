import type { Metadata } from "next";
import { Suspense } from "react";
import { AboutView } from "@/components/about";
import { PageSkeleton } from "@/components/kit/page-skeleton";
import { loadAbout } from "@/lib/about-server";

export const metadata: Metadata = { title: "About" };

type Props = Pick<PageProps<"/teams/[teamId]/about">, "params">;

// About Zillsh (T-096) in a team: the sidebar keeps the team, and the system info counts its servers and instances.
export default function TeamAboutPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <About params={params} />
    </Suspense>
  );
}

async function About({ params }: Props) {
  const { teamId } = await params;
  return <AboutView {...await loadAbout(teamId)} />;
}
