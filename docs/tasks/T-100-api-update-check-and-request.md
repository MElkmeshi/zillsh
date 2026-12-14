---
id: T-100
title: The update check and the update request
area: api
status: in_progress
depends_on: [T-099]
---

# T-100: The update check and the update request

## Goal

M20's API part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M20, points 3 to 5):

- The API knows the newest release.
- It tells owners and admins an update is available.
- It lets the first account ask for an update. It writes `request.json` for T-099's host updater and reports the updater's `status.json`.

## Context

- **The contract:** decision 0012, M20 point 5: the folder, `request.json` and `status.json`, exactly. T-099's Notes say what was built: the env names (`ZILL_UPDATE_DIR`, `ZILL_REPO_URL`), how the installed ref is recorded, and anything that differs.
- **About today:** `apps/api/src/modules/about/`.
  - `GET /about` gives the version and commit from the build info (`scripts/build-info.mjs`) and the install's facts (T-096).
  - Read its service and DTOs first. The dashboard's About page (T-101) reads this module.
- **The API image has no git.** List the tags over HTTPS, as `git ls-remote` does, with git's smart HTTP:
  - `GET <ZILL_REPO_URL>/info/refs?service=git-upload-pack`, then read the `refs/tags/vX.Y.Z` lines from its pkt-lines.
  - A repository URL that isn't `http(s)` gets no check: dev, the installer test's local path.
- **Roles:** `apps/api/src/modules/auth/` (guards) and the role table. The first account is the oldest account still there, the one `/setup` made: `users` ordered by `created_at`.
- **Who sees what:**
  - Owners and admins of any team see that an update exists.
  - Only the first account may ask for one (decision 0012, M20 point 4).

### What T-099 built, for the API

- **The environment:** `ZILL_UPDATE_DIR=/var/lib/zillsh/update` and `ZILL_REPO_URL`, in both modes' env files and passed by `compose.prod.yml`. Empty or unset means there is no updater: Docker without the installer, or development.
- **The folder** is `root:zillsh 0770`. The API's container joins the `zillsh` group (`group_add`); natively the API runs as `zillsh`.
- **Writing the request:** write `request.json` whole to a temp name in the folder, then rename it. The path unit fires as soon as the name exists. The updater reads only `version`.
- **`status.json`:** one line, fields in this order: `state`, `version`, `from`, `startedAt`, `finishedAt`, `message`.
  - Empty fields are `null`, and `finishedAt` is `null` while running.
  - Times are `YYYY-MM-DDTHH:MM:SSZ`.
  - It stays after an update ends, and the next update replaces it.
- **The running version:** `/health` has none. Use build-info's version (About's), which is the root `package.json`'s.
  - The installed ref, `ZILL_REF`, is in the root-owned env file, not the API's environment.

## Deliverables

1. **The check:**
   - **It runs** at most once a day, and on start after a delay. It lists the repository's `vX.Y.Z` tags and keeps the newest, by SemVer, with when it was checked.
   - **It sends nothing** about the install. It's a plain GET with a generic User-Agent.
   - **It's off** when `ZILL_UPDATE_CHECK=off`, when there's no `ZILL_REPO_URL`, or for a non-HTTP URL.
   - **A failed check** is logged once at warn level, without the URL's credentials if it has any. It keeps the last result.
   - **Memory is enough:** don't add a table.
2. **The endpoints,** under the existing About module, or a small `update` module beside it, in openapi.json:
   - **`GET` the update state** for a logged-in user:
     - the running version
     - the newest release and whether it's newer (`null` while unchecked or off)
     - whether this install can update at all (`ZILL_UPDATE_DIR` exists and is writable)
     - whether this user may press Update (the first account)
     - the updater's last `status.json`, as it is, or `null`
   - **Hide the newest release** from users who are neither owner nor admin of any team.
   - **`POST` an update `{version}`:**
     - 403 unless the first account
     - 409 while `status.json` says `running`, or a `request.json` is already waiting
     - 400 unless `version` is the newest known release and newer than the running one
     - 409 with a clear message when the install can't update (no folder)
     - **On success,** it writes `request.json` atomically (a temp file in the folder, then rename) with exactly the contract's fields, and answers 202.
   - **Pick the paths and names** in the API's existing style. Record them in Notes and `docs/api/README.md` if it lists endpoints.
3. **The docs:** `docs/api/openapi.json` regenerated, and `docs/api/README.md` if it describes modules.
4. **Tests:**
   - unit tests of the tag parsing (a real `info/refs` sample, with peeled tags and non-SemVer tags ignored), the SemVer compare, the first-account rule, and each refusal
   - API e2e for the endpoints against a temp `ZILL_UPDATE_DIR`

## Acceptance criteria

1. **Fast checks:** `tsc`, lint and the API's unit tests pass.
2. **The API e2e** for the new endpoints passes, and the rest of the API e2e still does. Run it once at the end.
3. **openapi.json** has the endpoints, and `pnpm --filter @zill/web api:generate` would pick them up. Don't commit web files; T-101 regenerates.

## Out of scope

- The dashboard (T-101).
- The updater and the installer (T-099).

## Notes
