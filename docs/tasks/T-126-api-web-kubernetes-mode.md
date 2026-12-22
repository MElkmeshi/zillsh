---
id: T-126
title: A kubernetes install mode
area: api
status: done
depends_on: []
---

# T-126: A kubernetes install mode

## Goal

[Decision 0016](../decisions/0016-kubernetes.md), points 11 and 12: Zillsh knows it runs on a cluster. One agent does the API's and the dashboard's part, since each is small.

## Context

- `apps/api/src/config/config.ts` (`ZILL_MODE`, `ZILL_THIS_SERVER_HOST`), `modules/about/` (version, the update check, the update request), `modules/servers/this-server.service.ts`.
- The dashboard's About page, and where Add server offers "This server".

## Deliverables

1. `ZILL_MODE=kubernetes` is accepted, and `GET /about` gives it. Unknown modes are refused, as today.
2. In this mode, the check for a new release works as today, but an update can't be started from Zillsh: the API refuses it with a clear message, whatever `ZILL_UPDATE_DIR` says.
3. In this mode, "This server" is never offered, and adding it is refused, even if a key row exists.
4. The About page names the install "Kubernetes" and, when a release is newer, shows the `helm upgrade` command in place of the Update button: `helm upgrade <release> oci://registry-1.docker.io/herawais/zillsh --version X.Y.Z --reuse-values`, saying to put in the release's own name and namespace.
5. `openapi.json`, `schema.d.ts` and the API's README updated.

## Acceptance criteria

1. `tsc`, lint, unit tests and Vitest pass, with tests of each deliverable.
2. The API's e2e files for About and servers pass. No browser suite: M30's runs at the end of T-127.
3. `docker` and `native` modes behave as before.

## Out of scope

- The chart (T-127).

## Notes

**What `ZILL_MODE=kubernetes` changes:**

- `GET /about` gives `mode: "kubernetes"`; the About page says "Install: Kubernetes".
- `GET /about/update`: the check runs as elsewhere, but `updatable` is always false and `status` null. `POST /about/update` is 409 for the first account (403 for others, as elsewhere). `ZILL_UPDATE_DIR` is never read or written.
- `GET /teams/{teamId}/this-server` is always `{"available": false}` and its `POST` is 409, even with a key row, so Add server doesn't offer it.
- With a newer release, the About page shows the `helm upgrade` command to everyone who sees the release (the first account, and owners and admins of any team), in place of Update and of "Ask the first account": access to the cluster decides who can run it.

**For T-127, the API's variables in the chart** (the dashboard reads none of these new facts from its own environment: it asks the API):

- Set `ZILL_MODE=kubernetes`; anything unknown stops the API.
- Set `ZILL_REPO_URL=https://github.com/herawais/zillsh.git`, as `compose.prod.yml` does. Without it there is no check, so the page never shows the command. `ZILL_UPDATE_CHECK=off` turns it off; default `on`. The pod needs outgoing HTTPS to it. The first check is a minute after the API starts.
- Leave out `ZILL_UPDATE_DIR` and `ZILL_UPDATE_GID` (no updater) and `ZILL_THIS_SERVER_HOST` (unused in this mode; its default is valid).
- As in the other modes: `DATABASE_URL`, `REDIS_URL`, `ZILL_SECRET_KEY` and `ZILL_PUBLIC_URL`; never `ZILL_SETUP_TOKEN`, which production refuses.
- The command in the page is `helmUpgrade` in `apps/web/src/lib/about.ts`: keep the chart's name and its version (no `v`) as it has them.

**Open, for the owner or T-127:**

- `/setup` without a valid link says how to get one with Docker and without it, not on Kubernetes. There it is `kubectl exec` into the API's pod, `node dist/cli.js setup-token`. The page has no session, so it can't ask for the mode; a third section, or the chart's NOTES.txt, would cover it.
- `--reuse-values` ignores defaults that a newer chart adds. A template that reads such a value must stand its absence, or the command should become `--reset-then-reuse-values` (Helm 3.14 and later).
- A database moved from a Docker or native install may hold a server added as "This server". It stays listed and only its name can change, so a pod can't reach it at `host.docker.internal` or `127.0.0.1`.
