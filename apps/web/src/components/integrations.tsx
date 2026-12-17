"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { ActionsMenu } from "@/components/kit/actions-menu";
import { ConfirmDialog } from "@/components/kit/confirm-dialog";
import { PageMessage } from "@/components/kit/empty-state";
import { FormSection } from "@/components/kit/form-section";
import { StatusPill } from "@/components/kit/status-pill";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useHydrated } from "@/hooks/use-hydrated";
import { api } from "@/lib/api/client";
import { apiErrorMessage, orThrow } from "@/lib/api/error-message";
import type { components } from "@/lib/api/schema";
import { fieldErrors } from "@/lib/field-errors";
import { timeAgo } from "@/lib/format";
import { canManageIntegrations, type Role } from "@/lib/roles";

export type Integration = components["schemas"]["IntegrationDto"];

/** Where Cloudflare's users create API tokens. */
export const CLOUDFLARE_TOKENS_URL = "https://dash.cloudflare.com/profile/api-tokens";

/** The one permission the token needs, as Cloudflare's token form names it (decision 0012, M21). */
const PERMISSION = "Zone → DNS → Edit";

/** "1 zone", "3 zones", "no zone". */
const zoneCount = (zones: readonly string[]) =>
  zones.length === 0 ? "no zone" : `${zones.length} ${zones.length === 1 ? "zone" : "zones"}`;

/**
 * The team's Settings → Integrations tab (decision 0012, M21): a section per
 * provider, Cloudflare's today; M23 adds Hetzner and DigitalOcean. Only owners
 * and admins see it, since the API refuses developers even the list: a
 * developer who opens its URL is told so.
 */
export function Integrations({
  teamId,
  role,
  integrations,
  now,
}: {
  teamId: string;
  role: Role;
  /** Null for developers, who may not list them. */
  integrations: Integration[] | null;
  /** The request's time, for "tested 2 min ago". */
  now: number;
}) {
  if (!canManageIntegrations(role) || integrations === null) {
    return <PageMessage>Only owners and admins see the team&apos;s integrations.</PageMessage>;
  }
  return (
    <CloudflareSection
      teamId={teamId}
      integration={integrations.find((integration) => integration.kind === "cloudflare") ?? null}
      now={now}
    />
  );
}

/**
 * Cloudflare's section. Without a token: what it is for, the permission it
 * needs and where to create one, then Add token. With one: Stored, the last
 * test's result and time, the zones it found, then Test, Replace token… and,
 * in "⋯", Remove….
 */
function CloudflareSection({ teamId, integration, now }: { teamId: string; integration: Integration | null; now: number }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [, startRefresh] = useTransition();

  /** Test: the toast says how it went; the section shows the result and the zones after the refresh. */
  async function test() {
    setTesting(true);
    try {
      const { data, error, response } = await api.POST("/teams/{teamId}/integrations/cloudflare/test", {
        params: { path: { teamId } },
      });
      if (!response.ok || !data) toast.error(`Could not test the Cloudflare token: ${apiErrorMessage(error)}`);
      else if (data.testError) toast.error(data.testError);
      else toast.success(`The Cloudflare token works: it sees ${zoneCount(data.zones)}.`);
    } catch {
      toast.error("The dashboard cannot be reached. Try again.");
    } finally {
      setTesting(false);
      startRefresh(() => router.refresh());
    }
  }

  return (
    <>
      <FormSection title="Cloudflare" description="Certificates for domains behind Cloudflare's proxy.">
        {integration ? (
          <StoredToken integration={integration} now={now} />
        ) : (
          <div data-integration="cloudflare" className="flex flex-col gap-2">
            <p>
              With a token, Zillsh gets the certificates of the team&apos;s domains in its zones through
              Cloudflare&apos;s DNS, which works with the proxy on, renewals included. Other domains keep the HTTP
              check.
            </p>
            <p className="text-muted-foreground">
              The token needs one permission, <span className="font-medium text-foreground">{PERMISSION}</span>, for
              the zones you use. Create it on{" "}
              <a href={CLOUDFLARE_TOKENS_URL} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">
                Cloudflare&apos;s API Tokens page
              </a>
              .
            </p>
          </div>
        )}
        <div className="flex items-center gap-2">
          {integration ? (
            <>
              <Button variant="outline" disabled={!hydrated || testing} onClick={() => void test()}>
                {testing ? "Testing…" : "Test"}
              </Button>
              <Button variant="outline" disabled={!hydrated} onClick={() => setAdding(true)}>
                Replace token…
              </Button>
              <ActionsMenu
                label="More actions for Cloudflare"
                items={[{ label: "Remove…", icon: Trash2, destructive: true, onClick: () => setRemoving(true) }]}
              />
            </>
          ) : (
            <Button variant="outline" disabled={!hydrated} onClick={() => setAdding(true)}>
              Add token
            </Button>
          )}
        </div>
      </FormSection>

      <TokenDialog teamId={teamId} replacing={integration !== null} open={adding} onOpenChange={setAdding} />
      <ConfirmDialog
        title="Remove the Cloudflare token?"
        description="The team's domains go back to the HTTP check at their next domains run. Certificates issued through Cloudflare's DNS stay until they're renewed."
        confirmLabel="Remove token"
        destructive
        open={removing}
        onOpenChange={setRemoving}
        onConfirm={async () => {
          await orThrow(api.DELETE("/teams/{teamId}/integrations/cloudflare", { params: { path: { teamId } } }));
          router.refresh();
        }}
      />
    </>
  );
}

/** A stored token: never shown, only that it is there, its last test and the zones that test found. */
function StoredToken({ integration, now }: { integration: Integration; now: number }) {
  const { testError, testedAt, zones } = integration;
  return (
    <div data-integration="cloudflare" className="flex flex-col gap-4">
      <dl className="grid gap-4 sm:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <dt className="text-sm leading-snug font-medium">Token</dt>
          <dd className="text-muted-foreground">Stored</dd>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <dt className="text-sm leading-snug font-medium">Last test</dt>
          <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <StatusPill status={testError ? "Failed" : "Succeeded"} label={testError ? "Failed" : "Passed"} />
            <span className="text-muted-foreground">{timeAgo(testedAt, now)}</span>
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <dt className="text-sm leading-snug font-medium">Zones</dt>
          <dd className="[overflow-wrap:anywhere]">
            {zones.length > 0 ? (
              <ul aria-label="Zones" className="flex flex-col gap-0.5 font-mono">
                {zones.map((zone) => (
                  <li key={zone}>{zone}</li>
                ))}
              </ul>
            ) : (
              <span className="text-muted-foreground">
                {testError ? "None until a test passes" : "None: every domain keeps the HTTP check"}
              </span>
            )}
          </dd>
        </div>
      </dl>
      {testError && (
        <Alert variant="destructive">
          <AlertDescription>{testError}</AlertDescription>
        </Alert>
      )}
      {zones.length > 0 && (
        <p className="text-muted-foreground">
          Domains in these zones get their certificates through Cloudflare&apos;s DNS at their next domains run. The
          token stays in Zillsh, encrypted, and reaches a server only for the length of a run.
        </p>
      )}
    </div>
  );
}

/**
 * Add token, or Replace token…: a password field, whose value is never shown
 * again. The API tests the token before it stores it; its refusal ("Cloudflare
 * refused the token") shows under the field.
 */
export function TokenDialog({
  teamId,
  replacing,
  open,
  onOpenChange,
}: {
  teamId: string;
  /** A token is stored: the new one takes its place once it passes. */
  replacing: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        {/* Mounted only while open: every opening starts empty. */}
        {open && <TokenForm teamId={teamId} replacing={replacing} onSaved={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function TokenForm({ teamId, replacing, onSaved }: { teamId: string; replacing: boolean; onSaved(): void }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const id = useId();
  const [token, setToken] = useState("");
  const [errors, setErrors] = useState<ReturnType<typeof fieldErrors<"token">>>();
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = token.trim();
    if (!value) {
      setErrors({ byField: { token: ["Paste the token Cloudflare showed when you created it."] }, form: [] });
      return;
    }
    setErrors(undefined);
    startTransition(async () => {
      try {
        const { data, error, response } = await api.PUT("/teams/{teamId}/integrations/cloudflare", {
          params: { path: { teamId } },
          body: { token: value },
        });
        if (!response.ok || !data) {
          // Every refusal is about the token: its form (400) or Cloudflare's answer to it (422).
          setErrors(fieldErrors(error, ["token"] as const, () => "token"));
          return;
        }
        onSaved();
        router.refresh();
      } catch {
        setErrors({ byField: {}, form: ["The dashboard cannot be reached. Try again."] });
      }
    });
  }

  const tokenError = errors?.byField.token;
  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>{replacing ? "Replace the Cloudflare token" : "Add a Cloudflare token"}</DialogTitle>
        <DialogDescription>
          {replacing
            ? "Zillsh tests the new token with Cloudflare, and keeps the old one if it fails."
            : "Zillsh tests it with Cloudflare first, then keeps it encrypted."}{" "}
          It&apos;s never shown again.
        </DialogDescription>
      </DialogHeader>
      <Field data-invalid={tokenError ? true : undefined}>
        <FieldLabel htmlFor={`${id}-token`}>Token</FieldLabel>
        <Input
          id={`${id}-token`}
          name="token"
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          maxLength={255}
          className="font-mono"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          aria-invalid={tokenError ? true : undefined}
          aria-describedby={`${id}-token-hint${tokenError ? ` ${id}-token-error` : ""}`}
        />
        <FieldDescription id={`${id}-token-hint`}>
          An API token with {PERMISSION} for the zones of the team&apos;s domains.
        </FieldDescription>
        {tokenError && <FieldError id={`${id}-token-error`}>{tokenError.join(" ")}</FieldError>}
      </Field>
      {errors && errors.form.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>{errors.form.join(" ")}</AlertDescription>
        </Alert>
      )}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />} disabled={pending}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={!hydrated || pending}>
          {pending ? "Testing…" : replacing ? "Replace token" : "Add token"}
        </Button>
      </DialogFooter>
    </form>
  );
}
