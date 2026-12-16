---
id: T-115
title: Team setup when a team is created
area: api+web
status: done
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

Done 2026-12-16 by the T-115 agent, on `web/T-115-team-setup`.

**What was built**

- **api:** `POST /teams` takes `CreateTeamDto`: `IntersectionType(TeamNameDto, OmitType(UpdateTeamDto, ['name']))`, so its fields carry the same validation. `team-rules.ts` holds the Let's Encrypt email rule (`checkTls`), which `PATCH` now shares, and `newTeam()`, the new team's columns. The rule is checked before the transaction; the team row, with its domain and certificates, and the owner membership are saved in one transaction as before. `openapi.json` and `schema.d.ts` are regenerated; the 400 is documented.
- **Step 1** (`new-team.tsx`): the name, then `TeamDomainSection` (`team-domain.tsx`), the "Domain and certificates" section moved out of `team-general.tsx` so both pages render the same one. `domainBody()` builds that part of the body for both. Create team opens `/teams/<id>/setup`.
- **Step 2** (`team-setup.tsx`, `app/(app)/teams/[teamId]/setup/page.tsx`): a `FormPage` with "Invite people" (`CreateInvite`) and "Notifications" (Add destination, `DestinationDialog`), then a `FormFooter`: Skip for now (secondary) and Go to <team> (primary), both to the Overview.
- **Browser tests:** `e2e/team-setup.spec.ts`. The first test takes a fresh account through both steps: it joins a team of the owner's, which the owner then deletes, so the account starts in no team and sees "Create your first team". The second leaves step 2 with Skip for now. The specs that created a team through the page (`fresh-forms`, `live`, `monitoring`, `server-edit`) now share `newTeam` in `helpers.ts`, which skips step 2; `teams.spec.ts`, `auth.setup.ts` and `pages.ts` use it or `skipSetup`. `pages.ts` adds "Team setup" (Untouched's), so the layout walk and "every page" screenshots take it. `screenshots.spec.ts` adds a test for both steps.

**Decisions (the smallest option; none were open in `docs/decisions/open.md`)**

- **Settings → General renders exactly as before.** Its section moved into `team-domain.tsx` with the same words, ids from `useId()` and behaviour; `team-general.test.tsx` passes unchanged.
- **Links made in setup stay listed** through a new `listAll` prop on `CreateInvite`: every link, newest first, each with its role in its title. Members passes nothing and still shows only the last link.
- **Destinations added in setup** are listed from a new optional `onAdded` callback on `DestinationDialog`, keeping only id, name and events, never a webhook's secret. Members and Notifications use neither prop.
- **Step 2's footer** is a `FormFooter` in a form of its own, since `CreateInvite` is already a form and forms can't nest: `requireChanges={false}`, `shortcut={false}`, so ⌘S does nothing there.
- **Only owners get step 2's parts.** A member who isn't an owner and opens `/setup` sees the intro with "Only owners set up a team.", as Add server does for developers. Every team's creator is its owner.
- **The breadcrumb** is "Setup" alone; the sidebar shows the team.
- **Step 1's description** says "Next, you can invite others to it." instead of "…later".
- **A base domain left empty** sends no certificates, as Settings → General does ("without a base domain there is nothing to certify yet").

**Checks**

1. Fast checks pass. api: prettier `--check`, `tsc`, oxlint (0 warnings), unit tests outside `src/engine/` (33 files, 234 tests, `team-rules.spec.ts` included). Dashboard: `next typegen`, `tsc`, eslint, vitest (84 files, 461 tests; `new-team.test.tsx` and `team-setup.test.tsx` are new).
2. The API's e2e test for teams passes: `test/teams.e2e-spec.ts`, 7 tests. The new one covers a create with a domain and Let's Encrypt, a name-only create, and four refusals (Let's Encrypt without an email, a bad domain, a bad `tls`, a bad email) that leave the counts of teams and memberships unchanged.
3. **The full browser suite passed:** a fresh stack (`down -v`), 2026-12-16, 76 passed and 9 skipped in 26.8 min. The skipped ones are the screenshot tests, which run only with `ZILL_E2E_SCREENSHOTS`, and About's own. The layout walk passed with the setup page in it.
4. **Screenshots** are in `apps/web/test-results/T-115/`: `team-setup-step-1-1440-{light,dark}.png` (Let's Encrypt chosen, its email filled) and `team-setup-step-2-1440-{light,dark}.png` (one developer link and `#sunrise-alerts`, 8 events). The test deletes its team, "Sunrise", afterwards.

**Follow-ups to propose (the owner decides)**

- Step 2 shows two filled primary buttons: `CreateInvite`'s "Create invite link", as on Members, and the footer's "Go to <team>". An outline "Create invite link" on setup would leave one primary per view.
- `POST /teams` trims the name after validation, so a name of spaces becomes an empty one. This was true before T-115 and is unchanged.
