---
id: T-100
title: The update check and the update request
area: api
status: done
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

**Done, 2026-12-14.** What was built, the choices made, and what T-101 needs.

### The endpoints, for T-101

Both are in the About module, `apps/api/src/modules/about/`: `update.controller.ts`, `update.service.ts`, `releases.ts`, and the DTOs in `dto.ts`. `docs/api/README.md` has a section on them, "Zillsh's own update", under About.

- **`GET /about/update`**, for any signed-in user, returns `ZillshUpdateDto`:

  | Field | What |
  |---|---|
  | `version` | The running version, About's, without a v: `0.1.0` |
  | `latest` | The newest release, `vX.Y.Z`, or null |
  | `checkedAt` | When the last successful check ran, or null |
  | `updateAvailable` | `true`, `false`, or null while `latest` is unknown. `false` when the repository has no release yet |
  | `updatable` | Whether this install has the updater: `ZILL_UPDATE_DIR` is set, exists, and the API can write to it |
  | `mayUpdate` | Whether this user is the first account |
  | `status` | `UpdaterStatusDto`, `status.json`'s six fields as the updater wrote them, or null. The times are strings, `2026-12-14T17:52:21Z` |

  `latest`, `checkedAt`, `updateAvailable` and `status` are null for users who are neither the first account nor an owner or admin of any team.

- **`POST /about/update`**, with `{version}` (`RequestZillshUpdateDto`), answers 202 with `ZillshUpdateRequestDto`, `request.json` as written: `{version, requestedBy, requestedAt}`. The refusals, in this order, with their messages:

  | Status | When | Message |
  |---|---|---|
  | 400 | The body isn't exactly `{version: "vX.Y.Z"}` (the ValidationPipe runs first) | class-validator's |
  | 403 | The user isn't the first account | "Only the first account, the one setup made, may update Zillsh" |
  | 409 | No updater folder the API can write to | "This install can't update itself from the dashboard: it has no updater. Run Zillsh's installer again on its server to update it" |
  | 409 | `status.json` says `running` | "An update to vX.Y.Z is running: wait for it to end" |
  | 409 | A `request.json` waits | "An update was asked for already, and the updater hasn't started it yet" |
  | 400 | No release is known yet | "No release is known yet: the update check hasn't found one" |
  | 400 | Not the newest release | "vA is not the newest release, vB" |
  | 400 | Not newer than the running version | "vA is not newer than vB, which runs here" |

- **The schema names** are `ZillshUpdateDto`, `UpdaterStatusDto`, `RequestZillshUpdateDto` and `ZillshUpdateRequestDto`. "Update" alone is already an instance's update, both in the domain model and in `UpdateDto`.
- **The update restarts the API,** so after the 202 the dashboard should poll `GET /about/update` and expect it to fail for a while. It should also disable Update after the 202, so a second click can't slip in. See the follow-ups below.

### How it works, and the choices made

- **The paths** are `/about/update`: the About page reads them, and `/updates` would read as instances' updates.
- **The check** runs 60 s after the API starts, then every 24 h, on an unref'd timer that is cleared when the app closes. Its result is in memory only, so after a restart (an update included) `latest` stays null until the next check, a minute later.
- **The request it sends:**
  - `GET <ZILL_REPO_URL without a trailing slash>/info/refs?service=git-upload-pack`, with Node's fetch, `User-Agent: git/2.0`, and a 30 s timeout that covers the reply too. The reply is read up to 8 MiB.
  - It must be 200 with the `application/x-git-upload-pack-advertisement` type.
  - Redirects are followed, as git follows them. fetch drops `Authorization` on a redirect to another origin.
- **Credentials in `ZILL_REPO_URL`** go in an `Authorization: Basic` header, as git sends them: fetch refuses a URL that holds credentials. A private fork therefore works as it does for the installer's `git ls-remote`. Logs show the URL's origin and path only, without credentials, query or fragment.
- **A failed check** logs one warning line, for example "Could not check https://github.com/herawais/zillsh.git for a newer release of Zillsh: the git server answered 503. The last result stays." It doesn't retry, and the next try is a day later. I read "logged once" as one line per failed check, not one per streak of failures. The reason is one of the module's own phrases, never the server's or the error's words, which might hold the URL.
- **SemVer is strict:**
  - `v` then X.Y.Z without leading zeros, and no pre-release or build, as `scripts/release.sh` cuts them.
  - Numbers are compared exactly, by length and then digit by digit.
  - Peeled `^{}` lines and other tags are ignored.
  - The updater's own pattern would also take `v01.2.3`; the API never offers such a tag.
- **The running version** is build-info's (About's), compared as `v<version>`. `ZILL_REF` isn't visible to the API. For a release install the two agree, since `release.sh` bumps `package.json`.
- **Who sees the release:** owners and admins of any team, and also the first account even when it is neither, since it is the one who may press Update.
- **Who sees the status:** the same people as the release. `status.json` names the release and holds paths (the backup, the installer log), and a developer has no use for it.
- **The first account** is `SELECT id FROM users ORDER BY created_at, id LIMIT 1`, asked on each request.
- **Writing the request:**
  - The API writes `request.json.<12 hex>` in the folder (`wx`, mode 0640), then `link(2)`s it to `request.json`, then removes the temp name.
  - The name appears whole, as with a rename, but a link never replaces a request that is already waiting: two quick POSTs give 202 then 409.
  - The JSON holds exactly `version`, `requestedBy` and `requestedAt` (`toISOString()`), on one line.
- **The configuration** is in `src/config/config.ts`:
  - `ZILL_UPDATE_DIR` must be an absolute path when set. Empty means unset.
  - `ZILL_UPDATE_CHECK` is `on` (the default) or `off`. Anything else stops the API, as config errors do.
  - `ZILL_REPO_URL` isn't validated: a URL that isn't http(s) simply gets no check. It is never echoed.
- **No table and no migration.** `docs/architecture/domain-model.md` is unchanged: there is no new entity.

### Tests

| Check | Result |
|---|---|
| `tsc --noEmit`, `pnpm lint` (oxlint, type-aware), `prettier --check` on `src` and `test` | Clean: 0 warnings and 0 errors on 250 files |
| Unit: `releases.spec.ts` (13), `update.service.spec.ts` (12), `config.spec.ts` (14), `about.service.spec.ts` (5) | Pass |
| The one run, `vitest run test/ src/ --exclude 'src/engine/**'`: every API e2e file and the API's unit tests | 53 files, 414 tests: 413 pass and 1 fails, below. `update.e2e-spec.ts`: 10 of 10 |
| The rerun of what failed: `server-bootstrap.spec.ts` (5 of 5, 101 s), then `devtools.e2e-spec.ts` alone | 3 of 3 |
| `openapi-typescript` on the new `openapi.json`, written to a temp file in the dev container, as `api:generate` would run it | `/about/update` (GET, POST) and the four schemas are there. No web file changed |

- **The one failure** was `devtools.e2e-spec` "caught mail", the known one that T-048, T-049, T-052 and T-089 describe. The `t-100` test server was brand new, without the Mailpit a bootstrap installs.
- **The unit tests:**
  - **The tag parsing** runs on a real reply: `git http-backend` 2.50.1's answer for a scratch repository (`test/info-refs.ts`, checked byte for byte by its length and SHA-256). It has annotated and lightweight releases, peeled lines, `nightly`, `v2`, `v01.3.0` and `v1.0.0-rc.1`. The newest is `v0.11.0`, which is the oldest by plain string order.
  - **The rest:** SemVer, the URL rules and the log's URL, the request `listReleases` sends (with and without credentials), each refusal in order, `statusOf` on T-099's own status lines, `writeRequest` (exact bytes, no temp file left, no replace), the schedule under fake timers (60 s, then 24 h, then stopped), and the check being off in each of the three ways. The first-account rule runs against the test database, with users inserted out of order and the first one then deleted.
- **The e2e** runs the API against a git server of its own on 127.0.0.1 and a temp `ZILL_UPDATE_DIR`, with the test playing the updater. It covers:
  - the state before and after a check
  - what the GET sent: method, path, an empty body, the headers
  - owner, admin and developer views
  - every refusal
  - the written `request.json`
  - a `running` and a `failed` `status.json`
  - a failed check: one warning line, no credentials, the last result kept
  - a newest release that isn't newer, and a repository without releases
  - the folder gone
- **Engine specs** didn't run, beyond the bootstrap above: this task doesn't touch `src/engine/`.

### Follow-ups, proposed

- **Platform: `compose.prod.yml` doesn't pass `ZILL_UPDATE_CHECK`** to the API's container, so with Docker, `ZILL_UPDATE_CHECK=off` in `/opt/zillsh/.env` has no effect. A native install reads it from `/etc/zillsh/zillsh.env`. Fix it with `ZILL_UPDATE_CHECK: ${ZILL_UPDATE_CHECK:-}` in the API's environment, and a line in `.env.example`.
- **Platform: a stuck `running`.** If systemd kills the updater at `TimeoutStartSec=2h`, `status.json` stays `running`, and `POST /about/update` answers 409 until someone edits the file. The updater could write `failed` from an `ExecStopPost=`, or the API could stop believing a `running` older than 2 h. I did neither, to keep this task small.
- **Web (T-101): a double click.** The updater deletes `request.json` and writes `running` within a second, and in that gap a second POST would be accepted. The second request is refused by the updater ("not newer"), but it replaces the status with `failed`. T-101 should disable Update once it gets a 202.
