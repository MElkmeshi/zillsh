"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { ConfirmDialog } from "@/components/kit/confirm-dialog";
import { FormSection } from "@/components/kit/form-section";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api/client";
import { orThrow } from "@/lib/api/error-message";
import type { components } from "@/lib/api/schema";
import { cn } from "@/lib/utils";

type Instance = Pick<
  components["schemas"]["InstanceDetailDto"],
  "id" | "name" | "serverName" | "odooVersion" | "hostname" | "production"
>;
type Update = components["schemas"]["UpdateDto"];

/** What switching production changes, for its confirm: decision 0004 and the spec's Production. */
export function productionChange(name: string, next: boolean): { title: string; description: string } {
  return next
    ? {
        title: `Make ${name} production?`,
        description: `Its mail is sent for real, it is backed up daily, its Mail tab goes away and developers lose its shell. An update applies it and restarts Odoo.`,
      }
    : {
        title: `Take ${name} off production?`,
        description: `Its mail is caught instead of sent, its daily backups stop, and developers get its shell back. An update applies it and restarts Odoo.`,
      };
}

/**
 * The General section of an instance's Settings tab: its name, server and Odoo
 * version, which never change; a line that sends to the Domains tab, where its
 * domains are managed (decision 0009); and the Production switch, which owners
 * flip after a confirm that names what changes. Switching queues an update,
 * which the notice links to.
 */
export function InstanceGeneral({
  teamId,
  instance,
  canSwitchProduction,
  stopped = false,
}: {
  teamId: string;
  instance: Instance;
  canSwitchProduction: boolean;
  /** A stopped instance's switch waits for Start, as the API refuses it. */
  stopped?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [switching, setSwitching] = useState<boolean | null>(null);
  const [queued, setQueued] = useState<{ text: string; update: Update | null }>();
  const base = `/teams/${teamId}/instances/${instance.id}`;
  const change = switching === null ? null : productionChange(instance.name, switching);

  return (
    <>
      {queued && (
        <p role="status" className="pt-4 text-muted-foreground">
          {queued.text}
          {queued.update && (
            <>
              {" "}
              <Link href={`${base}/updates/${queued.update.id}`} className="font-semibold text-primary hover:underline">
                View the update
              </Link>
            </>
          )}
        </p>
      )}
      <FormSection
        title="General"
        description="Its name, server and Odoo version never change. Switching production queues an update."
      >
        {/* Fixed at creation: shown as text, not as fields. */}
        <dl className="grid gap-4 sm:grid-cols-3">
          {(
            [
              ["Name", instance.name, "font-mono"],
              ["Server", instance.serverName, ""],
              ["Odoo version", instance.odooVersion, ""],
            ] as const
          ).map(([label, value, font]) => (
            <div key={label} className="flex min-w-0 flex-col gap-1.5">
              <dt className="text-sm leading-snug font-medium">{label}</dt>
              <dd className={cn("text-sm [overflow-wrap:anywhere] text-muted-foreground", font)}>{value}</dd>
            </div>
          ))}
        </dl>
        <p data-domains-line className="text-muted-foreground">
          Its main domain is <span className="font-mono text-foreground">{instance.hostname}</span>. Add domains, choose
          the main one and renew certificates in the{" "}
          <Link href={`${base}/domains`} className="font-medium text-primary hover:underline">
            Domains tab
          </Link>
          .
        </p>
        <Field orientation="horizontal">
          <Switch
            id={`${id}-production`}
            checked={instance.production}
            disabled={!canSwitchProduction || stopped}
            onCheckedChange={(next) => setSwitching(next)}
            aria-describedby={`${id}-production-hint`}
          />
          <FieldContent>
            <FieldLabel htmlFor={`${id}-production`}>Production</FieldLabel>
            <FieldDescription id={`${id}-production-hint`}>
              On: mail is sent, a backup runs daily and the stricter rules apply.
              {!canSwitchProduction
                ? " Only owners switch it."
                : stopped
                  ? " Start the instance first to switch it."
                  : " Switching it asks first."}
            </FieldDescription>
          </FieldContent>
        </Field>
      </FormSection>
      <ConfirmDialog
        title={change?.title ?? ""}
        description={change?.description ?? ""}
        confirmLabel={switching ? "Make it production" : "Take it off production"}
        destructive={switching === false}
        open={switching !== null}
        onOpenChange={(open) => !open && setSwitching(null)}
        onConfirm={async () => {
          if (switching === null) return;
          const result = await orThrow(
            api.PATCH("/teams/{teamId}/instances/{instanceId}", {
              params: { path: { teamId, instanceId: instance.id } },
              body: { production: switching },
            }),
          );
          setQueued({
            text: switching ? `${instance.name} is production now.` : `${instance.name} is off production now.`,
            update: result.update,
          });
          router.refresh();
        }}
      />
    </>
  );
}
