---
id: T-099
title: Releases, the installer on the latest release, and the host updater
area: platform
status: done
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

**Done, 2026-12-14.** What was built, the choices made, and what T-100 needs.

### How it works

- **The release lookup** happens early in `main`, after the refusals that need no network: `parse_args`, `check_host`, the mode refusals, and a first run's `--database-url` login. Without `--ref`, `git ls-remote --tags --refs` lists the tags, and `sort -V` picks the newest `vX.Y.Z`. With no tag yet, it says "<repo> has no release yet: installing main."
- **The hand-off to the release's own installer.** The installer shallow-clones the ref into a root temp folder and takes its `install.sh`.
  - When that file differs from the running script, the installer runs it with the same arguments plus `--ref`, with `ZILLSH_RELEASE_INSTALLER=<ref>` set as the loop guard, and exits with its status.
  - Under `curl | bash` the running script can't be compared, so it always hands off once.
  - Questions are asked only after the hand-off, so only once.
- **Later runs take the repository from `ZILL_REPO_URL`** in the root-owned env file. They no longer take it from the checkout's `origin`, which without Docker is `zillsh`'s. An install made before this task falls back to that origin.
- **The recorded ref** is `ZILL_REF` in the env file: `/opt/zillsh/.env`, or `/etc/zillsh/zillsh.env` without Docker. It's root's, not a file in `zillsh`'s home, which `zillsh` could change.
  - It's written at go-live, just before the new code starts.
  - The updater reads it as the running version, and as the marker that migrations may have run.
  - `--help` prints "Installed here: <ref>".
- **A failed build leaves the running version running:**
  - **With Docker:** `compose build` runs first and `up -d --wait` only after it. A failed build checks `/opt/zillsh` back out at the commit that was running.
  - **Without Docker:** a later run clones into `/opt/zillsh.new` as `zillsh` and builds there. `pnpm` and the Next/Nest builds are relocatable; the Dockerfiles already build in one folder and run from another.
    - Once built: `/opt/zillsh` moves to `/opt/zillsh.old`, the new folder moves into its place, the units restart, and `.old` is deleted.
    - A failed build deletes `/opt/zillsh.new` and never touches the units.
    - I chose this over "go back and rebuild": nothing that runs is touched until a build has succeeded, and nothing needs rebuilding.
- **The updater** is `/usr/local/lib/zillsh/update`: a copy of the installed release's `install.sh`, which runs its updater branch when it is started from that path. Every run of the installer reinstalls it, along with the units.
  - It reuses the installer's own functions. To update, it runs `main --yes --ref vX.Y.Z`, which hands off to that release's installer fetched into a root temp clone. So root never runs code from the `zillsh`-owned checkout.
  - `zillsh-update.service`: `Type=oneshot`, as root, `TimeoutStartSec=2h`, with no `[Install]` section, so it's static.
  - `zillsh-update.path`: `PathExists=/var/lib/zillsh/update/request.json`. It's enabled and active in both modes.
- **The update folder** is `/var/lib/zillsh/update`, `root:zillsh 0770`, in both modes:
  - **With Docker:** the installer makes a system group `zillsh` on the host. The API's container gets the folder bind-mounted at the same path, and joins that group through `group_add: ${ZILL_UPDATE_GID}`.
  - **Without Docker:** the API runs as `zillsh`.
  - **Backups** go to `/var/lib/zillsh/backups`, `root:root 0700`.
  - **Without Docker, `zillsh`'s home `/var/lib/zillsh`** is now `root:zillsh 1770`; it was `zillsh 0750`. With the sticky bit, `zillsh` can't rename or replace root's `update` and `backups`. The installer remakes either one when it isn't a real directory of root's, without following links.
- **What the updater trusts:**
  - It works inside the folder by name, after checking that the folder is `0 zillsh 770`.
  - It reads at most 4 KiB of the request, with a 5 s timeout so a FIFO can't block it, then deletes the request before doing anything else.
  - It takes only `"version": "vX.Y.Z"` from the request, by pattern. That version must be newer than the running one (`sort -V`) and be a tag of `ZILL_REPO_URL`, checked with `git ls-remote` under a 120 s timeout.
  - It never takes a path, command or URL from the request.
  - `status.json` is written to a temp name and renamed over the old one. Its messages hold no secret, no request text and no repository URL, since a URL could carry credentials.
  - A failure it reports exits 0, so systemd's start limit never blocks the path unit.
  - `installer --yes --ref` gets its output appended to `/var/log/zillsh-install.log`. Each status line also goes to the journal and that log.
- **The backup** goes to `/var/lib/zillsh/backups/zillsh-<from>-<UTC yyyymmddThhmmssZ>.dump`, as `pg_dump -Fc`:
  - **With Docker:** `compose exec -T postgres pg_dump -U zill -d zill -Fc`.
  - **The installer's cluster:** `runuser -u postgres -- pg_dump --cluster 18/zillsh -Fc zill`.
  - **`--database-url`:** PGDG's `postgresql-client-18`, which own-database installs now get, with the URL turned into `PG*` variables by `python3 -I` and never put on a command line.
  - A failed dump leaves no file, and the update stops with "nothing was changed".
- **Health:** after the installer exits 0, the updater checks `http://127.0.0.1:3000/api/health`, which the dashboard forwards to the API's `/health`. It gets 30 tries.
- **Outcomes:**
  - **Success:** `succeeded`, naming the backup.
  - **`ZILL_REF` already moved to the new version** (after go-live, so migrations may have run): `failed`, with "…To go back, restore /var/lib/zillsh/backups/<file> and install <from>…".
  - **Otherwise:** `failed`, with "…failed before anything changed: <from> still runs…".
- **I also changed:**
  - `--ref` and `--repo` refuse an empty value or a flag as their value.
  - The pnpm version read from `package.json` is checked against `X.Y.Z` before root's `npm` installs it.
- **`scripts/release.sh`** also refuses a version that doesn't come after the latest `vX.Y.Z` tag, and an empty `[Unreleased]` section.
- **Case 9** now shellchecks `scripts/release.sh` too.
- **Case 18 now expects PGDG's `postgresql-client-18`** and still no PostgreSQL server or cluster.

### The files, as built (decision 0012 point 5)

- **`request.json`**, which the API writes: `{"version": "vX.Y.Z", "requestedBy": "<user id>", "requestedAt": "<ISO time>"}`. The updater reads only `version`.
- **`status.json`**, which the updater writes: one line, fields in this order, `null` when empty, `finishedAt` `null` while `running`, times as `YYYY-MM-DDTHH:MM:SSZ`. From case 22:

  ```json
  {"state":"failed","version":null,"from":"v0.10.0","startedAt":"2026-12-14T17:51:43Z","finishedAt":"2026-12-14T17:51:43Z","message":"The request names no version of the form vX.Y.Z. Nothing was changed."}
  {"state":"failed","version":"v9.9.9","from":"v0.10.0","startedAt":"2026-12-14T17:51:43Z","finishedAt":"2026-12-14T17:51:43Z","message":"v9.9.9 is not a release of Zillsh's repository. Nothing was changed."}
  {"state":"failed","version":"v0.9.0","from":"v0.10.0","startedAt":"2026-12-14T17:51:43Z","finishedAt":"2026-12-14T17:51:43Z","message":"v0.9.0 is not newer than v0.10.0, which runs here. Nothing was changed."}
  {"state":"failed","version":"v0.11.0","from":"v0.10.0","startedAt":"2026-12-14T17:51:44Z","finishedAt":"2026-12-14T17:52:19Z","message":"The update to v0.11.0 failed before anything changed: v0.10.0 still runs. The details are in /var/log/zillsh-install.log."}
  {"state":"succeeded","version":"v0.12.0","from":"v0.10.0","startedAt":"2026-12-14T17:52:21Z","finishedAt":"2026-12-14T17:54:03Z","message":"Updated from v0.10.0 to v0.12.0. Zillsh's database as it was is in /var/lib/zillsh/backups/zillsh-v0.10.0-20261214T175221Z.dump."}
  ```

  Other messages: "Checking vX.Y.Z." and "Backing up…" / "Updating from A to B…" while `running`; "Zillsh's installation here is incomplete…"; "Could not reach Zillsh's repository to check vX.Y.Z…"; "Could not back up Zillsh's database, so nothing was changed…".

### For T-100

- **Environment:** `ZILL_UPDATE_DIR` (`/var/lib/zillsh/update`; empty or unset means no updater, as with Docker without the installer, or in development) and `ZILL_REPO_URL`. Both are in the env file and passed by `compose.prod.yml`. `ZILL_UPDATE_GID` is only for compose's `group_add`.
- **Writing the request:** write it whole, to a temp name in the folder, then rename it to `request.json`. The path unit fires as soon as the name exists.
- **The status:** `status.json` stays after an update finishes. The next request replaces it, and the updater writes `running` within a second of starting.
- **The running version:** `/health` carries none. Use `build-info.json`'s version (About), which is the root `package.json`'s. `ZILL_REF` is not passed to the API's container.
- **Tags:** the API can list the releases with `git ls-remote --tags --refs $ZILL_REPO_URL`.

### Tests (installer-test.sh, run once at the end)

| Case | Result | Time |
|---|---|---|
| 9 shellcheck | pass, and clean again on `c58415c` | 3 s |
| 3 refusals before anything changes | pass | 4 s |
| 1 Docker, cold | pass | 810 s |
| 22 releases and the updater, Docker | pass, all 37 checks | 298 s |
| 17 native | pass | 1008 s; about 9 min of it was slow downloads of ansible-core's Python and rclone |
| 18 native, own PostgreSQL | first run: 1 FAIL (below); rerun after the fix: pass | 337 s, then 293 s |
| 23 releases and the updater, native | pass, all 36 checks | 655 s |

- **Case 18:** "and changes nothing" failed after a wrong `--database-url`. The release lookup had installed git and written the log before the release's installer tried the URL. Fixed in `c58415c`, which tries a first run's `--database-url` before the lookup. Case 18 alone, rerun on `c58415c`: pass, all 17 checks, 293 s. The other cases ran on `794f62d`; the fix adds only that check, for a first run with `--mode native` and `--database-url`, which no other case passes.
- **Case 22:**
  - With no tag, it installs main.
  - With `v0.9.0` and `v0.10.0`, it picks `v0.10.0`.
  - Junk, `v9.9.9` and `v0.9.0` fail and change nothing.
  - `v0.11.0`, whose API doesn't compile, fails with the same API container and `v0.10.0` answering.
  - `v0.12.0` succeeds: `/api/health` is 200, About says 0.12.0, and the backup is a PGDMP archive.
- **Case 23:** the same, without Docker, installing with `--ref v0.10.0`. `zillsh-api`'s invocation id is unchanged after the failed build, and `/opt/zillsh.new` is gone.

### `scripts/release.sh`, in a scratch clone

The clone was in the scratchpad, never in this repository's history:

```
$ scripts/release.sh 0.2.0                # on platform/T-099-…
Error: Releases are cut on main: switch to it first. Nothing was changed.     (exit 1)
$ git checkout -b main
$ scripts/release.sh 1.2 | v1.2.3 | 01.2.3 | 1.2.3-rc.1
Error: 1.2 is not a version X.Y.Z (SemVer, without a pre-release or a build). Nothing was changed.   (each exit 1)
$ printf x >>README.md; scripts/release.sh 0.2.0
Error: The working tree has changes: commit or stash them first. Nothing was changed.   (exit 1)
$ scripts/release.sh 0.2.0
Made the commit "Release v0.2.0" on main and the tag v0.2.0, here only. Push both with:

  git push --atomic origin main v0.2.0
$ git show --stat HEAD   → "Release v0.2.0": CHANGELOG.md, package.json, apps/api/package.json, apps/web/package.json
$ git cat-file -t v0.2.0 → tag (annotated)
$ CHANGELOG.md            → "## [Unreleased]" then "## [0.2.0] - 2026-12-14"
$ scripts/release.sh 0.2.0
Error: The tag v0.2.0 exists already. Nothing was changed.
$ scripts/release.sh 0.1.9
Error: v0.1.9 does not come after v0.2.0, the latest release. Nothing was changed.
$ scripts/release.sh 0.3.0
Error: CHANGELOG.md's [Unreleased] section is empty, or missing: say what v0.3.0 brings first. Nothing was changed.
```
