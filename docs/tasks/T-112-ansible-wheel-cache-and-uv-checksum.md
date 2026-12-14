---
id: T-112
title: A shared wheel cache on each server, and uv's checksum pinned
area: ansible
status: todo
depends_on: []
---

# T-112: A shared wheel cache on each server, and uv's checksum pinned

## Goal

The owner's item 14 ([decision 0012](../decisions/0012-owner-batch-2026-12-14.md), M24 point 4):

- Deploys build each instance's Python packages from scratch, about 160 s per new venv, paid again by each copy. A per-server cache should make the second venv of the same Odoo version much faster.
- uv's download is checked against a checksum fetched beside it. Pin it in the role, as rclone's is.

## Context

- **The roadmap:** the two follow-ups "A wheel cache for the test server's pip builds" and "uv's checksum isn't pinned".
- **The roles:**
  - `uv` (`defaults/main.yml`, `tasks/main.yml`, uv 0.13.13)
  - `odoo_instance`, where each instance's venv is made and its requirements installed
  - `backup` (`defaults/main.yml`): how rclone's checksum is pinned per architecture
- **`docs/architecture/server-layout.md`:** instances are separate Linux users, and isolation between them is a security rule.

## Deliverables

1. **uv's checksum:** pin the SHA-256 per architecture (x86_64 and aarch64) for uv 0.13.13 in `defaults`, and check the download against it. Get the values from the release's own `.sha256` files once, and say where in Notes.
2. **A wheel cache per server, safe across instances:**
   - **Only root writes it.** One instance's user must never be able to put a wheel another instance will install.
   - **Instances read it,** so a second venv of the same Odoo and Python versions reuses what the first built.
   - **Pick the smallest way** that keeps that rule, and say in Notes why it's safe. Examples:
     - a uv cache under `/var/cache/zillsh/`, filled while installing as root, read-only for instance users
     - a root-built wheelhouse per Odoo version, installed from with `--find-links`
   - **An instance's own requirements** (its `requirements.txt`) may still build in its own cache.
   - **The cache has a size bound,** or is pruned at each bootstrap.
   - **server-layout.md** says where it is and who may write it.
3. **Timings:** on the test server with the mirror, the first and second new instance's venv time, before and after.

## Acceptance criteria

1. **ansible-lint** reports 0 failures.
2. **By hand, on the test server:** a second instance of 17.0 builds its venv clearly faster than the first. Record both times. An instance user can't write to the cache: try it.
3. **The engine's deploy spec** `instance-jobs.spec.ts` passes once.

## Out of scope

- The control plane.

## Notes
