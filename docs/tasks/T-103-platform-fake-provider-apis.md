---
id: T-103
title: A fake Cloudflare API for development
area: platform
status: done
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

**Times (UTC):** started 2026-12-17 14:37, done 14:42.

**What was built:**

- **The service:** `fakeapis` in `compose.dev.yml`, on `nginx:1.30.9-alpine3.24`, the base the `mirror` already uses.
  - Its one file, `infra/docker/fakeapis/nginx.conf`, is mounted read-only as the image's `/etc/nginx/conf.d/default.conf`. It holds the fixed answers.
  - It has no host port. Its health check fetches `/fakeapis-ok`.
  - It's not in `compose.prod.yml`.
- **The environment:**
  - The three variables are a top-level `x-dev-cloudflare` block, merged into `dev`, `api` and `e2e`.
  - The S3 values moved to a top-level `x-dev-s3` block beside it, because a mapping takes only one `<<`. The resolved `dc config` is unchanged for S3. It only gains the new service, the three variables in each service, and the dependency.
- **AGENTS.md:** a row in "Inside containers" for `fakeapis`. The line under Commands now says `dev` and `api` start `fakeapis` on their own.

**For T-104:**

- **The base URL:** `ZILL_CLOUDFLARE_API_URL` = `http://fakeapis/cloudflare/client/v4`, with no trailing slash. Append `/user/tokens/verify` and `/zones?page=N&per_page=M`. In production the variable is unset, so use `https://api.cloudflare.com/client/v4`.
- **The variables,** in `dev`, `api` and `e2e`:
  - `ZILL_CLOUDFLARE_API_URL`: `http://fakeapis/cloudflare/client/v4`
  - `ZILL_DEV_CLOUDFLARE_TOKEN`: `zill-dev-cloudflare-token`
  - `ZILL_DEV_CLOUDFLARE_ZONE`: `cf.zill.test`
- **Starting it:**
  - `dev` and `api` depend on it, healthy, so `dc run --rm dev …` and `dc up -d api web` start it on their own.
  - `e2e` doesn't start it. The browser suite runs with `api` up, which has started it.
  - Otherwise: `dc up -d fakeapis`. `dc logs fakeapis` shows each request.
- **The token check is exact,** and case-sensitive. Only the header `Authorization: Bearer zill-dev-cloudflare-token` passes.
  - Each of these gets the 401 below, on both calls: a missing header, another scheme (`Token`, `Basic`, even lowercase `bearer`), another token or the token in capitals.
  - Send `Bearer` exactly as written.
- **`GET /user/tokens/verify`** with the dev token: 200.
  ```json
  {"success":true,"errors":[],"messages":[{"code":10000,"message":"This API Token is valid and active","type":null}],"result":{"id":"00000000000000000000000000000cf0","status":"active"}}
  ```
- **`GET /zones?page=1&per_page=50`** with the dev token: 200.
  ```json
  {"success":true,"errors":[],"messages":[],"result":[{"id":"00000000000000000000000000000cf1","name":"cf.zill.test","status":"active","paused":false,"type":"full"}],"result_info":{"page":1,"per_page":50,"count":1,"total_count":1,"total_pages":1}}
  ```
  - `page=2&per_page=50`: 200, `"result":[]`, and `"result_info":{"page":2,"per_page":50,"count":0,"total_count":1,"total_pages":1}`. Any page past 1 is empty.
  - With no paging: page 1, `per_page` 20, Cloudflare's own default.
- **Any refused call,** on either path: 401.
  ```json
  {"success":false,"errors":[{"code":1000,"message":"Invalid API Token"}],"messages":[],"result":null}
  ```
- **Every answer** is `Content-Type: application/json`.

**Choices the task left open (the smallest option each time):**

1. **A static nginx,** with no code. T-109 may replace it with something stateful; it must keep these answers.
2. **One error answer for both calls:** code 1000, "Invalid API Token", status 401. The real API's code, and perhaps its status, differ by endpoint for a bad token. T-104 should decide by `success` and the HTTP status, never by the error code.
3. **Paging values that aren't positive whole numbers** (`page=0`, `page=abc`, `per_page=-1`) count as the defaults, page 1 and 20 a page. The fake doesn't refuse them, though the real API may. `per_page` isn't held to Cloudflare's documented 5 to 50 either, so T-104 should ask for 50 at most.
4. **What the fake ignores:**
   - Other query parameters (`name`, `status`, `account.id`): the zone list is always the one zone.
   - The method: any method gets the same answer.
5. **Paths it doesn't know** get nginx's plain 404 page, not JSON.
6. **The zone's fields:** `id`, `name`, `status: active`, `paused: false` and `type: full`. Both ids are fixed fake 32-hex values.
7. **The token and the zone are written twice:** in `compose.dev.yml`'s `x-dev-cloudflare` and in `nginx.conf`. Each file's comment names the other. Reading them from the environment through the image's templates would have cost a template file and `envsubst`.
8. **The dependency sits in `x-backend`,** so `dev` starts `fakeapis` too, as it starts Postgres and Redis. `--no-deps` runs, like installer case 9's shellcheck, don't.

**Acceptance criteria:**

1. **Pass, after one fix.** All from the `dev` service with curl, using `$ZILL_CLOUDFLARE_API_URL` and `$ZILL_DEV_CLOUDFLARE_TOKEN` themselves. Node parsed the JSON answers.
   - **The fix, 6cea6c4:** the first token check let `bearer …` and `Bearer ZILL-DEV-CLOUDFLARE-TOKEN` through, because nginx's `map` compares plain strings ignoring case. It's a case-sensitive regular expression now.
     - Rerun on both calls: only `Bearer zill-dev-cloudflare-token` gets 200.
     - These get 401: lowercase `bearer`, `BEARER`, the token in capitals, two spaces, a suffix, a prefix before `Bearer`, `Token`, `Basic`, another token and no header.
   - **`tokens/verify`:**
     - the dev token: 200, `result.status` `active`
     - another token, no header, `Token` scheme, the token with a suffix: 401 each, `success: false`
   - **`zones`:**
     - the dev token, no paging: 200, `cf.zill.test` `active`, `page` 1, `per_page` 20
     - `page=1&per_page=50`: 200 with the zone
     - `page=1&per_page=5`: 200 with the zone
     - `page=2&per_page=50`: 200, empty result, `count` 0
     - `page=abc&per_page=-1`: the defaults
     - another token, no header, `Basic` scheme: 401 each
   - **`api`:** after `fakeapis` was removed, `dc up -d api web` recreated it and waited for it to be healthy before starting `api`. From inside the running `api` container, `zones` gave 200 with the zone, and `verify` without a header gave 401.
   - **`e2e`:** it has the three variables, and `verify` with the dev token gave 200.
2. **Pass.**
   - `dc config -q` is valid, with and without `--profile installer-test`.
   - `git diff main -- compose.prod.yml` is empty.
   - Installer case 9 on 26.04 (`ZILL_TESTSERVER_UBUNTU=resolute-20261123`): every check passed. That's shellcheck, `compose.prod.yml` with and without caddy, its images, and actionlint.
