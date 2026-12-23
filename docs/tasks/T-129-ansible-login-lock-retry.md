---
id: T-129
title: Login links retry their lock instead of waiting
area: ansible
status: done
depends_on: [T-128]
---

# T-129: Login links retry their lock instead of waiting

## Goal

On NFS, a waiting `flock` can take 30 seconds after the lock is free ([T-128](T-128-platform-cluster-instance-test.md), question 7). `zillsh_login` tries again every 50 ms instead, for at most 10 seconds. It also runs on servers, where nothing else changes ([decision 0017](../decisions/0017-instances-in-a-cluster.md), point 25).

## Deliverables

1. `use_nonce` in `roles/odoo_deps/files/zillsh_login/login_token.py`: a lock that doesn't wait, retried; after 10 seconds the link is refused, never accepted.
2. Tests in `tests/test_zillsh_login.py`: a lock freed meanwhile, and one that is never freed.

## Acceptance criteria

1. The module's unit tests pass, the existing ones for threads and processes included. `ansible-lint` passes.

## Out of scope

- Any test on NFS: T-128 measured this same change there, 30 of 30.

## Notes

- The module's 26 tests and `ansible-lint` pass. Not run: a deploy, or NFS, where T-128 measured the same retry.
- A record is now kept 10 seconds longer than its link lives. Otherwise a request that passed the expiry check and then waited for the lock could find its link's record pruned, and be accepted a second time.
- Servers get the change at an instance's next update or settings change, which copy the module.
