---
id: T-096
title: An About page, with Zillsh's version, licenses, links and system info
area: platform, api, web
status: in_progress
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
