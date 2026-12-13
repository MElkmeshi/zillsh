---
id: T-091
title: rclone in the control plane
area: platform
status: in_progress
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
