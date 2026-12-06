# Department Staff local demo

All departments, coverage, accounts, case material and deadlines in this demo are synthetic. The app records internal case work. External references supplied by citizens are stored as unverified. Government receipt verification and delivery require a future authorized integration.

For the fresh-intake walkthrough and source-by-source readiness assessment, see [the workflow audit](CORE-WORKFLOW-AUDIT.md).

## Run

Open two terminals in the repository and run `npm.cmd --prefix backend run demo` and `npm.cmd --prefix frontend run demo`. Open `http://localhost:5174`. The backend demo runner seeds a loopback-only, temporary MongoDB database named `civicconnect_demo` and listens on port 5001. Stopping it discards that instance.

Use `Demo-password-2026!` for these synthetic local accounts:

| Account | Use |
| --- | --- |
| official@example.test | Government Official sign-in, with code `demo-official-code`. Open Department Operations to route cases, or Team & Access to manage Department Staff. |
| dispatcher@example.test | Department Staff sign-in. Accept ordinary department offers, dispatch, review and approve estimates in assigned demo queues. |
| technician@example.test | Work synthetic electrical and works cases assigned to this account. |
| engineer@example.test | Accept a reassigned or transferred works assignment. |
| officer@example.test | Work the synthetic service case and record the outcome without an image. |
| reviewer@example.test | Work assigned Scam and Corruption reports with explicit restricted review access. |
| ordinary@example.test | Same restricted department membership, without the restricted capability. |
| citizen@example.test | Reporting citizen. See case progress, send a private information reply, confirm the outcome or reopen under the same tracking ID. |

1. As the official, open [Department Operations](http://localhost:5174/department-work), review new complaints in Routing review. To exercise an automatic offer, submit a fresh synthetic streetlight report with asset reference `DEMO-POLE-41` and confirmed coordinates 17.43, 78.41 in Hyderabad, Telangana. Accept ownership with the dispatcher account, then assign the technician.
2. As the technician, open [My Assignments](http://localhost:5174/assignments). Accept, record a blocker or progress, and submit a completion note. An optional JPEG can be downloaded through the authorized workspace.
3. As the dispatcher or official, return completion for more work or approve the outcome with a citizen-facing update. The citizen can confirm it in their complaint list or reopen it. A transfer keeps the outgoing department responsible until the receiving dispatcher accepts.
4. Try the MeeSeva case with the Demo Services queue and Case Officer. Try the two sensitive cases with the Demo Restricted queue, testing access with the reviewer and ordinary accounts.

## Configuration and data

`DEPARTMENT_WORKFLOW_JSON` is a server-side JSON array. Each entry needs a stable `id`, `label`, `version` and allowed `categories`. An entry may define elapsed-minute `deadlines` by stage (`departmentAcceptance`, `staffAcceptance`, `approval`, `resolution`) and an `escalationRecipient` capability (`dispatch` or `review`). Provision a scoped recipient for each queue. Missing clocks stay unset. The existing scheduler records one targeted internal timeline alert per eligible clock, visible to the matching queue capability and administrators. In-product notice on the citizen case appears after an independent approval.

For live automatic offers, require matching verified legacy routing, matching versioned policy (`verified: true`, `routeDepartment`, `jurisdiction`, `subtype`), confirmed coordinates matching the trusted `assetPoint` in longitude/latitude order, and an exact `assetReference`. Supply a trusted HTTPS `ownershipSource`, a future `validUntil` and an active approved receiving dispatcher. The Hyderabad pilot and uncertain cases remain in manual review. Publish a new policy version for changes. Existing offers and accepted owners keep their stored policy snapshots. Staff reassignment starts a fresh staff-acceptance clock, transfer keeps the original resolution due time, and blockers leave clocks running. Citizen reopening starts a new resolution cycle.

Approved admins create, approve and deactivate staff. Staff grants are department specific. `work` requires individual assignment. `dispatch` controls offers and individual allocation. `review` permits independent completion review. `expense` permits independent estimate approval. `restricted` must accompany the action grant for Scam or Corruption. Previous workers lose access when reassigned unless they retain an independent queue grant. Sensitive reports remain out of public feed, maps and exports available to citizens. Existing approved admins retain their repository-wide access.

No migration is required for old records. The new fields are additive and old cases keep their IDs and history. Manual enrollment starts the department workflow for an open case. Open unenrolled cases appear in the administrator routing review queue. The scheduler checks routing review and configured department clocks. New completion JPEGs are held in the complaint database and served through an authorized download, with one current image of up to 1 MB. Production rollout should use managed private evidence storage, content scanning, download audit and retention. Government integrations, statutory investigation workflows, payment processing and outbound escalation delivery are outside this demo.

## Changed areas

- Backend: user and complaint models, auth middleware and auth routes, department-work routes and policies, complaint intake and legacy action guards, dashboard privacy projection, hourly escalation and deadline processing, and isolated test/demo scripts.
- Frontend: role routing and login, shared dashboard navigation, My Assignments and Department Operations, complaint intake and citizen outcome controls.
- Verification: isolated policy and scheduler tests, browser lifecycle assertions, and desktop/mobile screenshots under `docs/screenshots`.

## Files changed for the operations refinement

| Area | Files relative to the repository root |
| --- | --- |
| Workspaces and styling | `frontend/src/pages/DepartmentWorkspace.jsx`, `frontend/src/pages/DepartmentWorkspace.css`, `frontend/src/pages/departmentQueue.js`, `frontend/src/components/DepartmentCase.jsx`, `frontend/src/components/DepartmentTeam.jsx` |
| Dashboard integration | `frontend/src/pages/AdminDashboard.jsx`, `frontend/src/layouts/DashboardLayout.jsx`, `frontend/src/components/DepartmentOutcome.jsx` |
| API and demo | `backend/routes/departmentWorkRoutes.js`, `backend/routes/complaintRoutes.js`, `backend/scripts/seed-demo.js` |
| Verification | `backend/test/department-work.test.js`, `frontend/package.json`, `frontend/test/department-queue.test.js`, `frontend/e2e/department-work.spec.js` |
| Walkthrough and images | `docs/DEPARTMENT-STAFF-DEMO.md`, `docs/screenshots/operations/` |

## Before and after screenshots

The operations refinement uses the same isolated streetlight case for the staff acceptance, independent review and citizen confirmation views. The directory and editor show synthetic staff accounts. The citizen before images come from the earlier isolated lifecycle capture. The other before images were captured before this refinement.

| View | Desktop comparison | Mobile comparison |
| --- | --- | --- |
| Department Operations | [Before](screenshots/operations/before-admin-desktop.png) · [After](screenshots/operations/after-admin-desktop.png) | [Before](screenshots/operations/before-admin-mobile.png) · [After](screenshots/operations/after-admin-mobile.png) |
| Team & Access | [Before](screenshots/operations/before-team-desktop.png) · [After](screenshots/operations/after-team-desktop.png) | [Before](screenshots/operations/before-team-mobile.png) · [After](screenshots/operations/after-team-mobile.png) |
| Staff account editor | [Before](screenshots/operations/before-editor-desktop.png) · [After](screenshots/operations/after-editor-desktop.png) | [Before](screenshots/operations/before-editor-mobile.png) · [After](screenshots/operations/after-editor-mobile.png) |
| My Assignments | [Before](screenshots/operations/before-staff-desktop.png) · [After](screenshots/operations/after-staff-desktop.png) | [Before](screenshots/operations/before-staff-mobile.png) · [After](screenshots/operations/after-staff-mobile.png) |
| Citizen outcome | [Before](screenshots/operations/before-citizen-desktop.png) · [After](screenshots/operations/after-citizen-desktop.png) | [Before](screenshots/operations/before-citizen-mobile.png) · [After](screenshots/operations/after-citizen-mobile.png) |

### Earlier workflow captures

| View | Desktop | Mobile |
| --- | --- | --- |
| My Assignments | [Staff desktop](screenshots/department-staff-desktop.png) | [Staff mobile](screenshots/department-staff-mobile.png) |
| Department Work | [Admin desktop](screenshots/department-admin-desktop.png) | [Admin mobile](screenshots/department-admin-mobile.png) |
| Citizen outcome | [Citizen desktop](screenshots/department-citizen-desktop.png) | [Citizen mobile](screenshots/department-citizen-mobile.png) |

## Validation commands

- `npm.cmd --prefix backend run test:isolated` starts temporary MongoDB and covers the existing lifecycle, verified asset routing, write conflicts, scoped API access, and one escalation record across repeated and concurrent checks.
- `npm.cmd --prefix frontend test`, `npm.cmd --prefix frontend run lint`, and `npm.cmd --prefix frontend run build` check the frontend.
- Set `$env:PLAYWRIGHT_CHANNEL='msedge'` in PowerShell and run `npm.cmd --prefix frontend run test:e2e` for the browser suite. The department-work case exercises all four categories with no external service credentials.

For the government-source findings and unresolved jurisdiction and integration questions, see [Telangana service and escalation research](TELANGANA-SERVICE-RESEARCH.md).

Verification covered 10 isolated backend tests and 6 frontend unit tests. The six-scenario Playwright regression run passed, followed by a successful two-scenario department run covering the extended lifecycle and mobile evidence recovery. Frontend lint and the production build passed. Vite reported a chunk-size warning for the existing landing-page globe bundle.
