# 0010: Instance tools (M18)

Date: 2026-12-12

## Context

From the owner's batch ([decision 0008](0008-owner-batch-2026-12-11.md)):

| Item | Request |
|---|---|
| 6 | A Database tab |
| 4 | A better log viewer |
| 9 | Log in to Odoo as any user |
| 10 | Removal with checkboxes, and "an option to stop the process" |

**What exists today:**
- **The Logs tab** asks for the last 200 lines of Odoo's journal every 2 seconds. It reads them with `journalctl -u zill-odoo@<id>` over SSH, at most 2000 lines.
- **Removal deletes everything at once:**
  - the Odoo service
  - the Nginx site and certificates
  - the database and its role
  - the instance's Linux user and its home, which holds the filestore (`<home>/data`), the code and the Python environment
- **Backups stay** in the team's storage after a removal.
- **An instance can't be stopped:** it can only be restarted.

## Decision

The owner's answers are marked (owner). The rest are the coordinator's calls, which follow from them.

1. **Logging in as a user is left for later (owner):** "leave it for now. we will think about it later." It moves to the roadmap's Later list, with the two designs considered:
   - a server-wide Zillsh module that checks a signed one-time link
   - a session made over SSH
2. **Stop and Start (owner):**
   - **Stop** shuts the instance's Odoo down and disables its unit, so a server reboot doesn't start it.
   - **While stopped,** the instance's site answers every domain with a plain 503 page saying the instance is stopped. The check path `/.well-known/zillsh-check` and certbot's challenge keep working.
   - **Start** brings it back.
   - **The status `stopped`** gets its own glyph.
   - **What's refused while stopped,** with "Start the instance first": updates, settings changes, restarts and the web shell.
   - **What still works:** backups (including scheduled ones), restores, domain changes and removal.
   - **Who:** the same people who can restart it.
3. **Removal asks what to keep (owner).** The dialog has four boxes:
   - **Keep the database:**
     - It's renamed to `zill_<id>_removed_<yyyymmdd>`, owned by `postgres`, so no new instance can take it.
     - The instance's role is still dropped.
   - **Keep the filestore:**
     - It's moved to `/opt/zill/removed/<id>-<yyyymmdd>/filestore`, owned by root, mode 0700.
     - The instance's user and the rest of its home are still deleted.
   - **Take a final backup first:**
     - On by default for Production, off otherwise.
     - The removal waits for that backup, and stops if it fails.
     - The box is unavailable when the team has no backup storage.
   - **Delete its backups:**
     - Off by default.
     - It deletes the instance's backups from storage, and their records.
     - Unavailable together with "Take a final backup first".
4. **Kept parts are told, not tracked.** Activity, and the removal's own log, name where each kept part went. A list of what was kept on each server, and a way to delete it from the dashboard, are a follow-up if needed.
5. **The Database tab (owner) shows:**
   - **Size and growth:** the database's and the filestore's size now, and a 30-day chart from daily readings.
     - **The daily reading** takes, once a day per instance, `pg_database_size` and the filestore's size (`du -sb`) over SSH.
     - **Readings are kept for 90 days.**
   - **Connection details:**
     - the database name, the Postgres version, the role, and the host and port (the local socket, 5432)
     - a ready-to-copy command for connecting over SSH: `sudo -u zill_<id> psql zill_<id>`, which also works in the web shell as `psql`
6. **The log viewer (owner's list from decision 0008):**
   - **Wrap:** wrap long lines, and turn wrapping off again. The choice is remembered.
   - **Search and filter:**
     - Search runs on the server with `journalctl --grep`.
     - The level filter (errors, warnings, info, debug) reads Odoo's level word on each line.
   - **Follow, pause and jump:**
     - **Follow** keeps the newest line in view. Scrolling up pauses it, and a button resumes it.
     - **Jump** moves to the previous or next error.
     - **Each level gets its own color.**
   - **Longer history:** "Load older" fetches 2000 lines before the oldest shown, back to the journal's retention.
   - **Download:** saves a chosen range as a `.log` file: the last hour, the last 24 hours, or the last 7 days. It's streamed, with a 50 MB cap.
   - **Deploy logs aren't included:** they stay in their own panel.

## Consequences

**Three tasks, one after another,** after T-085 to T-087:

| Task | Area | What it does |
|---|---|---|
| T-088 | ansible | Stop and Start, and removal that keeps the parts asked for |
| T-089 | api and engine | Stop and Start, removal options, daily size readings and the database details, the log's history, search and download |
| T-090 | web | The Database tab, the log viewer, Stop and Start, and the removal dialog. M18's single full browser suite |
