---
id: T-079
title: The installer also prints the setup link for this machine
area: platform
status: done
depends_on: [T-078]
---

# T-079: The installer also prints the setup link for this machine

## Goal

The owner (2026-12-11): when the installer shows the setup link, it also shows it with `localhost`, for someone testing Zillsh on their own machine.

## Context

- `install.sh`:
  - its `box` helper
  - the lines after `api_cli setup-token`, where the link is printed
  - `WEB_PORT`, `domain` and `address`
- `infra/docker/installer-test.sh`:
  - `link_in` takes the **last** link in a log, so a second link printed after the first would break every case that reads it
  - case 1 checks the printed link
- Without a domain, the dashboard listens on port 3000 on every address, so `http://localhost:3000` reaches it from the machine itself. With a domain, it listens on 127.0.0.1 only behind Nginx or Caddy.

## Deliverables

1. **The box gets two more lines, without a domain only:** "Or, in a browser on this machine:", then the same link with `http://localhost:<port>` in place of the public address.
   - **Same token:** it's the same link with the same token, so it still works once.
   - **Skip it** when the address given is already `localhost` or `127.0.0.1`.
   - **With a domain, the box is unchanged.**
   - **Both modes:** Docker and native.
2. **The installer test:**
   - `link_in` reads the first link.
   - Case 1 also checks the localhost line: it's printed, and it's the same link with `http://localhost:3000`.
   - A case with a domain checks that there's no localhost line.

## Acceptance criteria

1. **shellcheck passes** on `install.sh` and the installer test:
   ```
   docker compose -f compose.dev.yml run --rm --no-deps -T dev sh -c 'bash -n install.sh && shellcheck install.sh infra/docker/installer-test.sh'
   ```
2. **The installer test passes cases 1, 13 and 17,** once, after all the work is done:
   - case 1: Docker, no domain
   - case 13: a later run adds a domain
   - case 17: native, no domain

   Commit before testing, since the test installs from the branch's last commit. Fix what fails and rerun only that case.

## Out of scope

- Any change to the API, the dashboard, or the setup link itself.

## Notes

### Blocked: Docker isn't running

- Docker Desktop was quit from its own menu at 19:52 on 2026-12-11. Its backend log shows `POST /app/quit` from the app, not an update. It hadn't restarted by 20:20. Both criteria need Docker.
- I didn't start it. That would undo the owner's quit, and the owner's stack would come back with it, since `compose.local.yml` has `restart: unless-stopped`.
- The code is done and committed (`474eea0`, `f5ecc33`). Neither shellcheck nor the installer cases have run. The status stays `in_progress` until they pass.
- Before the commits, I ran the new log helpers with macOS's bash 3.2 and BSD grep against a simulated case 1 log and case 6 log, built with install.sh's own `box`. They picked the right links, and there was no localhost line with a domain.

### What was built

- **`install.sh`:** after `api_cli setup-token`, the box's lines are collected in an array. Without a domain, and when the address isn't `localhost` or `127.0.0.1`, two lines follow the link: "Or, in a browser on this machine:", then `http://localhost:$WEB_PORT/${link#*://*/}`. That is the same link with the same token. With a domain the box is unchanged. Docker and native share this code.
- **The installer test:**
  - `link_in` takes the first link, not the last.
  - A new `localhost_link_in` reads the link on the line after "Or, in a browser on this machine:".
  - Cases 1 (Docker) and 17 (native) each expect it to be `http://localhost:3000/setup?token=<the same token>`.
  - Case 6 (a domain with Nginx) checks that the link is `http://zill.test/setup…` and that there is no localhost line.

### Decisions (mine)

- **The domain check is in case 6, not case 13.** Case 13's later run, with the domain, comes after the first account exists, so it prints no link at all (case 4 checks this). A "no localhost line" check there would pass whatever the installer did. Case 6 is the Docker install with a domain that prints the box. So the test run is cases 1, 6, 13 and 17. Case 6 took 64 s in T-073's run.
- **Case 17 checks the localhost line too,** with one line, since the task asks for both modes and case 17 runs anyway.
- **The localhost link drops the scheme and host from the printed link** (`${link#*://*/}`) instead of stripping `$public_url`. It doesn't depend on how the API writes `ZILL_PUBLIC_URL` back.

### Results (the coordinator, 2026-12-14)

- **Rebased onto main** (e021028) before testing. It rebased cleanly over T-096's and T-091's changes to both files.
- **`COMPOSE_PROJECT_NAME=t-079 infra/docker/installer-test.sh 9 1 6 13 17`**, once, on Ubuntu 24.04.5: "All checks passed", 63 checks ok, 0 failed.
  - **Case 9:** shellcheck passes on install.sh and the test (6 s).
  - **Case 1:** Docker, no domain. The box shows the link at the server's address, then "Or, in a browser on this machine:" and the same link at `http://localhost:3000` (965 s).
  - **Case 6:** a domain with Nginx. The link is the domain's, with no localhost line (65 s).
  - **Case 13:** a later run adds a domain (61 s).
  - **Case 17:** native, no domain. The localhost line is the same link (311 s).
- **Cleanup:** the t-079 stack is taken down with `down -v`.
