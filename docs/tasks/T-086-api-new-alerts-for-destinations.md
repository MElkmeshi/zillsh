---
id: T-086
title: Existing destinations take M17's two new alerts, and domains can be applied again
area: api
status: in_progress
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
