---
id: T-087
title: Nginx refuses HTTPS for names no site claims, and holds many domains
area: ansible
status: in_progress
depends_on: [T-085]
---

# T-087: Nginx refuses HTTPS for names no site claims, and holds many domains

## Goal

A domain without a certificate, opened over `https://`, never lands on another instance's site. Today it reaches whichever 443 server block Nginx loaded first, behind a certificate warning. Nginx also accepts up to 20 long domains per instance on a busy server.

## Context

- T-083's Notes, in `docs/tasks/T-083-ansible-domains.md`: its proposed follow-ups.
- [Decision 0009](../decisions/0009-domains.md), the owner's note at the top.
- `infra/ansible/roles/nginx/`.
- `docs/architecture/server-layout.md`: Zillsh touches only `zill-*` sites.
- **"This server"** can carry the installer's own Nginx site `zillsh` (`install.sh`, with a domain).

## Deliverables

1. **A site `zill-default.conf`** written by the nginx role: `listen 443 ssl default_server` (and `[::]:443`) with `ssl_reject_handshake on`.
   - **When another site already claims 443's `default_server`,** the role leaves it alone and says so in the run's output. It never edits a site that isn't Zillsh's.
   - Check `nginx -t` before reloading.
2. **Bigger server-name hashes:** `server_names_hash_bucket_size 128` and `server_names_hash_max_size 4096`, in a `conf.d` file of Zillsh's own.
   - **If either is already set elsewhere,** leave that alone: set only what's missing, so `nginx -t` never fails on a duplicate.
3. **`server-layout.md`:** describe both.

## Acceptance criteria

1. **`ansible-lint` passes.**
2. **By hand on a fresh 24.04 test server:** bootstrap, deploy an instance, then add two domains with T-083's fake certbot, one allowed and one not.
   - `curl -k --resolve` over HTTPS to the domain without a certificate fails the handshake. Before the change, it got the first site.
   - The allowed domain still answers over HTTPS.
   - A second bootstrap gives `changed=0`.
3. **The test server with the installer's `zillsh` site:** a bootstrap on a server where another site claims 443's default leaves that site alone, and `nginx -t` passes. Simulate it with a site of your own.
4. **`server-bootstrap.spec.ts` passes once** on 24.04.

## Out of scope

- Instance sites (T-083's template).

## Notes
