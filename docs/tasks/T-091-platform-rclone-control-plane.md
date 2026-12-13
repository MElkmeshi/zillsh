---
id: T-091
title: rclone in the control plane
area: platform
status: done
depends_on: [T-096]
---

# T-091: rclone in the control plane

## Goal

The API can prune, delete and download SFTP backups with rclone. Its version is the one the servers use.

## Context

- [Decision 0011](../decisions/0011-backup-storages.md), point 10.
- `infra/ansible/roles/backup/defaults/main.yml`: rclone 1.76.0, pinned by version and checksum per architecture.
- `infra/docker/api.Dockerfile`, `infra/docker/dev.Dockerfile`, and `install.sh`'s native mode, whose tools are pinned to Docker mode's versions.

## Deliverables

1. **rclone 1.76.0** in the API image and the dev image, installed from the release `.deb`, with its checksum checked, for amd64 and arm64.
2. **Native mode** installs the same version, checked the same way.
3. **One place to change it:** a comment beside each pin names the others, so a version update touches all of them in one task.

## Acceptance criteria

1. **Both images build,** and `rclone version` prints 1.76.0 in each: `dc run --rm dev rclone version`, and the API image built from `compose.prod.yml`.
2. **`infra/docker/installer-test.sh`,** both modes, once: `rclone version` prints 1.76.0 on the native install.
3. **shellcheck passes** on `install.sh`.

## Out of scope

- Using rclone from the API (T-093).

## Notes

**Times (UTC):** started 2026-12-13 20:05, done 20:25: about twenty minutes.

**What was built:**

- **Both images** (`infra/docker/api.Dockerfile`, `infra/docker/dev.Dockerfile`) have the same three small stages: `rclone-amd64` and `rclone-arm64`, each `FROM scratch` with `ADD --checksum=sha256:… https://github.com/rclone/rclone/releases/download/v1.76.0/rclone-v1.76.0-linux-<arch>.deb`, then `FROM rclone-${TARGETARCH} AS rclone`.
  - BuildKit fetches only the stage for the machine it builds for, and checks the SHA-256 before anything uses the file.
  - The image then runs `dpkg -i` on the .deb through a bind mount, so the .deb isn't left in a layer. rclone is `/usr/bin/rclone`.
  - The API's runtime image still has no curl. rclone adds 78.6 MB to it.
  - In the dev image, rclone is the last layer before `USER node`, so the cached layers above it stay.
- **Native mode** (`install.sh`):
  - The pins: `RCLONE_VERSION=1.76.0`, and `SHA256[rclone-x86_64]` and `SHA256[rclone-aarch64]`, which are the role's amd64 and arm64 values.
  - `install_rclone` runs after `install_ansible`. It downloads the same .deb through the installer's own `download`, which stops unless the SHA-256 matches. Then it runs `dpkg-deb -x` and installs the binary as `/usr/local/lib/zillsh/rclone/bin/rclone` (root, 0755). Last, it checks that `rclone version` says `rclone v1.76.0`.
  - A later run skips the download when the version already matches.
  - `API_PATH`, which zillsh-api's unit and `api_cli` use, gains `$TOOLS/rclone/bin` ahead of `/usr/bin`. The unit is rewritten on every run, so an existing native install picks it up on its next run.
- **One place to change it:** each of the four pins has a comment naming the other three:
  - `infra/docker/api.Dockerfile`
  - `infra/docker/dev.Dockerfile`
  - `install.sh`
  - `infra/ansible/roles/backup/defaults/main.yml`: a comment only. Its values are unchanged.
- **Docs:** one line each in the README's "What it installs" (without Docker) and in the root AGENTS.md's Platform line about the API image. Both are platform's files.
- **`infra/docker/installer-test.sh`:**
  - **Docker installs (cases 1 and 2):** `check_default_install` expects `rclone v1.76.0` from `docker compose exec -T api rclone version` in the API's container.
  - **Native installs (every native case):** `native_versions` reads `PATH` from `systemctl show -p Environment zillsh-api`, and runs `runuser -u zillsh -- env -i PATH=… rclone version`.
  - The `.versions` file of each native case also records rclone's version line.

**Acceptance criteria:**

1. **Pass.**
   - **Dev image:** `docker compose -p t-091 -f compose.dev.yml build dev`, then `… run --rm dev rclone version` printed `rclone v1.76.0` (os/arch arm64, go1.27.3); `command -v rclone` gave `/usr/bin/rclone`.
   - **API image:** `docker compose -p t-091-prod -f compose.prod.yml build api` (throwaway settings, `ZILL_SUBNET=172.30.91.0/24`), then `… run --rm --no-deps api rclone version`: `rclone v1.76.0`, run as `node`, from `/usr/bin/rclone`. The build log shows the `rclone-arm64` stage's `ADD --checksum` and then `dpkg -i`: "Unpacking rclone (1.76.0)".
   - **amd64,** which this Mac (arm64) doesn't build natively: the `rclone` stage of both Dockerfiles was built for `linux/amd64` through a throwaway compose file in the session's scratch folder (`target: rclone`, `platform: linux/amd64`). The pinned SHA-256 passed Docker's check.
   - **A wrong checksum fails:** a stage with `--checksum=sha256:000…` failed with `digest mismatch`.
   - **The values match rclone's own SHA256SUMS:** in the dev container, the release's `SHA256SUMS` lists `9db7ee9b…` (amd64 .deb) and `c486d404…` (arm64 .deb), and the amd64 .deb as served hashes to `9db7ee9b…`.
2. **Pass.** `COMPOSE_PROJECT_NAME=t-091 infra/docker/installer-test.sh 9 1 19`, on Ubuntu 24.04, at commit 5a1c57f, gave "All checks passed".
   - **Case 1 (with Docker, 303 s):** "the API's container runs rclone 1.76.0".
   - **Case 19 (without Docker, a domain with Nginx, 264 s):**
     - The install printed "==> Installing rclone 1.76.0 from GitHub". The download took about 108 s.
     - The versions check passed, including rclone on zillsh-api's PATH as `zillsh`. `case19.log.versions` shows `rclone v1.76.0`.
   - After the run, only the native check's label changed, to name rclone (d0791d0). Its behavior did not, so the cases weren't rerun.
3. **Pass.** `docker compose -p t-091 -f compose.dev.yml run --rm --no-deps dev shellcheck install.sh infra/docker/installer-test.sh` exited 0, both before and after the label change. Case 9 also passed it. `ansible-lint roles/backup` passed too (0 failures, 0 warnings), for the comment in the role.

**Decisions** (the smallest reasonable option each time):

- **`ADD --checksum` in per-machine stages,** not curl and `sha256sum` in a `RUN`. The API's runtime image has no curl, and this way both images do it the same way. BuildKit is already required by the existing `RUN --mount` lines.
- **Literal version and SHA-256s in the `ADD` lines,** with no build args. Those lines are the pin, and nothing relies on build args being expanded inside `--checksum`. Another machine than amd64 or arm64 fails at `FROM rclone-<arch>`.
- **Native mode keeps rclone in `/usr/local/lib/zillsh`,** like Node and ansible-core, rather than `dpkg -i` across the whole system. It stays apart from the rclone package that the backup role installs when this server is bootstrapped ("This server"). The API's PATH finds Zillsh's own copy first. It is the same .deb with the same SHA-256s, so one set of values serves all four places.
- **The .deb's machine name comes from `uname -m`,** as for Node, so the SHA-256 that `pinned` picks and the file downloaded always agree.
- **The installer test ran cases 9, 1 and 19:** the static checks, one Docker install and one native install, once.

**Deviations:**

- **`infra/ansible/roles/backup/defaults/main.yml` is in the ansible area.** It got a three-line comment only, because deliverable 3 asks for a comment beside each pin. Its pins are unchanged.
- **README.md and AGENTS.md** each got one line, to keep the lists of what's installed accurate.

**Follow-ups:**

- `docs/architecture/overview.md` says "The API image contains Ansible and an SSH client", and decision 0005 lists native mode's tools. Both are the owner's docs; rclone could be added to each.
- No full amd64 image build or amd64 native install ran here. amd64 is covered by the amd64 stage builds and by the published SHA256SUMS.
- rclone's GitHub download was slow here: 73 s in Docker, about 108 s in the native install.
- The About page's system info could show rclone's version beside ansible-core's, if the owner wants it.
