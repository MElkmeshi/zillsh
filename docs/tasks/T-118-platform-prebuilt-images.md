---
id: T-118
title: Prebuilt images on Docker Hub
area: platform
status: in_progress
depends_on: []
---

# T-118: Prebuilt images on Docker Hub

## Goal

[Decision 0014](../decisions/0014-prebuilt-images.md) (M27). The owner, 2026-12-16: every Docker install and update compiles both images on the server, which is slow on a small VPS. After this task:

- Pushing a release tag `vX.Y.Z` makes GitHub Actions build the API's and the dashboard's images for `amd64` and `arm64`, and push them to `docker.io/zillsh/api` and `docker.io/zillsh/web`, tagged `X.Y.Z` and `latest`.
- An install or update to a release pulls them, and builds only when the pull fails.

## Context

- **The design:** [decision 0014](../decisions/0014-prebuilt-images.md). Read it first. It replaces [0012](../decisions/0012-owner-batch-2026-12-14.md) M20 point 1's "no CI and no prebuilt images"; the rest of 0012's M20 stands.
- **`compose.prod.yml`:** `api` and `web` have only `build:` today, with the `ZILL_COMMIT` build argument for the About page.
- **`infra/docker/api.Dockerfile` and `web.Dockerfile`** already build for both architectures (rclone is picked by `TARGETARCH`). `scripts/build-info.mjs` writes each image's `build-info.json` from `ZILL_COMMIT`.
- **`install.sh`:**
  - `fetch_code` puts `$ref`'s code in `$DIR`; `$ref` is the release tag, or a branch with `--ref`.
  - `build_images` (about line 930) builds before any container is replaced, and puts `$DIR` back on the running commit if the build fails.
  - `main`'s Docker path (about line 1725) says "Building Zillsh…", then `build_images`, `go_live` and `compose up -d --wait`.
  - `compose()` runs `docker compose -f compose.prod.yml` in `$DIR`.
  - The updater (`update_from_request`) runs the release's own installer, so it takes the same path.
- **`scripts/release.sh`** makes the release commit and tag; the owner pushes them. It doesn't change.
- **`infra/docker/installer-test.sh`:** cases 22 (Docker) and 23 (native) test releases and the updater, with tags made on the host by `make_releases`. Case 9 runs shellcheck and checks the compose files.
- **No `.github/` exists yet.** This task adds the first workflow.
- **AGENTS.md, Platform:** pin tool versions; containers run as non-root.

## Deliverables

1. **`.github/workflows/release-images.yml`:**
   - Runs on a pushed tag `v*.*.*` only, with `permissions: contents: read`.
   - Builds both images with Buildx for `linux/amd64` and `linux/arm64`. QEMU, or GitHub's arm64 runners: your call, say which in Notes.
   - Passes `ZILL_COMMIT` (the tag's short commit), so the About page shows it.
   - Logs in with the secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`, and pushes `zillsh/api` and `zillsh/web` as `X.Y.Z` (the tag without its `v`) and `latest`.
   - Every action is pinned by its full commit SHA, with the version in a comment.
2. **`compose.prod.yml`:** `api` and `web` name their images, keeping `build:`. The registry and organization come from one setting with `docker.io/zillsh` as its default, so the installer test can point it at its own registry. The tag comes from the installer.
3. **`install.sh`, Docker mode:**
   - On a release (`$ref` is `vX.Y.Z`): pull that release's images. If the pull fails, say so in one line and build as today.
   - On a branch: build as today, under a tag that is never a release's.
   - The step's words say what happens ("Downloading Zillsh's images", or "Building…").
   - A pulled image is used only after it is fully downloaded, so a failed pull still leaves the running Zillsh as it was.
4. **The installer test:**
   - A registry of its own (for example the `registry` image, pinned, in a profile of `compose.dev.yml` or started by the script), which `make_releases` pushes the release's images to.
   - Case 22, or a new case: a release install pulls its images and builds nothing; the About page shows the release's commit.
   - A case where the pull fails (an unknown registry, or no images): the install builds and succeeds, and says it is building.
   - Native cases unchanged.
5. **Docs:**
   - The README's Install section: Docker installs download prebuilt images.
   - `AGENTS.md`, Platform: one line on the images and the workflow.
   - `CHANGELOG.md`, Unreleased: the faster install.
   - The owner's one-time steps, from decision 0014's Consequences, in `docs/` next to how releases are cut.

## Acceptance criteria

1. **Fast checks:** shellcheck (case 9), and the workflow passes `actionlint` (pinned, run in a container).
2. **The installer test**, on 24.04, for case 9, case 22 or the new pull case, and the fallback case. Then case 2 on 26.04, the clean install there.
3. **A local multi-arch build:** both images build for `linux/arm64` and `linux/amd64` with Buildx, as the workflow builds them. Nothing is pushed.
4. Notes say what only the first real release can prove: the workflow's run, and the push to Docker Hub.

## Out of scope

- Pushing anything to the real Docker Hub, or using any real token. The owner adds the secrets.
- CI on every push, and running the test suites in CI.
- Native mode, and the dev images.
- Signing the images.

## Notes
