---
id: T-118
title: Prebuilt images on Docker Hub
area: platform
status: done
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

### What changed

- **`compose.prod.yml`:** `api` and `web` keep `build:` and name their images `${ZILL_REGISTRY:-docker.io/zillsh}/api:${ZILL_IMAGE_TAG:-local}` (and `web`). `ZILL_REGISTRY` is the one setting for the registry and organization; `ZILL_IMAGE_TAG` comes from the installer. By hand, without either, `up --build` builds `docker.io/zillsh/{api,web}:local`, which no release is.
- **`install.sh`, Docker mode:** `build_images` became `get_images FIRST`.
  - A release (`$ref` is `vX.Y.Z`): the step "Downloading Zillsh's images for vX.Y.Z", then `docker pull` of each of the two images, tag `X.Y.Z`, with docker's output shown. If either fails, one line, "Could not download Zillsh's images for vX.Y.Z: the output is above. Building them from its code instead.", then the build step as before.
  - Any other ref: the build step as before, under the tag `local`.
  - `docker pull`, not `compose pull`: compose's exit status for a pull that fails on a service with `build:` depends on its version (v5.1.3 here exits 1; older v2 warned and exited 0), and `compose config --images api web` also lists PostgreSQL's and Redis's images (`depends_on`), so `pull_images` pulls only the two images of the tag and fails unless it pulled both.
  - `docker pull` tags an image only once all of it is there, and `go_live` writes `ZILL_IMAGE_TAG` to `.env` beside `ZILL_REF`, only after the images are all there. So a failed download, or a failed build after it, leaves the running containers and `.env` as they were. Case 22 shows it: v0.11.0's update failed to download, then failed to build, and v0.10.0 kept running.
  - The updater runs the release's installer, so updates download too (case 22's install log).
- **`.github/workflows/release-images.yml`:** on a pushed tag `v[0-9]+.[0-9]+.[0-9]+` (GitHub's filter syntax for `v*.*.*`, so a tag like `vfoo.bar.baz` can't move `latest`), with `permissions: contents: read`. One job on `ubuntu-24.04`:
  - checkout with `persist-credentials: false`
  - the version (`${GITHUB_REF_NAME#v}`) and `git rev-parse --short HEAD`, the tag's commit, as `ZILL_COMMIT`
  - QEMU, Buildx, the Docker Hub login with `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`
  - one build-push step per image, `linux/amd64,linux/arm64`, tags `docker.io/zillsh/{api,web}:X.Y.Z` and `:latest`.

  Actions pinned by commit: actions/checkout v7.0.1 (3d3c42e…), docker/setup-qemu-action v4.4.0 (9901266…), docker/setup-buildx-action v4.4.1 (f87e599…), docker/login-action v4.8.0 (8aa5831…), docker/build-push-action v7.4.0 (c3c9e26…). All five are lightweight tags, so the SHA `git ls-remote` gives is the commit. Their inputs were checked against each `action.yml` at that commit. QEMU's binfmt image (`tonistiigi/binfmt:qemu-v10.2.3`) and BuildKit's (`moby/buildkit:v0.35.2`) are pinned by version too (AGENTS.md: pin tool versions).
- **The installer test:**
  - `installer-registry` (`registry:3.1.4`) in compose.dev.yml's installer-test profile, with no host port. It is removed with its volume at the end of a run.
  - Every case passes `ZILL_REGISTRY=registry.invalid/zillsh` to install.sh (`run_installer` and `install_tty`), so no test install takes a Zillsh image from Docker Hub, whatever ref it installs.
  - **Case 22:** v0.10.0 can't download its images, says so, and builds them. The case then writes `ZILL_REGISTRY` to `.env`, as an operator would, and checks that the updater's runs looked there (the pull error names `registry.invalid/v2/`) and built v0.12.0.
  - **New case 24:** release v0.10.0, with the test's registry empty, says it could not download and builds; the About data has v0.10.0's commit. Its two images are then pushed to the registry. A fresh, cold machine (no image, no layer) installs v0.10.0: "Downloading Zillsh's images for v0.10.0", no build step, every layer pulled from the registry, its containers on `installer-registry:5000/zillsh/{api,web}:0.10.0`, and the About data has v0.10.0's commit.
  - **Case 9** also checks compose.prod.yml's image names, and runs actionlint 1.7.12 (`rhysd/actionlint:1.7.12`) on the workflow.
  - Native cases are unchanged.
- **Docs:** the README's Install section (prebuilt images, the fallback, `ZILL_REGISTRY`, a failed download changes nothing, the hand install with `ZILL_IMAGE_TAG`), its Releases section (the workflow and the owner's one-time steps), one bullet in AGENTS.md's Platform section, CHANGELOG's Unreleased, and `.env.example`.

### Decisions (the smallest option where the task left it open)

- **QEMU, not GitHub's arm64 runners:** one job, and one build-push step per image. Native arm64 runners would need a matrix, a push by digest and a merge job (`imagetools create`). Switch to them if the first run is too slow, or if Next's build fails under emulation. The local build below ran amd64 under emulation on an arm64 Mac, the reverse of GitHub's.
- **No build cache in the workflow:** each release changes `package.json`, which comes before nearly every layer.
- **The registry reaches the installer-test's Docker by name, over plain HTTP:** `use_registry` writes `/etc/docker/daemon.json` with `"insecure-registries": ["installer-registry:5000"]` in the fresh container, before install.sh installs Docker. The compose network's DNS resolves the name. The installer-test image is unchanged.
- **Deviation: the images reach the registry from the installer-test container's Docker, not from `make_releases` on the host.** Docker Desktop's daemon can't reach a registry published on the Mac's 127.0.0.1: tried with a random published port, `127.0.0.1:<port>` gave "connection refused" and `localhost:<port>` timed out. Any other address needs an insecure-registries entry in the host daemon's settings, which belong to the owner. So case 24 pushes the images the release's installer built from the release's code, with its commit. They are the same Dockerfiles and `ZILL_COMMIT` the workflow uses, built for this machine's architecture.
- **No new installer flag.** `ZILL_REGISTRY` is a compose setting, documented in the README and `.env.example`. The installer writes only `ZILL_IMAGE_TAG`.
- **A branch's tag is `local`,** fixed, so each branch build replaces the last, as `zill-prod-api` did before.
- **The owner's one-time steps are in the README's Releases section,** beside how releases are cut. That is where cutting them is described; nothing under `docs/` does.
- **The commit's length:** the workflow's `--short` runs on a depth-1 checkout (7 characters); a fallback build on a server's full clone may give more as the repository grows. Both are prefixes of the same commit, and the tests accept either.

### A fix outside the new code

`make_releases` cloned the repository with its tags, and Zillsh's real tags v0.9.0, v0.9.1 and v0.10.0 exist now. Its own `v0.9.0` failed with "fatal: tag 'v0.9.0' already exists" and stopped the run at case 22. That would happen on `main` too, since v0.9.0 was tagged. It now clones with `--no-tags`.

### Acceptance criteria

1. **Fast checks:** case 9 passed, with shellcheck on install.sh, scripts/release.sh and installer-test.sh, both compose.prod.yml checks, the images' names, and actionlint 1.7.12 on the workflow with 0 errors (its image includes shellcheck 0.11.0 for the `run:` script).
2. **The installer test:**
   - **24.04, `infra/docker/installer-test.sh 9 22 24`:** all checks passed. Case 9 took 4 s, case 22 1099 s (40 checks), and case 24 113 s.
   - **Case 24 again after it became cold (`9 24`):** all checks passed in 952 s. Zillsh's two images came from the test's registry in 9 s. About 800 s went to the cold Docker downloading PostgreSQL's and Redis's images from Docker Hub at about 190 KB/s.
   - **26.04, case 2:** all checks passed in 251 s. A branch: "Building Zillsh", no download step, About commit dc30ee9.
   - The first run stopped at case 9's images check and at make_releases' tags. Both were fixed (commits 530e378 and 229042f), and the run above is the rerun.
3. **The local multi-arch build: both images built for `linux/amd64` and `linux/arm64`, and nothing was pushed.**
   - **How:** a docker-container builder of my own, `t-118`, on the workflow's BuildKit, `moby/buildkit:v0.35.2`. For each image: `docker buildx build --builder t-118 --platform linux/amd64,linux/arm64 -f infra/docker/<app>.Dockerfile --build-arg ZILL_COMMIT=<short HEAD> --output type=image,name=docker.io/zillsh/<app>:0.0.0-t118,push=false .`, the workflow's build without its push. On this arm64 Mac, amd64 ran under emulation.
   - **First run, at dc30ee9:** the API's image built for both platforms in 636 s, mostly the node base image's download at about 200 KB/s. The dashboard's was stopped when the owner paused the session, during amd64's Next build.
   - **Second run, at f21d53f:** the API's in 11 s from cache, the dashboard's in 130 s. amd64's Next build ran under emulation (compiled, then 37 static pages); arm64's came from the first run's cache.
   - **Each image:** a manifest list holding both platforms' manifests and their provenance attestations, and `build-info.json` written for both platforms ("Zillsh 0.10.0", 192 packages for the API, 337 for the dashboard).
   - The builder, with its cache, was removed afterwards.
4. **What only the first real release can prove:**
   - that the workflow runs on GitHub when the tag is pushed
   - that the secrets log in to Docker Hub
   - that QEMU builds the arm64 images there in reasonable time
   - that `docker.io/zillsh/api` and `docker.io/zillsh/web` get `X.Y.Z` and `latest`, each as one multi-platform image, public
   - that a real install then downloads them from Docker Hub, on amd64 and arm64

   Until the images are pushed, installs of that release build, as case 22 shows. Nothing here used Docker Hub for Zillsh's images, or any token.

### The owner's one-time steps (README, Releases)

Before the first release that pushes images:

1. Create the Docker Hub organization `zillsh`, with the public repositories `api` and `web`.
2. Create a Docker Hub access token that can push to them.
3. Add the GitHub repository's secrets `DOCKERHUB_USERNAME` (the token's account) and `DOCKERHUB_TOKEN`.

Releases up to v0.10.0 have no images, and their installer builds.

### Follow-ups (proposed, not done)

- **Old images stay on a server after an update:** a pre-T-118 install's `zill-prod-api` and `zill-prod-web`, then each earlier release's `zillsh/{api,web}:X.Y.Z`. Today's builds also leave untagged images behind. The installer could remove Zillsh's own images that no container uses once the new version runs: by name, never a global prune.
- **No timeout on the download:** if a server's connection to Docker Hub hangs rather than fails, the fallback waits for Docker's own timeouts.
- **CI on every push** stays open (open decision 13).
