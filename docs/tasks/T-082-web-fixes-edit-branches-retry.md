---
id: T-082
title: Fresh add forms, server edit, a branch list and Retry in the dashboard
area: web
status: in_progress
depends_on: [T-081]
---

# T-082: Fresh add forms, server edit, a branch list and Retry in the dashboard

## Goal

The owner's M16, as they see it:
- after a delete, the add forms are empty
- servers can be edited
- attaching a repository offers its branches
- a failed server or instance offers Retry

## Context

- [Decision 0008](../decisions/0008-owner-batch-2026-12-11.md), point 3: all four items. The owner approved them as written.
- **The bug, as the owner saw it:** after deleting a server or an instance, its add form showed the old values until a reload.
  - **The likely cause:** `apps/web/next.config.ts` sets `cacheComponents: true`, so Next keeps the state of pages visited earlier.
  - **Where:** `components/add-server.tsx`, `components/new-instance.tsx`, `delete-server-dialog.tsx` and `remove-instance-dialog.tsx`.
- **T-081's endpoints,** in `docs/api/openapi.json`. Regenerate the client types from it.
- `components/server-view.tsx` ("Bootstrap again"), `components/update-now.tsx` (`useUpdateNow`, a retried creation's new admin password) and `components/instance-record.tsx`.
- `components/attach-repository-dialog.tsx`: the deploy-key step after attaching.
- **The M15 kit and its rules:** [decision 0007](../decisions/0007-compact-dashboard.md) and `components/kit/`.

## Deliverables

1. **The bugs:**
   - **Reproduce first:** a browser test that fails today. It fills the add-server form, leaves, deletes a server, comes back, and expects an empty form. The same for a new instance.
   - **Then fix the cause,** not the symptom of one form. Every add form starts empty when you come to it.
   - **After a delete,** the lists and the sidebar counts are fresh without a reload.
2. **Server edit:** an Edit action on the server's page, owners and admins only, with name, address, SSH port and SSH user.
   - **"This server"** shows only the name.
   - **Before you save,** a changed address, port or user says: "Zillsh will ask you to confirm the new host key, then bootstrap again."
   - **After saving,** the server shows the same scan-and-confirm step as a new one.
   - **A changed address** also says each instance's domain must point to the new address.
   - **A 409** shows its message.
3. **The branch list,** in the attach dialog:
   - **Addons over HTTPS:** after the URL, the branch field becomes a list of the repository's branches, with the default picked.
   - **SSH:** after attaching, the deploy-key step has "I've added it", which loads the list. Picking a branch there saves it before "Deploy now".
   - **Typing a name still works** when the list fails, under the failure's message.
   - **Changing an attached repository's branch** uses the same list.
   - **Enterprise is unchanged.**
4. **Retry:** when a server's last bootstrap failed, or an instance's last update failed:
   - **A banner** at the top of its page shows the step that failed, the error's first line, and **Retry**.
   - **Retry** is "Bootstrap again" for a server, and "Update now" for an instance, including the new admin password dialog after a retried creation.
   - **Who sees Retry:** only those who may run it. Others see the banner without the button.
   - **Where the step comes from:** the run's data. If the API doesn't give the failed step, show the error alone, and say so in your Notes for an api follow-up.

## Acceptance criteria

1. **`tsc`, lint and unit tests pass.**
2. **The new browser tests pass, once,** after all the work is done:
   - the two add forms after a delete
   - a server edited (name, then address, then the confirm step)
   - the branch list for the sample repository over SSH, after authorizing its deploy key
   - Retry on a failed update
3. **The browser projects your changes touch pass, once.** Then the full browser suite once, as the last thing, as M16's single full run. Rerun only what fails.
4. **Screenshots** of the edit form, the branch list and the Retry banner, at 1440 and 768 wide, in `test-results/T-082/`.

## Out of scope

- The API (T-081).
- Retry for other jobs (settings, backups, restores).

## Notes

### What was built

- **The bug: add forms kept what was typed.** Reproduced first (381f806, before the fix): `e2e/fresh-forms.spec.ts` failed both ways, Add server still showed the deleted server's "Check connection" step and its public key, and New team kept "Half typed". The sidebar's Servers count also stayed at 0 after adding a server.
  - **Cause:** with `cacheComponents: true`, Next.js keeps the last pages visited mounted in React's `<Activity>`, hidden, with their state. Coming back to Add server by a link showed the hidden page again, as it was left. Separately, the sidebar's counts loaded once per team and on stream events, and the API sends none when a server is added or deleted.
  - **Fix, for every form page:** `FormPage` wraps its children in `FreshOnVisit` (`components/kit/fresh-on-visit.tsx`), a Fragment keyed on `useRouter().bfcacheId`. Next.js changes it on every push or replace (a link, `router.push`) and keeps it on Back and Forward and `router.refresh`. So a form starts empty whenever someone comes to it by a link, and Back still brings a draft back, as the docs' "preserving UI state" guide intends. Add server, New instance and New team moved their state into a component inside `FormPage`. The sidebar's counts load again on each navigation. New instance's Continue clears the admin password and the form before it opens the instance, so Back never shows the password again.
  - Both add forms after a delete are covered: `fresh-forms.spec.ts` for Add server and New team, and a step in `production.spec.ts`'s removal test for New instance.
- **Server edit** (`components/edit-server-dialog.tsx`): Edit in the server's page bar, owners and admins only. A dialog with Name, Host, SSH port and SSH user (This server: Name only). Save is enabled once something changed, and only changed fields are sent. A changed connection says "Zillsh will ask you to confirm the new host key, then bootstrap again.", and a changed host adds "Each instance's domain must point to the new address in DNS." Once saved, a status line says what to do next, and the connection steps show again from a fresh scan (`ConnectServer` is keyed on user@host:port). The API's refusals (409s, the name taken) show in the dialog.
- **The branch list** (`components/branch-field.tsx`: `BranchField`, `useBranchListing`, `pickBranch`):
  - HTTPS Addons: when the URL field is left, `GET …/repositories/branches?url=` lists the branches and picks the default (or the name already typed, if the list has it).
  - SSH: after Attach, the deploy key step has "I've added it", which calls `GET …/repositories/{id}/branches`. The attached branch is picked if listed, else the default. A branch picked there is saved (`PATCH {branch}`) before Deploy it, or Later, runs. That queues nothing before the first deploy.
  - When a list fails, a text field shows under the API's message. "Type a name instead" sets a list aside. A saved branch missing from the list stays in it, marked.
  - Edit on an attached repository lists its branches on open. Before the first deploy it says a new branch queues nothing, and its button says Save, not "Save and update".
  - Enterprise is unchanged: locked to the version, never listed.
- **Retry** (`components/kit/failure-banner.tsx`, `lib/run-failure.ts`): when an instance's last update failed, or a server's last bootstrap failed, a band under the record header says "The last update failed" ("The creation failed" for a creation) or "The last bootstrap failed", then the failed step and the error's first line. Retry shows only to those who may run it (`canManageInstances`, `canManageServers`). For an instance it is Update now with the failed update's module upgrade, through `useUpdateNow`, so a retried creation shows the new admin login. For a server it is Bootstrap again. The banner goes once a new run starts.
- **`server_not_ready`:** every action that can get it (Update now, Retry, Deploy it, backups, restores, settings) already shows the API's message through `apiErrorMessage`, `orThrow` or `fieldErrors`. A unit test covers it on a retried creation.
- The web brief notes why `FormPage` starts fresh and the failure banner.

### Decisions

- **The failed step and error come from the run's log.** The API gives neither: `currentStep` is set only while a run is running, and the error isn't stored. `lib/run-failure.ts` reads the last 64 KiB of the log, as the engine's `run-error.ts` does for alerts. It finds the last Ansible `fatal: … FAILED!/UNREACHABLE!` line not followed by `...ignoring`, the task header before it, and the first line of its `msg`, or the last line of stderr when `msg` is generic. Zillsh's own lines ("Zillsh could not run the playbook: …", "Interrupted: …") give the error with no step. When nothing matches, the banner says "The run failed: see its log." An instance's layout fetches the tail only when its latest update failed. A server's page already has the run's log.
- Edit is a page-bar secondary action that opens a dialog, beside the primary action. It is not a form page: it changes four fields of a record that has its own page.
- The field is labeled "Host", as in Add server; the task says "address".
- The deploy key step's button keeps its label, "Deploy it"; the task says "Deploy now".
- A branch picked after "I've added it" is saved when Deploy it or Later is clicked, not on each pick: one PATCH, and nothing saved if the dialog is closed another way.
- The HTTPS list loads when the URL field is left, not while typing.

### Follow-ups for other areas

- **api:** put the failed step and the error's first line on `UpdateDto` and `RunDto`, for example `failedStep` and `error`. The engine already works them out (`runError`) for notifications. The web would then drop `lib/run-failure.ts` and the extra log request.
- **api:** send a `changed` frame on the stream when a server is added or deleted, as one follows an edit. The sidebar reloads its counts on each navigation for now, which also covers this.

### Checks

FULL_SUITE_PLACEHOLDER
