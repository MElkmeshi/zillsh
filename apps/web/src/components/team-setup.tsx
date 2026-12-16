"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { DestinationDialog, eventCount, type Destination } from "@/components/destination-dialog";
import { CreateInvite } from "@/components/invite-controls";
import { FormFooter } from "@/components/kit/form-footer";
import { FormSection } from "@/components/kit/form-section";
import { FormPage } from "@/components/kit/form-page";
import type { Crumb } from "@/components/kit/page-header";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { grantableRoles, type Role } from "@/lib/roles";

/**
 * Step 2 of a new team, after New team: invite people and add where its
 * notifications go, both optional and both in Settings later. Skip for now and
 * Go to <team> both open the team's Overview.
 */
export function TeamSetup({
  team,
  breadcrumb,
}: {
  team: { id: string; name: string; role: Role };
  breadcrumb: Crumb[];
}) {
  return (
    <FormPage
      header={{
        breadcrumb,
        title: `Set up ${team.name}`,
        description: "Invite people, and choose where its notifications go. Both are optional, and Settings has them later.",
      }}
    >
      <SetupSteps team={team} />
    </FormPage>
  );
}

/** The two parts and the footer; below FormPage, so each visit starts them anew. */
function SetupSteps({ team }: { team: { id: string; name: string; role: Role } }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<Pick<Destination, "id" | "name" | "events">[]>([]);
  const overview = () => router.push(`/teams/${team.id}`);

  return (
    <div className="flex flex-col gap-4">
      <FormSection
        title="Invite people"
        description="An invite link works once and expires after 7 days. Zillsh sends no email: copy the link and share it yourself."
      >
        <CreateInvite teamId={team.id} roles={grantableRoles(team.role)} listAll />
      </FormSection>
      <FormSection
        title="Notifications"
        description="Slack channels and webhooks that get this team's notifications, besides the bell. Each takes the events it chooses."
      >
        {added.length > 0 && (
          <ul aria-label="Destinations added" className="flex flex-col gap-1">
            {added.map((destination) => (
              <li key={destination.id} className="flex items-baseline gap-2">
                <span className="font-medium">{destination.name}</span>
                <span className="text-muted-foreground">{eventCount(destination.events)}</span>
              </li>
            ))}
          </ul>
        )}
        <Button variant="outline" className="self-start" disabled={!hydrated} onClick={() => setAdding(true)}>
          Add destination
        </Button>
        <DestinationDialog
          teamId={team.id}
          open={adding}
          onOpenChange={setAdding}
          onAdded={({ id, name, events }) => setAdded((list) => [...list, { id, name, events }])}
        />
      </FormSection>
      {/* Its own form, apart from the invite's: Go to <team> is its submit. */}
      <form
        method="post"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          overview();
        }}
      >
        <FormFooter
          dirty={false}
          saving={false}
          requireChanges={false}
          shortcut={false}
          onCancel={overview}
          cancelLabel="Skip for now"
          submitLabel={`Go to ${team.name}`}
        />
      </form>
    </div>
  );
}
