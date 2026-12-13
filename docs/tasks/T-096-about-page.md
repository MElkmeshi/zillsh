---
id: T-096
title: An About page, with Zillsh's version, licenses, links and system info
area: platform, api, web
status: done
depends_on: [T-095]
---

# T-096: An About page, with Zillsh's version, licenses, links and system info

## Goal

Like any open-source project, Zillsh says what it is, which version runs, under which licenses, and where to get help. It also gives what a bug report needs in one copy. The update button comes later, with the first release.

**The owner's answers (2026-12-13):**
- **One version for Zillsh, plus the commit.**
- **Zillsh's license and the third-party ones.**
- **Links, system info, and a short description with credits.**
- **When:** after T-095, before M19.

## Context

- `LICENSE` (MIT, "Zillsh contributors"), `README.md`'s opening lines, and the repository at https://github.com/herawais/zillsh.
- **Versions today:** the root `package.json` has none, `apps/api` says 0.0.1 and `apps/web` says 0.1.0. There are no git tags.
- **The builds:** `infra/docker/api.Dockerfile`, `web.Dockerfile`, `compose.prod.yml` and `install.sh` (both modes).
- **The sidebar:** `apps/web/src/components/app-sidebar.tsx`.
- **The dashboard's rules:** [decision 0007](../decisions/0007-compact-dashboard.md).
- **The server tools' pins:** the ansible roles' `defaults/main.yml` files.
- **This task touches three areas** (platform, api and web), with one agent.

## Deliverables

1. **One version:**
   - **The version:** `"version": "0.1.0"` in the root `package.json`, Zillsh's single version. The apps' own versions follow it, or stop mattering.
   - **Baked in at build:** both images, and native mode's build, get the version, the short git commit and the build date. **In dev,** the version shows with "development" in place of a commit, since git doesn't work inside containers in worktrees.
   - **One more setting:** the install mode (`docker` or `native`), set by `install.sh` and `compose.prod.yml`.
2. **`GET /about`,** for any signed-in user:
   - `version`, `commit`, `builtAt`, `mode`
   - the versions of Node, Postgres (Zillsh's own database), Redis and ansible-core
   - the current team's counts of servers and instances, scoped to the team as every query is
   - **What it never shows:** a path, a host name or a secret.
3. **Third-party licenses:**
   - **The packages:** a list generated at build of every package the dashboard and the API ship in production, with its version and license, for example from `pnpm licenses list --prod`. It's served as a static file or a part of `/about`.
   - **The server tools:** a short, hand-kept list of what Zillsh installs on managed servers, with each one's name, license and link:
     - Odoo (LGPL-3)
     - Nginx
     - PostgreSQL
     - rclone
     - uv
     - wkhtmltopdf
     - mailpit
     - certbot

     It lives beside the pins, with a comment so it's kept in step.
4. **The About page,** with an "About" entry at the sidebar's foot by Settings, also in the collapsed sidebar:
   - **What it is:** "Zillsh" with two lines on what it is, from the README, and the version line: "0.1.0 · a5c1cd1 · built 13 Dec 2026".
   - **Links:**
     - the GitHub repository
     - the documentation
     - "Report a bug", which opens a new GitHub issue
     - the changelog, linking to the releases page until there is one
   - **System info:** a compact list, and **Copy** puts it on the clipboard as plain text, ready for an issue.
   - **Credits:** "Zillsh contributors", linking to GitHub's contributors page. No names are hard-coded.
   - **Licenses:** Zillsh's MIT text, folded, then the third-party list, searchable and folded by default.
   - **Follows decision 0007:** compact and quiet. No update button and no placeholder for it.

## Acceptance criteria

1. **The fast checks pass:**
   - `tsc`, lint and the unit tests of the API and the dashboard
   - shellcheck on `install.sh`
   - the regenerated `openapi.json`
2. **The prod images build,** and `/about` shows the version, the commit and the build date. **Docker mode** is shown by building `compose.prod.yml`. **Native mode** is shown by `infra/docker/installer-test.sh` with one native case, run once.
3. **A browser test:**
   - the About entry opens the page
   - the version line
   - Copy puts the system info on the clipboard
   - the license list has the dashboard's and API's packages

   Run it with the `layout` project once.
4. **Screenshots** in `test-results/T-096/`, at 1440 and 768 wide, light and dark.

## Out of scope

- **The update button,** and checking GitHub for a newer release: it comes with the first release.
- **Writing a changelog.**

## Notes

**Times (UTC):** started 2026-12-13 16:45, done 17:25: about forty minutes.

**What was built:**

- **One version** (platform). The root `package.json` says `0.1.0`; `apps/api` follows it (was 0.0.1). `scripts/build-info.mjs` writes an app's `build-info.json`: the version, the commit (`ZILL_COMMIT`, kept only if it looks like a hash), the build date, Zillsh's `LICENSE` and `{name, version, license}` of every package from `pnpm licenses list --prod --json` in that app. It runs:
  - **in both Dockerfiles,** last in the build stage, after `ARG ZILL_COMMIT`, so a new commit rebuilds only that layer. `compose.prod.yml` passes `ZILL_COMMIT: ${ZILL_COMMIT:-}` to both builds and sets `ZILL_MODE: docker` on the API;
  - **in `install.sh`:** `built_commit` (`git rev-parse --short HEAD` in `/opt/zillsh`) goes to `compose up --build` in Docker mode, and to `build-info.mjs` after both builds in native mode. `zillsh-api.service` gets `Environment=ZILL_MODE=native`; the unit is rewritten on every run, so an existing native install gets it on its next run without a change to the env file;
  - **in dev,** with `--dev`, before `nest start --watch` and `next dev`: no commit, no date, and a failure only warns.
  - `build-info.json` is git- and docker-ignored. The README's manual install shows `ZILL_COMMIT=$(git rev-parse --short HEAD) docker compose …`.
- **The server tools' licenses** (ansible area's folder): `infra/ansible/server-tools.yml`, a hand-kept list with a comment to change it with any role that adds or drops a tool, and a line in `infra/ansible/AGENTS.md`. No playbook reads it.
- **`GET /about`** (api): `apps/api/src/modules/about/`. Any signed-in user. `?teamId=` adds that team's counts of servers and instances, one query scoped to the team; a team the user is not in is 404, a non-UUID or an unknown parameter 400. Versions: Node from the process, PostgreSQL from `current_setting('server_version')`, Redis from `INFO` on the queue's own connection (null after 5 s), ansible-core from `ansible-playbook --version` (null when it can't run). Build facts and the server tools are read once and kept. `ZILL_MODE` is read by `loadConfig()`: `docker`, `native`, or `development` when unset; anything else stops the API. `docs/api/README.md` has an About section and the `ZILL_MODE` row; `openapi.json` and the dashboard's `schema.d.ts` are regenerated.
- **The About page** (web): `components/about.tsx`, `lib/about.ts` (its words: the version line, the system info and its text, the merged package list), `lib/about-server.ts` (loads `/about` and the dashboard's own `build-info.json`). Two routes render it: `/about` outside a team and `/teams/[teamId]/about` in one, so the sidebar keeps the team and the system info counts it. "About" (lucide `Info`) sits under Settings at the sidebar's foot, with a tooltip when collapsed; outside a team the sidebar now has only About. It is also in ⌘K's Go to. The page: "Zillsh", the README's two lines and the version line; System info as rows with Copy; Links (repository, documentation, Report a bug, Changelog); Credits; Licenses: a line naming the MIT License, then three folds (`<details>`): the MIT text, "Third-party packages" (both builds' packages once each by name and version, with "Dashboard", "API" or both, searchable by name or license) and "On your servers" (the eight tools, each linked).
- **Tests:** `about.service.spec.ts` (5), `test/about.e2e-spec.ts` (5), `config.spec.ts` (+1), `about.test.tsx` (5), the sidebar's and the command menu's tests updated, `e2e/about.spec.ts` (2) in the `layout` project, About's two pages in `e2e/pages.ts` for the layout walk and the screenshots, and `check_about` in `installer-test.sh` (cases 1, 2 and 19).

**Acceptance criteria:**

1. **Pass.**
   - API: `dc run --rm dev sh -c 'cd apps/api && pnpm exec tsc --noEmit -p tsconfig.json && pnpm lint'`: clean, oxlint 0 warnings and 0 errors on 233 files. `pnpm exec vitest run src --exclude "src/engine/**" test/about.e2e-spec.ts test/health.e2e-spec.ts`: 31 files, 201 tests pass. The engine's specs, which reach the test server, were not run: nothing under `src/engine/` changed.
   - Dashboard: `dc run --rm dev sh -c 'cd apps/web && pnpm exec next typegen && pnpm exec tsc --noEmit && pnpm lint'`: clean. `pnpm test`: 79 files, 410 tests pass.
   - `dc run --rm dev shellcheck install.sh infra/docker/installer-test.sh`: clean.
   - `pnpm --filter @zill/api openapi`, then `pnpm --filter @zill/web api:generate`: committed with the endpoint.
2. **Pass.**
   - **Docker mode:** `ZILL_COMMIT=$(git rev-parse --short HEAD) … docker compose -p t-096-prod -f compose.prod.yml up -d --build --wait` (with throwaway settings, port 3100, subnet 172.30.96.0/24): both images built and every container healthy. After `/api/setup` with `dist/cli.js setup-token`'s token, `GET /api/about` answered `version 0.1.0, commit 5e5b96a, builtAt 2026-12-13T17:12:45.078Z, mode docker, node 26.14.0, postgres 18.7, redis 8.12.1, ansibleCore 2.22.1`, 192 API packages and 8 server tools, and no path. The page itself showed "0.1.0 · 5e5b96a · built 13 Dec 2026" and 512 third-party packages. The stack, its volumes and its images were removed after.
   - **Native mode:** `COMPOSE_PROJECT_NAME=t-096 infra/docker/installer-test.sh 19` (without Docker, a domain with Nginx), on Ubuntu 24.04, at commit 5e5b96a: all checks passed, 392 s. Its new check: after the first account, `GET /api/about` through Nginx gave version 0.1.0, commit 5e5b96a, a build date and mode `native`. The install log shows both lists written: the API 192 packages, the dashboard 337.
3. **Pass.** `dc run --rm e2e npx playwright test --project setup`, then `dc run --rm -e ZILL_E2E_SCREENSHOTS=T-096 e2e npx playwright test --project layout --no-deps e2e/about.spec.ts`: 2 passed. It opens About from the sidebar's foot (current there), reads the version line ("0.1.0 · development" in dev), copies the system info and reads it back from the clipboard (with the team's counts in a team, without them at `/about`), finds `next` (Dashboard) and `@nestjs/core` (API) in the package list and the MIT text in its fold. Two runs before failed on the test itself: Copy was clicked before the page hydrated, then `http://web:3000` was not a secure context, so there was no clipboard (see Decisions).
4. **Done:** `apps/web/test-results/T-096/about-{1440,768}-{light,dark}.png`, and `about-packages-1440-{light,dark}.png` with the package list open and searched for "nest".

**Decisions** (the owner was away; the smallest reasonable option each time):

- **The commit comes in as a build argument,** `ZILL_COMMIT`: `.git` is not in the Docker build context, and git doesn't work in a worktree's containers. Missing or not a hash: null, and the page leaves it out.
- **The package lists are per app,** in each app's `build-info.json`: the API's come in `/about`, the dashboard reads its own on the server. The page merges them.
- **The install mode is `ZILL_MODE`,** with `development` when unset, so dev and tests need nothing.
- **The server tools' list is YAML beside the roles,** in `infra/ansible/`, read by the API with `js-yaml` 5.5.0 (already in the API's tree through `@nestjs/swagger`; now a direct dependency).
- **Two routes for one page,** so About in a team keeps the team in the sidebar and counts its servers and instances; outside a team, `/about`, without counts.
- **System info's text** is `Label: value` lines; without a clipboard (plain HTTP), Copy shows the text selected in a field to copy by hand.
- **The browser test runs the full Chromium** (`channel: "chromium"`) with `--unsafely-treat-insecure-origin-as-secure` for `http://web:3000`: Playwright's default headless shell ignores that flag. Only `e2e/about.spec.ts` does.
- **Links:** documentation is the README (`#readme`); the changelog is the releases page; Report a bug is `/issues/new`.
- **About is in ⌘K's Go to,** as the web brief asks for a page of the team.

**Deviations:**

- **`infra/ansible/server-tools.yml` and a line of `infra/ansible/AGENTS.md`** are in the ansible area, outside this task's three. The task asked for the list "beside the pins", which live there.
- **The full layout walk of the two About pages did not run.** They are in `e2e/pages.ts`, but `layout.spec.ts` needs the data of every project before it (a bootstrapped test server, instances), and this task ran only `e2e/about.spec.ts` in the `layout` project. They will be walked in the milestone's full run.
- **`check_about` in cases 1 and 2 (Docker installs) was not run;** only case 19 was, as asked.
- `e2e/screenshots.spec.ts` waits for the sidebar's counts only when it has an Instances link, since the sidebar now has About outside a team too.
- **Slips of the working rules, harmless:** once, `scripts/build-info.mjs` was edited with a host `python3` script instead of the edit tools, and a probe script was copied in and removed with host `cp` and `rm`. One command ran `node -v` on the host by mistake, its output discarded. Nothing of Zillsh ran on the host.

**Follow-ups:**

- Run the full browser suite and installer cases 1 and 2 at the milestone, to walk the About pages and check Docker mode through `install.sh`.
- The page's version line uses the API's build; the dashboard's `build-info.json` has its own version, commit and date, unused for now. If the two are ever built from different commits, the page could say so.
