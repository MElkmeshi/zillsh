---
id: T-099
title: Releases, the installer on the latest release, and the host updater
area: platform
status: in_progress
depends_on: []
---

# T-099: Releases, the installer on the latest release, and the host updater

## Goal

M20's platform part ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M20):

- Zillsh has releases: git tags `vX.Y.Z` with a changelog.
- The installer installs the newest release by default.
- A small root updater on the host updates an install to a release when the API asks it to, through a folder. T-100 and T-101 build the API and the dashboard on top of it.

## Context

- **The design:** [decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M20, points 1, 2 and 5. Read them first. The request and status files in point 5 are the contract with T-100: keep their paths, names and fields exactly.
- **What it replaces:** [decision 0003](../decisions/0003-versions-and-updates.md). Only its SemVer and changelog points stand; no images and no CI.
- **`install.sh` (about 1,570 lines):**
  - `readonly DIR=/opt/zillsh`; `DEFAULT_REPO`; `ref=main` is the default (line 65).
  - `--repo` and `--ref` are parsed in `parse_args`.
  - `fetch_code` clones or fetches the checkout. With Docker, the checkout is root's; without, the `zillsh` user's.
  - Re-running the installer already updates an install in place, keeping its settings (`load_settings`, `plan_changes`).
  - Without Docker: `build_native`, `write_units`, `start_native`. With Docker: `compose()`, on `compose.prod.yml`.
  - `NATIVE_ENV=/etc/zillsh/zillsh.env`, `ZILLSH_HOME=/var/lib/zillsh`.
- **One version:** `scripts/build-info.mjs` and the root `package.json`'s `version` (0.1.0 today), which the apps follow (root AGENTS.md, Platform).
- **`infra/docker/installer-test.sh`:** cases 1 to 21, each in a fresh container. It feeds the installer the current branch's last commit with `--repo /src --ref "$ref"`.
  - Case 1 (Docker) takes about 16 min; case 17 (native) about 5.
  - Read its header before adding cases.

## Deliverables

1. **`CHANGELOG.md`** at the root, in Keep a Changelog's shape:
   - an `## [Unreleased]` section listing what Zillsh does today, grouped by milestone and briefly, from the roadmap
   - how releases are cut, in a short section of the README or `docs/`
2. **`scripts/release.sh X.Y.Z`,** run on the host with git only (it's a git script, not a Zillsh tool). It:
   - refuses an existing tag, a non-SemVer number, a dirty tree, and any branch but `main`
   - sets the root and apps' `package.json` `version`
   - turns `[Unreleased]` into `[X.Y.Z] - <date>`, with a new empty `[Unreleased]` above it
   - commits `Release vX.Y.Z` and creates the annotated tag `vX.Y.Z`
   - never pushes: it prints the push command for the owner
3. **The installer installs the latest release:**
   - **Without `--ref`,** it resolves the newest `vX.Y.Z` tag of the repository (`--repo` or the default) with `git ls-remote --tags --refs`, sorted by version, not by name.
   - **With no tag yet,** it installs `main` and says so in one line.
   - **`--ref`** with a branch or a tag works as today.
   - **It runs the release's own installer.** After fetching the release, if the release's `install.sh` differs from the running one, it runs that one with the same arguments plus the resolved `--ref`. A guard keeps this from looping.
   - **The checkout records its ref,** so the updater and `--help` can say what is installed: the tag or branch name, in a file under `ZILLSH_HOME` or the env file.
   - **`--help`** and the README's Install section say all this.
4. **The host updater:**
   - **The script** is installed by the installer as `/usr/local/lib/zillsh/update`. It reads `/var/lib/zillsh/update/request.json` and acts as decision 0012 point 5 says:
     - **It validates the version** and deletes the request first.
     - **It writes `status.json`** with `state` `running`, then `succeeded` or `failed`, and a one-line `message`.
     - **It backs up Zillsh's database** with `pg_dump` to `/var/lib/zillsh/backups/zillsh-<from>-<time>.dump`. Use the right database in each mode, including `--database-url`'s.
     - **It runs the installer** non-interactively with the install's saved settings and `--ref vX.Y.Z`, logging to the installer's log.
     - **It checks health** afterwards (`/health` on the API).
     - **A failed build leaves the running version running.**
       - With Docker: build the images before `up -d`.
       - Without Docker: build where the running copy isn't harmed, or go back to the previous checkout and rebuild it, before restarting anything.
       - Say in Notes which way you took and why.
     - **A failure after migrations** writes `failed`, with the backup's file name in `message`.
   - **The units:** `zillsh-update.path` (`PathExists=/var/lib/zillsh/update/request.json`) and `zillsh-update.service` (`Type=oneshot`, root), installed and enabled in both modes.
   - **The folder:** `/var/lib/zillsh/update/` is writable by the API and by nobody else but root.
     - With Docker: bind-mounted into the API's container at the same path, in `compose.prod.yml`.
     - Without Docker: owned by root, group `zillsh`, mode 0770; the API runs as `zillsh`.
     - Its files never hold a secret.
   - **The API's environment:** the API learns where to look and what it runs from two settings in both modes: `ZILL_UPDATE_DIR=/var/lib/zillsh/update`, and `ZILL_REPO_URL`, the install's repository. Add them to the env file the installer writes, and pass them in `compose.prod.yml`.
5. **The installer test gets new cases.** Each builds a local bare repository with two tags, made from the current branch with different `package.json` versions:
   - **Fresh install:** without `--ref`, the installer picks the newer tag, and the recorded ref says so. With no tags, it installs `main`.
   - **Update with Docker:** install the older tag; write a `request.json` for the newer one; the path unit fires; `status.json` ends `succeeded`; `/health` and the About data report the new version; and a backup dump exists.
   - **Update without Docker:** the same.
   - **A rejected request:** a version that isn't a tag, an older version, or junk ends `failed` with a clear message and changes nothing.
   - **A failed build** (make the newer tag's build fail) ends `failed` with the old version still answering.
   - Reuse what the script already has. Keep the cases as few as covers this.
6. **shellcheck** stays clean (case 9).

## Acceptance criteria

1. **shellcheck:** case 9 passes.
2. **The new cases and cases 1 and 17 pass,** run once at the end. Record each case's time in Notes.
3. **`scripts/release.sh`, in a scratch clone,** makes the commit and tag on `main` and refuses the cases listed in deliverable 2. Show its output in Notes.
4. **The request and status formats** match decision 0012 point 5 exactly. T-100 reads them.

## Out of scope

- The API and the dashboard (T-100, T-101).
- Cutting a real release or pushing a tag: the owner does that.
- CI and prebuilt images.

## Notes
