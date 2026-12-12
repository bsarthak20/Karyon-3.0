# Kāryon source inventory and baseline

## Source and target

- Source framework: vanilla HTML, CSS, and JavaScript ES modules
- Target framework: React 19 with Vite
- Package directory: `/Users/shivanshisharma/Downloads/karyon 4`
- Target frontend package: `/Users/shivanshisharma/Downloads/karyon 4/frontend`
- Backend: unchanged Express, Mongoose, MongoDB, Zod, and Multer application

## Source inventory

- Landing entry: `index.html`
- Dashboard entry: `dashboard.html`
- Landing behavior: `js/landing.js`
- Dashboard behavior: `js/app.js`
- Authentication: `js/auth.js`
- Browser view cache: `js/storage.js`
- API client: `js/api.js`
- Source stylesheets: `css/style.css`, `css/dashboard.css`
- Public assets: 10 files under `public/`
- Backend route modules: `backend/src/routes/authRoutes.js`, `backend/src/routes/domainRoutes.js`
- Backend test suites: 4 suites, 27 tests

## User-facing family counts

- Landing sections: hero, inspiration/trust, problem/comparison, product preview, features, workflow, roles, analytics, security, philosophy, final CTA, footer
- Landing modals: login, signup
- Dashboard views: overview, projects, project detail
- Project tabs: board, sprints, files, activity, analytics
- Dashboard modals: new project, new task, task detail, team, danger action, owner action, file upload, sprint
- Kanban statuses: To Do, In Progress, Code Review, Testing, Completed

## Source baseline

- Runtime: Node.js v22.19.0, npm 10.9.3
- Backend Jest: 4 suites passed, 27 tests passed
- Original server: MongoDB connected and `GET /api/v1/health` returned success
- Browser landing baseline: landing and login modal captured at port 5001
- Known browser console: unauthenticated session restoration and protected workspace requests produce 401/403 responses as expected
- React browser check: Vite landing, login modal, and unauthenticated `/dashboard` redirect verified through browser automation

## Contract changes

| Contract | Source value | Target value | Why required | Alternatives considered | Validation evidence | Approval status |
|---|---|---|---|---|---|---|
| Frontend framework | Vanilla HTML/JS | React JSX + Vite | Explicit migration requirement | None | Pending build and browser parity | approved by request |
| Development command | Express serves vanilla files on 5001 | Vite dev server plus Express API proxy | React build workflow needs separate frontend tooling | Keep root Express for source and target in parallel | Pending | approved by request |
| Backend API | `/api/v1` and current cookies/CSRF | Preserved unchanged | Authentication and data compatibility | Rewrite backend auth/data (rejected) | Backend tests pending re-run | preserved |

