import type { Metadata } from "next";
import { Suspense } from "react";
import { AboutView } from "@/components/about";
import { PageSkeleton } from "@/components/kit/page-skeleton";
import { loadAbout } from "@/lib/about-server";

export const metadata: Metadata = { title: "About" };

// About Zillsh (T-096), outside a team: no team's counts.
export default function AboutPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <About />
    </Suspense>
  );
}

async function About() {
  return <AboutView {...await loadAbout()} />;
}
