---
id: T-126
title: A kubernetes install mode
area: api
status: todo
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
