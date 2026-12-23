---
id: T-130
title: The runtime image for instances in the cluster
area: platform
status: todo
depends_on: [T-129]
---

# T-130: The runtime image for instances in the cluster

## Goal

One image, `herawais/zillsh-odoo`, that every instance's pods and Jobs in the cluster run ([decision 0017](../decisions/0017-instances-in-a-cluster.md), points 11 to 14 and 17). It holds the tools and Zillsh's scripts, and no Odoo source.

## Context

- T-128's throwaway image and scripts: `git show platform/T-128-cluster-instance-test:infra/docker/cluster-test/runtime/bin/build-release` and its neighbours. A starting point, not code to copy unread.
- What a server gets: `infra/ansible/roles/odoo_deps`, `odoo_source` and `odoo_instance`, with their pinned versions, and `docs/architecture/server-layout.md`. The image follows them; where a version is pinned twice, a comment in each place names the other.
- `infra/docker/api.Dockerfile` and `web.Dockerfile`; `.github/workflows/release-images.yml`.

## Deliverables

1. `infra/docker/odoo.Dockerfile`: the system libraries, a compiler, the Python versions of Odoo 16.0 to 19.0, wkhtmltopdf, rclone, Postgres 18's client tools, Nginx, git, ssh, zstd and `zillsh_login`, copied from the ansible role so there is one source. It runs as a fixed non-root user with a read-only root filesystem.
2. Scripts in it, each one step of a run. They take their input from files and environment variables, never a secret as an argument:
   - **fetch**: Odoo's source and each repository at its commit, with its deploy key; reports each commit, its message and its `requirements.txt`, as `instance_deploy` does.
   - **build**: the Python packages, the instance's own `requirements.txt` included, bytecode, then one zstd archive without `.git` and tests, put in place under its final name only when complete. It sees no deploy key.
   - **database**: create a database (language, country, demo data, admin password), and upgrade the modules asked for, with the duplicates and skipped upgrades `instance_deploy` reports. The admin password comes from a file.
   - **unpack** and **run**: a pod's start. Run Odoo from the unpacked release.
   - **check-storage**: used when the cluster is added: writes, reads, and times a contended `flock` between two pods.
3. `docs/architecture/runtime-image.md`, a contract written by platform and read by engine: each script, its inputs, its result and its exit codes; the paths a pod mounts; the user id. Add it to the root `AGENTS.md`'s contracts and documentation tables.
4. The release workflow builds and pushes it for amd64 and arm64, before the chart. The rclone, `uv`, wkhtmltopdf and other downloads are checked against pinned checksums.
5. A test script, run in containers with nothing on the host: for 17.0, fetch from the `mirror`, build with one small repository and one extra package, create a database in the stack's Postgres, start Odoo, get `/web/login`. For 16.0, 18.0 and 19.0, check that each version's Python starts and that its heavier packages install.

## Rules

- **Emulation:** v0.16.0's release failed because a build step crashed under QEMU. Keep what runs emulated to `apt` and unpacking. Never compile anything for the other processor.
- Repositories and `requirements.txt` are untrusted: they run only as the non-root user, and never beside a deploy key.
- Nothing is pushed to Docker Hub, and no login to it.

## Acceptance criteria

1. The test script passes for arm64 from nothing. The amd64 image builds, and its Python versions, wkhtmltopdf and Nginx start.
2. No deploy key or password shows in any script's output, process arguments or image layer.
3. Notes give the image's size, and the time and size of a release.

## Out of scope

- Kubernetes manifests (T-133), the chart (T-131), backups and restores (M32).

## Notes
