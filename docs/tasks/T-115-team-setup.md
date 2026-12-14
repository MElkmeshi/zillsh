---
id: T-115
title: Team setup when a team is created
area: api+web
status: in_progress
depends_on: []
---

# T-115: Team setup when a team is created

## Goal

The owner, 2026-12-14: on a fresh install, "Create your first team" asks only for a name. The rest of a team's setup is scattered over Settings, so a new owner finds out later that instances have no address until a base domain is set.

The owner approved this design: creating a team takes **two steps**, the first team and any later "New team" alike.

**Step 1, "Create your first team" or "New team"** (`/teams/new`):

- **Team name**, as today.
- **Domain and certificates**, the same three fields as Settings → General: base domain (optional), certificates (none or Let's Encrypt), and Let's Encrypt email (required with Let's Encrypt).
- **Create team** creates the team and its domain settings in **one request**, so a refusal never leaves a half-set-up team. It then opens step 2.

**Step 2, "Set up \<team\>"** (`/teams/[teamId]/setup`), for the team that now exists. Both parts are optional:

- **Invite people:** a role, then "Create invite link". It shows a link to copy, as on Settings → Members, and can be repeated. Each link made here stays listed with its role. Zillsh sends no email: the owner confirmed links are enough.
- **Notifications:** "Add destination" opens today's destination dialog. The destinations added here are listed by name and event count.
- **Skip for now** (secondary) and **Go to \<team\>** (primary) both open the team's overview.

Everything stays editable in Settings later. Backup storage isn't part of setup.

```
Step 1  Create your first team
  Team name        [ Acme            ]
  Base domain      [ odoo.acme.com   ]   (optional; instances answer at <name>.<base domain>)
  Certificates     [ Let's Encrypt v ]   Email [ ops@acme.com ]
                                               [Cancel] [Create team]

Step 2  Set up Acme
  Invite people    Role [Developer v] [Create invite link]  → link to copy, repeatable
  Notifications    [Add destination]  → today's dialog; added ones are listed
                                          [Skip for now] [Go to Acme]
```

## Context

- **The API today:**
  - `POST /teams` takes only `{ name }` (`TeamNameDto` in `apps/api/src/modules/teams/dto.ts`, `TeamsService.create`).
  - `PATCH /teams/:teamId` takes `UpdateTeamDto` (`name`, `baseDomain`, `tls`, `tlsEmail`), checks `baseDomain` with `BASE_DOMAIN`, and refuses Let's Encrypt without an email (`TeamsService.update`).
- **The dashboard today:**
  - `components/new-team.tsx` (`NewTeam`, with `first` for someone in no team) posts the name, then opens the team.
  - `components/team-general.tsx` has the domain and certificates fields to reuse, with the email shown only for Let's Encrypt.
  - `components/invite-controls.tsx` (`CreateInvite`) makes an invite link.
  - `components/destination-dialog.tsx` adds a destination.
- **Browser tests and helpers that create a team** through the page now meet step 2. Update them to leave it with "Skip for now" (`apps/web/e2e/helpers.ts`, and any spec that types a team name).
- **apps/web/AGENTS.md:** the layout kit (`FormSection`, `FormFooter`, the page bar), and the words used on Settings, which this page keeps.

## Deliverables

1. **api:**
   - `POST /teams` takes `CreateTeamDto`: `name`, plus optional `baseDomain`, `tls` and `tlsEmail`, with `UpdateTeamDto`'s validation and its Let's Encrypt email rule. All of it is saved in the same transaction as the team and its owner membership.
   - Unit and e2e tests: a create with a domain and Let's Encrypt, a refused one (Let's Encrypt without an email, a bad domain) that leaves no team behind, and a name-only create as before.
   - Regenerate `docs/api/openapi.json`.
2. **web:**
   - Step 1 on `NewTeam`, sending the new fields.
   - Step 2 at `/teams/[teamId]/setup`, reusing `CreateInvite` and the destination dialog.
   - A vitest for each step's rules: the email appears only with Let's Encrypt, a created link is listed, and both buttons go to the team.
   - A browser test of the whole flow on a fresh account: step 1 with a base domain and Let's Encrypt, step 2 with one invite link and one destination, then "Go to …". The team's General settings show the domain, Members lists the invite, and Notifications lists the destination. A second test leaves step 2 with "Skip for now".

## Acceptance criteria

1. **Fast checks:** the api's prettier, `tsc`, lint and unit tests, and the dashboard's `tsc`, lint and vitest pass.
2. **The API's e2e tests** for teams pass.
3. **The full browser suite** runs once at the end, from a fresh stack. Record the result in Notes.
4. **Screenshots** in `test-results/T-115/`, light and dark at 1440: step 1 with Let's Encrypt chosen, and step 2 with a link and a destination added.

## Out of scope

- Inviting by email (the owner, 2026-12-14: links are enough).
- Backup storage in setup.
- Any change to Settings' own pages.

## Notes
