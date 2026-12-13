---
id: T-095
title: Local mirrors for the test server's downloads
area: platform, ansible, engine
status: in_progress
depends_on: [T-090]
---

# T-095: Local mirrors for the test server's downloads

## Goal

Deploys and bootstraps on the dev test server stop downloading the same things from the internet on every run. They take less time, and slow nights stop causing timeouts and reruns. This is the owner's idea of 2026-12-13: "run a local git server and clone Odoo from there".

**What a fresh test server downloads today, on every run:**
- **Odoo's code:** a depth-1 clone of `https://github.com/odoo/odoo.git` (`odoo_source` role).
- **Ubuntu packages** from Ubuntu's mirrors.
- **Python packages** from PyPI, through uv.
- **Four release files from GitHub,** each pinned by checksum:
  - uv
  - wkhtmltopdf, which once timed out
  - mailpit
  - rclone

  The roles `uv`, `odoo_deps`, `mailcatcher` and `backup` fetch them.

## Context

- Root AGENTS.md: the Platform section, and Docker Compose only.
- `compose.dev.yml` and `infra/docker/testserver.Dockerfile`.
- `infra/ansible/roles/odoo_source/`, `uv/`, `odoo_deps/`, `mailcatcher/` and `backup/`.
- `docs/architecture/playbook-contract.md`.
- `apps/api/src/engine/engine.config.ts`: the engine's environment.
- **This task touches three areas** (platform, ansible and engine), with one agent, as T-089 did with two.

## Deliverables

1. **A dev-only mirror service in `compose.dev.yml`.** It's never in `compose.prod.yml`. It caches all four kinds of download:
   - **Odoo's code:** a git mirror of the Odoo versions the tests use. It's refreshed from GitHub when it's older than a day, and otherwise served locally over the Compose network.
   - **Ubuntu packages:** an apt cache, such as apt-cacher-ng with a pinned version. The test server's image points apt at it.
   - **Python packages:** a PyPI cache, with a pinned version. The test server's image points uv and pip at it, in system-wide config, so no instance setting changes.
   - **The four release files:** fetched once and then served locally. **The checksums are still checked** by the roles, as today.
2. **The cache outlives `down -v`, and is shared by every checkout and worktree.** Agents work in fresh worktrees, so a cache inside the checkout would start empty for every task. Use a host folder, by default `~/.cache/zillsh-dev`, with a variable in `.env.example` to change it.
   - **Nothing is installed on the host.**
   - **One stack at a time** is the normal case. Note what happens if two stacks fill the cache at once.
3. **Two optional settings, unset in production:**
   - **`ZILL_ODOO_SOURCE_URL`:** where Odoo's code is cloned from. The engine passes it as a new playbook variable, `zill_odoo_repo`, which the `odoo_source` role uses in place of GitHub when set. Operators may use it for a mirror of their own.
   - **`ZILL_RELEASE_MIRROR`:** a base URL that replaces `https://github.com` in the four release URLs. The engine passes it as `zill_release_mirror`, and the checksums stay as they are.
   - **Both are set in `compose.dev.yml`** for `api` and `dev`, pointing at the mirror service.
   - **Their documentation:** `engine.config.ts` validates them, and the playbook contract describes them.
4. **When the mirror is down or empty, the run still works:** the first run fills the cache from the internet. A cache that can't reach the internet fails plainly, never with a wrong file.

## Acceptance criteria

1. **The fast checks pass:** `ansible-lint`, and `tsc`, lint and the unit tests of the engine's config.
2. **Measured, each spec twice on a fresh test server,** on 24.04, with the times of both runs in the Notes:
   - **`server-bootstrap.spec.ts`:** once with an empty cache, then once with a full one.
   - **`instance-jobs.spec.ts`:** once with an empty cache, then once with a full one.
   - The second runs must be clearly faster. Name each step's time where the log shows it.
3. **`compose.prod.yml`, `install.sh` and a production run are unchanged:** with neither setting, the playbooks fetch from GitHub as today. Show it with a bootstrap with both settings unset.
4. **The installer test isn't needed:** production files don't change.

## Out of scope

- A cache for the dashboard's or API's own npm packages (pnpm's store already does that).
- CI (open decision 13).

## Notes
