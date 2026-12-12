# Kāryon migration plan

## Dependency order

1. Target setup: Vite, React, Router, Three.js; React `.jsx` only.
2. Visual foundation: copy `css/style.css`, `css/dashboard.css`, and `public/`.
3. Landing: migrate all landing sections, Three.js hero, scroll reveal, counters, and auth modals.
4. Shared infrastructure: secure API client, auth context, workspace context, protected routing.
5. Dashboard shell and overview: sidebar, topbar, notifications, project navigation, overview cards.
6. Projects and tasks: project CRUD, project detail, Kanban, filters, drag/drop, task detail/comments.
7. Collaboration: sprints, files, activity, team/member management, notification actions.
8. Production: Express serves Vite `dist`, API routes remain first, SPA fallback remains after API routes.
9. Validation: backend tests, frontend build/lint, Playwright workflows, visual parity, console checks.
10. Cutover: remove or stop serving vanilla HTML after target parity approval; update docs.

## Contract changes

| Contract | Source value | Target value | Why required | Alternatives considered | Validation evidence | Approval status |
|---|---|---|---|---|---|---|
| Frontend stack | vanilla DOM | React JSX/Vite | Explicit migration | jQuery or compatibility mount (rejected) | Pending | approved by request |
| Public routes | `index.html`, `dashboard.html`, hash navigation | `/`, `/dashboard/*`, React Router | Target framework routing | Hash-only wrapper (would not meet direct route requirement) | Pending | approved by request |
| Static assets | root `css/`, `js/`, `public/` | Vite `src/styles`, copied assets | Build integration | Keep Express duplicate (not cutover-clean) | Pending | approved by request |
| API behavior | current success/envelope, cookies, CSRF | preserved | Security and data compatibility | Reimplement backend contracts (rejected) | Backend tests pending re-run | preserved |

