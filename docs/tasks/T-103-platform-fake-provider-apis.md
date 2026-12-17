---
id: T-103
title: A fake Cloudflare API for development
area: platform
status: in_progress
depends_on: []
---

# T-103: A fake Cloudflare API for development

## Goal

M21 needs Cloudflare's API in tests without a real account ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M21 point 5). Add a small dev-only service, `fakeapis`, that answers the few Cloudflare calls Zillsh makes. M23 adds Hetzner's and DigitalOcean's to the same service later, so give each provider its own path prefix.

## Context

- **`compose.dev.yml`** and `infra/docker/`: the `s3` and `mirror` services are examples of a small dev-only service with a pinned image.
- **The calls T-104 makes,** with `Authorization: Bearer <token>`. Answers are in Cloudflare's shape, `{"success": …, "errors": […], "messages": […], "result": …}`:
  - `GET /client/v4/user/tokens/verify`: `result.status` `active` for the good token. For any other token, 401 with `success: false` and an error.
  - `GET /client/v4/zones?page=N&per_page=M`, with `result_info` for paging. Each zone has at least `id`, `name` and `status: active`.
- **The dev zone:** `cf.zill.test`, so only domains under it take the DNS path in tests, and every other `*.zill.test` name keeps the HTTP check.
- **The dev token:** a fixed, obviously fake value such as `zill-dev-cloudflare-token`, in the environment like the `s3` keys.
- **The API's base URL is configurable:** `ZILL_CLOUDFLARE_API_URL`, unset in production, where the API uses `https://api.cloudflare.com/client/v4`. In dev, set it for `dev`, `api` and `e2e` to the fake's address.

## Deliverables

1. **The `fakeapis` service** in `compose.dev.yml`, on a pinned small image:
   - It serves the two Cloudflare calls above under `/cloudflare/`, so the base URL is `http://fakeapis/cloudflare/client/v4`.
   - Its data is fixed in its own files under `infra/docker/fakeapis/`. Pick the simplest thing that answers correctly: an nginx with fixed JSON and a check on the Authorization header is enough if it can do the 401.
   - It's never part of `compose.prod.yml`.
2. **The environment:** `ZILL_CLOUDFLARE_API_URL`, `ZILL_DEV_CLOUDFLARE_TOKEN` and `ZILL_DEV_CLOUDFLARE_ZONE` (`cf.zill.test`) in `dev`, `api` and `e2e`. Add them to the root AGENTS.md's "Inside containers" table, with how to start the service: `dc up -d fakeapis`, or have `api` depend on it in dev.
3. **A short header** in its files saying what it fakes, and that M23 adds Hetzner and DigitalOcean beside it.

## Acceptance criteria

1. From the `dev` service, with curl:
   - `tokens/verify` answers 200 `active` with the dev token, and 401 with another.
   - `zones` lists `cf.zill.test` with the dev token.
2. `dc config` is valid, and `compose.prod.yml` is unchanged.

## Out of scope

- The API's use of it (T-104).
- Hetzner's and DigitalOcean's fakes (M23).

## Notes
