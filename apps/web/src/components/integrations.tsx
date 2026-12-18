"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent, type ReactNode } from "react";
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
import {
  PROVIDER_NAMES,
  PROVIDER_SCOPES,
  PROVIDER_TITLES,
  PROVIDER_TOKENS_URLS,
  PROVIDERS,
  type Provider,
} from "@/lib/providers";
import { canManageIntegrations, type Role } from "@/lib/roles";

export type Integration = components["schemas"]["IntegrationDto"];
type Kind = Integration["kind"];

/** Where Cloudflare's users create API tokens. */
export const CLOUDFLARE_TOKENS_URL = "https://dash.cloudflare.com/profile/api-tokens";

/** The one permission the token needs, as Cloudflare's token form names it (decision 0012, M21). */
const PERMISSION = "Zone → DNS → Edit";

/** Each kind's name in sentences: "the Hetzner token". */
const NAMES: Record<Kind, string> = { cloudflare: "Cloudflare", ...PROVIDER_NAMES };

/** What the token dialog's field says the token must be. */
const TOKEN_HINTS: Record<Kind, ReactNode> = {
  cloudflare: <>An API token with {PERMISSION} for the zones of the team&apos;s domains.</>,
  hetzner: <>A project token with {PROVIDER_SCOPES.hetzner}, from the project the team&apos;s servers go in.</>,
  digitalocean: <>A personal access token with {PROVIDER_SCOPES.digitalocean} scope.</>,
};

/** "1 zone", "3 zones", "no zone". */
const zoneCount = (zones: readonly string[]) =>
  zones.length === 0 ? "no zone" : `${zones.length} ${zones.length === 1 ? "zone" : "zones"}`;

/**
 * The team's Settings → Integrations tab (decision 0012, M21 and M23): a section
 * per service, Cloudflare's, then Hetzner Cloud's and DigitalOcean's, where Add
 * server creates servers. Only owners and admins see it, since the API refuses
 * developers even the list: a developer who opens its URL is told so.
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
  const stored = (kind: Kind) => integrations.find((integration) => integration.kind === kind) ?? null;
  return (
    <>
      <IntegrationSection
        teamId={teamId}
        kind="cloudflare"
        title="Cloudflare"
        description="Certificates for domains behind Cloudflare's proxy."
        integration={stored("cloudflare")}
        now={now}
      />
      {PROVIDERS.map((provider) => (
        <IntegrationSection
          key={provider}
          teamId={teamId}
          kind={provider}
          title={PROVIDER_TITLES[provider]}
          description={`New servers at ${PROVIDER_TITLES[provider]}, created from Add server.`}
          integration={stored(provider)}
          now={now}
        />
      ))}
    </>
  );
}

/** What a provider's token gives the team, the access it needs, and where to make one. */
function ProviderAbout({ provider }: { provider: Provider }) {
  const link = (text: string) => (
    <a
      href={PROVIDER_TOKENS_URLS[provider]}
      target="_blank"
      rel="noreferrer"
      className="font-medium text-primary hover:underline"
    >
      {text}
    </a>
  );
  const scope = <span className="font-medium text-foreground">{PROVIDER_SCOPES[provider]}</span>;
  return provider === "hetzner" ? (
    <>
      <p>
        With a token, Add server can create a server at Hetzner Cloud: Zillsh makes the machine from Ubuntu 24.04, with
        its own SSH key and a firewall that lets in only SSH, HTTP and HTTPS, then bootstraps it.
      </p>
      <p className="text-muted-foreground">
        The token is a project token with {scope}, from the project the servers go in. Create it in{" "}
        {link("Hetzner's Console")}: open the project, then Security → API tokens.
      </p>
    </>
  ) : (
    <>
      <p>
        With a token, Add server can create a server at DigitalOcean: Zillsh makes the Droplet from Ubuntu 24.04, with
        its own SSH key and a firewall that lets in only SSH, HTTP and HTTPS, then bootstraps it.
      </p>
      <p className="text-muted-foreground">
        The token is a personal access token with {scope} scope. Create it on {link("DigitalOcean's API Tokens page")}.
      </p>
    </>
  );
}

/** The API calls of a kind's token: Cloudflare's paths, or a provider's. */
function tokenCalls(teamId: string, kind: Kind) {
  if (kind === "cloudflare") {
    const params = { path: { teamId } };
    return {
      put: (token: string) => api.PUT("/teams/{teamId}/integrations/cloudflare", { params, body: { token } }),
      test: () => api.POST("/teams/{teamId}/integrations/cloudflare/test", { params }),
      remove: () => api.DELETE("/teams/{teamId}/integrations/cloudflare", { params }),
    };
  }
  const params = { path: { teamId, provider: kind } };
  return {
    put: (token: string) => api.PUT("/teams/{teamId}/integrations/{provider}", { params, body: { token } }),
    test: () => api.POST("/teams/{teamId}/integrations/{provider}/test", { params }),
    remove: () => api.DELETE("/teams/{teamId}/integrations/{provider}", { params }),
  };
}

/**
 * One service's section. Without a token: what it is for, the access it needs and
 * where to create one, then Add token. With one: Stored, the last test's result
 * and time (and Cloudflare's zones), then Test, Replace token… and, in "⋯",
 * Remove….
 */
function IntegrationSection({
  teamId,
  kind,
  title,
  description,
  integration,
  now,
}: {
  teamId: string;
  kind: Kind;
  title: string;
  description: string;
  integration: Integration | null;
  now: number;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [, startRefresh] = useTransition();
  const name = NAMES[kind];

  /** Test: the toast says how it went; the section shows the result after the refresh. */
  async function test() {
    setTesting(true);
    try {
      const { data, error, response } = await tokenCalls(teamId, kind).test();
      if (!response.ok || !data) toast.error(`Could not test the ${name} token: ${apiErrorMessage(error)}`);
      else if (data.testError) toast.error(data.testError);
      else
        toast.success(
          kind === "cloudflare"
            ? `The Cloudflare token works: it sees ${zoneCount(data.zones)}.`
            : `The ${name} token works.`,
        );
    } catch {
      toast.error("The dashboard cannot be reached. Try again.");
    } finally {
      setTesting(false);
      startRefresh(() => router.refresh());
    }
  }

  return (
    <>
      <FormSection title={title} description={description}>
        {integration ? (
          <StoredToken teamId={teamId} integration={integration} now={now} />
        ) : (
          <div data-integration={kind} className="flex flex-col gap-2">
            {kind === "cloudflare" ? (
              <>
                <p>
                  With a token, Zillsh gets the certificates of the team&apos;s domains in its zones through
                  Cloudflare&apos;s DNS, which works with the proxy on, renewals included. Other domains keep the HTTP
                  check.
                </p>
                <p className="text-muted-foreground">
                  The token needs one permission, <span className="font-medium text-foreground">{PERMISSION}</span>,
                  for the zones you use. Create it on{" "}
                  <a
                    href={CLOUDFLARE_TOKENS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-primary hover:underline"
                  >
                    Cloudflare&apos;s API Tokens page
                  </a>
                  .
                </p>
              </>
            ) : (
              <ProviderAbout provider={kind} />
            )}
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
                label={`More actions for ${title}`}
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

      <TokenDialog teamId={teamId} kind={kind} replacing={integration !== null} open={adding} onOpenChange={setAdding} />
      <ConfirmDialog
        title={`Remove the ${name} token?`}
        description={
          kind === "cloudflare"
            ? "The team's domains go back to the HTTP check at their next domains run. Certificates issued through Cloudflare's DNS stay until they're renewed."
            : `Add server no longer offers to create servers at ${name}. Zillsh keeps the token while servers it created there exist: delete them first.`
        }
        confirmLabel="Remove token"
        destructive
        open={removing}
        onOpenChange={setRemoving}
        onConfirm={async () => {
          await orThrow(tokenCalls(teamId, kind).remove());
          router.refresh();
        }}
      />
    </>
  );
}

/**
 * A stored token: never shown, only that it is there and its last test; for
 * Cloudflare, the zones that test found; for a provider, where it is used.
 */
function StoredToken({ teamId, integration, now }: { teamId: string; integration: Integration; now: number }) {
  const { kind, testError, testedAt, zones } = integration;
  return (
    <div data-integration={kind} className="flex flex-col gap-4">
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
        {kind === "cloudflare" && (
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
        )}
      </dl>
      {testError && (
        <Alert variant="destructive">
          <AlertDescription>{testError}</AlertDescription>
        </Alert>
      )}
      {kind === "cloudflare" && zones.length > 0 && (
        <p className="text-muted-foreground">
          Domains in these zones get their certificates through Cloudflare&apos;s DNS at their next domains run. The
          token stays in Zillsh, encrypted, and reaches a server only for the length of a run.
        </p>
      )}
      {kind !== "cloudflare" && (
        <p className="text-muted-foreground">
          <Link href={`/teams/${teamId}/servers/new`} className="font-medium text-primary hover:underline">
            Add server
          </Link>{" "}
          offers to create a server at {NAMES[kind]}. The token stays in Zillsh, encrypted, and never reaches a server.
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
  kind,
  replacing,
  open,
  onOpenChange,
}: {
  teamId: string;
  kind: Kind;
  /** A token is stored: the new one takes its place once it passes. */
  replacing: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        {/* Mounted only while open: every opening starts empty. */}
        {open && <TokenForm teamId={teamId} kind={kind} replacing={replacing} onSaved={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function TokenForm({
  teamId,
  kind,
  replacing,
  onSaved,
}: {
  teamId: string;
  kind: Kind;
  replacing: boolean;
  onSaved(): void;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const id = useId();
  const [token, setToken] = useState("");
  const [errors, setErrors] = useState<ReturnType<typeof fieldErrors<"token">>>();
  const [pending, startTransition] = useTransition();
  const name = NAMES[kind];

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = token.trim();
    if (!value) {
      setErrors({ byField: { token: [`Paste the token ${name} showed when you created it.`] }, form: [] });
      return;
    }
    setErrors(undefined);
    startTransition(async () => {
      try {
        const { data, error, response } = await tokenCalls(teamId, kind).put(value);
        if (!response.ok || !data) {
          // Every refusal is about the token: its form (400) or the service's answer to it (422).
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
        <DialogTitle>{replacing ? `Replace the ${name} token` : `Add a ${name} token`}</DialogTitle>
        <DialogDescription>
          {replacing
            ? `Zillsh tests the new token with ${name}, and keeps the old one if it fails.`
            : `Zillsh tests it with ${name} first, then keeps it encrypted.`}{" "}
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
        <FieldDescription id={`${id}-token-hint`}>{TOKEN_HINTS[kind]}</FieldDescription>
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
