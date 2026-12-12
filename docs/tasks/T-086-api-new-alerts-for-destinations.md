---
id: T-086
title: Existing destinations take M17's two new alerts, and domains can be applied again
area: api
status: done
depends_on: [T-085]
---

# T-086: Existing destinations take M17's two new alerts, and domains can be applied again

## Goal

Every destination that existed before M17 also takes `domains_failed` and `certificate_expiring`. This is the owner's call: certificate expiry is worth hearing about by default.

## Context

- [Decision 0009](../decisions/0009-domains.md), the owner's note at the top.
- `apps/api/src/modules/monitoring/entities.ts`: a destination's `events`.
- `apps/api/src/migrations/`: the last migration is `1797096299326-Domains.ts`.

## Deliverables

1. **One migration** adds both kinds to every destination's `events`.
   - **Only once each:** skip a kind a destination already has.
   - **The down migration** removes them again.
2. **New destinations are unchanged:** whoever creates one still picks its events.
3. **`POST …/instances/:id/domains/apply`** (T-085's follow-up): queues a domains run with no renewals, for the same roles and with the same 409s as other domain changes. The dashboard's Retry on a failed domains run uses it from T-090 on; today it reuses "Get certificate".

## Acceptance criteria

1. **`tsc` and lint pass.**
2. **Unit tests pass.**
3. **`destinations.e2e-spec.ts` and `domains.e2e-spec.ts` pass once:**
   - a destination stored before the migration has both kinds after it, each exactly once
   - `apply` queues a run, and is refused while one runs

## Out of scope

- The dashboard: the events list already shows both kinds since T-085.

## Notes

Started 20:22 UTC on 2026-12-12 (status commit), built by 20:27, done 20:28; every time below in UTC. Compose project `t-086`, this Mac's Docker Desktop (arm64).

### What was built

- **Migration `DomainAlerts1797106988950`** (registered in `src/config/database.ts`): for each of `domains_failed` and `certificate_expiring`, `array_append` on every destination whose `events` lack it. Appended after the destination's own choices; one already ticked is skipped, so running it again changes nothing. **Down** removes both from every destination, except one that has nothing else, which keeps them: `events` is never empty.
- **New destinations:** unchanged. `POST …/destinations` still stores the `events` given.
- **`POST /teams/:teamId/instances/:instanceId/domains/apply`** (`DomainsController.apply`, `DomainsService.applyAgain`): 202 `{runId}`. It goes through T-084's `apply` transaction as a change that edits nothing: `rolesFor('change')` (403 for developers), 409 `busy` and `removing` (the guard), `server_not_ready` (`lockReadyServer`), then the `instance_domains` run, `domains_run_id`, the existing `instance.domains` job with `renew: []`, Activity `domains.queued` "Domains run of shop queued", `changed` `domains`. No new job and no new 409 code.
- **Docs:** `docs/api/README.md` (the apply row, who may apply, the Activity example, and a line under Destinations on the two kinds), `docs/api/events.md` (`domains.queued`), `openapi.json` regenerated (the new path; `ChangeDomainDto` moved below `DomainRunDto`, the generator's own order).

### Decisions

- **Before a database, apply is 409 `no_database`,** as renew is. There is no site to apply to, and the update that creates the database applies the domains anyway. This reuses an existing code.
- **Down removes both kinds wherever they are,** including from destinations whose owner ticked one by hand: which ones `up` added isn't recorded. A destination that would be left empty keeps them.
- **Appended, not re-sorted:** a destination's `events` keep their order, with the new kinds at the end.

### Criteria

1. **`tsc` and lint:** `tsc --noEmit` clean; `oxlint --type-aware --deny-warnings` "Found 0 warnings and 0 errors" (212 files), 20:25:46. **Pass.**
2. **Unit tests**, 20:26:03 to 20:26:15: `src/cli.spec.ts` (applies every migration to an empty database, the new one included), and every spec in `src/modules/instances/` and `src/modules/monitoring/`: 18 files, 138 of 138. **Pass.**
3. **E2E, once, 20:27:16 to 20:27:23, first run:** `destinations.e2e-spec.ts` 11 of 11, `domains.e2e-spec.ts` 14 of 14. **Pass.**
   - New destinations test: with the migration undone, three destinations (neither kind, `certificate_expiring` only, both), then the migration: each has both, once; running `up` again changes nothing; down leaves `update_failed` on the first two and both kinds on the third.
   - The M14 test now undoes three migrations, and its migrated "Webhook" has the bell's kinds plus the two. The domains migration test undoes two.
   - New domains test: apply queues an `instance_domains` run, job `{instanceId, runId, renew: []}`, Activity "Domains run of shop queued"; a second apply while it is queued is 409 `busy`. Also 409 `busy` during the creation, `no_database` on an instance whose creation failed, `server_not_ready`, `removing`, and 403 for developers.

### For T-090 (the dashboard)

- Retry on a failed domains run: `POST …/domains/apply`, 202 `{runId}`; the same 409 codes as Renew certificate.
