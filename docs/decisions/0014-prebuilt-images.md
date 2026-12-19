# 0014: Prebuilt images on Docker Hub

Date: 2026-12-16

## Context

Every Docker install and every update compiles the API's and the dashboard's images on the server. That takes several minutes, much longer on a small VPS, which may also run out of memory doing it. The owner saw it on AWS installing v0.9.1, and asked on 2026-12-16 to build the images once and push them to Docker Hub.

On 2026-12-09 the owner had rejected [decision 0003](0003-versions-and-updates.md)'s prebuilt images, and [decision 0012](0012-owner-batch-2026-12-14.md) (M20, point 1) said "no CI and no prebuilt images". This decision replaces that line. The rest of 0012's M20 stands: releases, the installer on the newest one, and the host updater.

## Decision

The owner's answers are marked (owner). The rest are the coordinator's calls, open to the owner's change.

1. **Releases come with prebuilt images (owner).** Installs and updates pull them instead of compiling.
2. **GitHub Actions builds them when a release tag is pushed (owner).**
   - A tag `vX.Y.Z` builds both images, for `amd64` and `arm64`, and pushes them.
   - The owner's steps don't change: `scripts/release.sh X.Y.Z`, then the push it prints.
   - The workflow logs in to Docker Hub with two secrets of the repository's environment `prod`, `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`, that the owner adds once (repository secrets until 2026-12-19, when the owner made the environment). The token is a Docker Hub access token the owner creates; no agent sees or handles it.
   - **No other CI.** Open decision 13's CI on every push stays open.
3. **On Docker Hub, under the owner's account `herawais` (owner, 2026-12-19):** `docker.io/herawais/zillsh-api` and `docker.io/herawais/zillsh-web` (coordinator), tagged `X.Y.Z` and `latest`. Until then this named the organization `zillsh`, with `zillsh/api` and `zillsh/web`: it was never created, and no release pushed an image there.
4. **A release install pulls, and builds only if the pull fails (coordinator).**
   - `compose.prod.yml` names the images. Installing or updating to a release pulls that release's tag.
   - If the pull fails, the installer says so and builds from the release's code, as today. That covers the minutes before the workflow finishes, and servers that cannot reach Docker Hub.
   - A branch (`--ref main` or any other) builds, as today, and its images are never taken for a release's.
   - The updater runs the release's installer, so updates pull too.
5. **Native mode is unchanged (coordinator).** It has no images.
6. **The tests never use the real Docker Hub (coordinator).** The installer test pulls from a registry of its own.

## Consequences

- **The owner, once, before the first release that pulls:**
  1. creates the repositories `zillsh-api` and `zillsh-web` in the Docker Hub account `herawais`, public
  2. creates an access token that can push to them
  3. adds `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` as secrets of the GitHub repository's environment `prod`
- **Only releases cut after T-118 pull.** An install of v0.9.1 or older still builds, since each release runs its own installer.
- The first release with the workflow proves it: until its images are pushed, installs fall back to building.
- Supply chain: the workflow's actions are pinned by commit, and it runs with read-only access to the repository.
- One platform task: T-118 (M27), before M21.
