# Kāryon — Complete Technical Documentation and Viva Guide

> **Evidence and safety note.** This guide describes the checked-out source, package manifests, and tests. The backend `.env` was deliberately not read. No seed script, migration, or database write was run for this documentation. Live smoke checks included health, CSRF, and public aggregate endpoints; only connection status is reproduced, not tokens or record counts. “Implemented” means visible in code; “verified” is reserved for behavior covered by tests or a direct, safe runtime check.

## Table of contents

1. [Executive summary](#1-executive-summary)
2. [Problem statement and objectives](#2-problem-statement-and-objectives)
3. [Technology stack](#3-technology-stack)
4. [Project structure](#4-project-structure)
5. [Architecture and request lifecycle](#5-architecture-and-request-lifecycle)
6. [Frontend architecture](#6-frontend-architecture)
7. [Backend architecture and Express](#7-backend-architecture-and-express)
8. [API endpoint catalogue](#8-api-endpoint-catalogue)
9. [MongoDB and Mongoose data model](#9-mongodb-and-mongoose-data-model)
10. [Authentication, authorization, and security](#10-authentication-authorization-and-security)
11. [Uploads, downloads, and Multer](#11-uploads-downloads-and-multer)
12. [Data-flow examples](#12-data-flow-examples)
13. [Feature-to-code mapping](#13-feature-to-code-mapping)
14. [Testing and quality assurance](#14-testing-and-quality-assurance)
15. [Setup and execution](#15-setup-and-execution)
16. [Limitations and improvement opportunities](#16-limitations-and-improvement-opportunities)
17. [Beginner's module guide](#17-beginners-module-guide)
18. [Viva question bank](#18-viva-question-bank)
19. [Glossary](#19-glossary)
20. [One-page revision sheet](#20-one-page-revision-sheet)
21. [Two-minute project explanation](#21-two-minute-project-explanation)
22. [Five-minute presentation script](#22-five-minute-detailed-project-presentation-script)
23. [Likely evaluator follow-ups](#23-likely-evaluator-follow-ups)

---

## 1. Executive summary

Kāryon is a browser-based project/work management application. Its existing UI is plain HTML, CSS, and browser JavaScript; there is no React, Vue, or frontend build pipeline. A Node.js ES-module application uses Express for the API and also serves the HTML, CSS, JavaScript, and image assets. Mongoose stores application records in MongoDB. The configured local port is **5001**.

The UI presents an overview, projects, a task Kanban board, task comments, sprints, notifications, project members, project files, and project analytics. The backend contains routes/models for organizations, teams, activity, and more. Not every backend route has a corresponding control in the current UI: for example, organization-level Team CRUD, profile editing, comment editing/deletion, and sprint start/complete endpoints have backend implementations but are not exposed through the UI's current `DB` API wrapper.

Authentication uses bcrypt-hashed passwords, short-lived JWT access tokens in HttpOnly cookies, random opaque refresh tokens whose HMAC hashes are stored in MongoDB, and a readable double-submit CSRF cookie for state-changing requests. Authorization checks organization membership and project visibility/membership in server-side helpers.

File uploads are genuinely implemented with Multer disk storage, MIME/extension filtering, a content-type check, and MongoDB metadata. Local disk storage is not a durable multi-instance production file store.

During the latest QA run, the E2E app served on port 5002 against an isolated local MongoDB replica set; `/api/v1/health` returned `status: ok` and `database: connected`. The backend suite passed **27 tests in 4 suites**, and the Playwright browser suite passed **4 tests**. The browser suite uses a disposable, uniquely named `karyon_e2e_*` database and does not connect to Atlas. `npm audit` reported **6 low-severity advisories** through Jest's `deepmerge` dependency; the available forced fix would downgrade Jest to a breaking version and was not applied.

## 2. Problem statement and objectives

The product's stated goal is to centralize project execution that otherwise gets split across tasks, projects, teams, conversations, files, and progress reporting. Its technical objective is to let authenticated users work in organization-scoped projects, manage tasks and sprints, collaborate through comments/notifications, and retain records in MongoDB rather than treating browser storage as the source of truth.

This is not a claim that every marketing or UI idea is a complete backend workflow. Feature status is mapped to code and checked tests in [Feature-to-code mapping](#13-feature-to-code-mapping).

## 3. Technology stack

| Name | Category | Installed? | Actually used? / location | Purpose and project benefit | Alternative and trade-off | Short viva answer |
|---|---|---:|---|---|---|---|
| Node.js (runtime observed: v22.19.0) | Runtime | Yes | Backend; `backend/src/server.js` | Runs the JavaScript server and asynchronous I/O. | A JVM or .NET server changes language/runtime and ecosystem. | “Node runs the ES-module backend and handles HTTP and database I/O.” |
| Express 4 | Backend | Yes | `backend/src/app.js`, `backend/src/routes/` | Routing, middleware, static assets, request/response lifecycle. | Fastify offers a different performance/schema model; migrating changes plugins and route conventions. | “Express composes middleware and API routes around the Node HTTP server.” |
| HTML5 | Frontend | Browser-native | `index.html`, `dashboard.html` | Structure, forms, navigation, modal and dashboard markup. | A component framework adds abstraction/build tooling but is not needed to render these pages. | “The UI is document-based HTML served directly by Express.” |
| CSS3 | Frontend | Browser-native | `css/style.css`, `css/dashboard.css` | Visual system, responsive layout, transitions, reduced-motion handling. | Utility CSS/framework could improve standardization but adds dependency/conventions. | “Two stylesheets style landing and dashboard pages, including responsive breakpoints.” |
| Vanilla JavaScript | Frontend | Browser-native | `js/api.js`, `storage.js`, `auth.js`, `landing.js`, `app.js` | DOM events, fetch calls, state cache, rendering, auth. | React/Vue bring component/state tooling but would require a migration/build pipeline. | “The existing UI stays vanilla JS; browser code calls the API and renders DOM.” |
| Three.js r128 | Frontend visualization | CDN, not npm | `index.html` script tag; `js/landing.js:initThreeHero` | Optional WebGL wireframe/particle hero. It is not the task-charting library. | CSS/SVG keeps the hero simpler but loses the 3D effect. CDN use requires connectivity and a CSP allowance. | “Three.js is loaded from CDN only for the landing-page hero.” |
| MongoDB / Atlas | Database service | External service | `backend/src/config/database.js`, `.env` reference | Persists users, organizations, projects, work items, and collaboration records. | PostgreSQL gives relational constraints and joins; the app currently models references in MongoDB. | “MongoDB is the persistent document database; the configured Atlas deployment is external.” |
| Mongoose | ODM | Yes | `backend/src/models/*.js`, controllers and services | Schemas, validation, references, queries, serialization, connection. | Official MongoDB driver provides lower-level control but would require hand-written mapping/validation. | “Mongoose maps JavaScript models to MongoDB collections and validates documents.” |
| Zod | Validation | Yes | `backend/src/validators/*.js`, middleware | Parses and constrains body/query data before controller operations. | Joi or JSON Schema are alternatives with different ergonomics/ecosystem. | “Zod schemas reject malformed API input and provide structured errors.” |
| bcryptjs | Password security | Yes | `sessionService.js`, `authController.js`, seed | Hashes and verifies passwords using work factor 12. | Native bcrypt may be faster but requires native build dependencies. | “The application stores password hashes, never the submitted password.” |
| jsonwebtoken | Authentication | Yes | `utils/security.js`, `middleware/auth.js` | Signs/verifies short-lived access JWTs. | Opaque access sessions simplify revocation but require a database lookup; this app already checks a session record. | “JWT carries a signed user/session reference; it is signed, not encrypted.” |
| `cookie-parser` | Middleware | Yes | `app.js` | Populates `req.cookies` for auth and CSRF middleware. | Manual cookie parsing is error-prone. | “It parses cookies so authentication can read the HttpOnly session cookie.” |
| `cors` | HTTP policy | Yes | `app.js` | Allows the configured exact origin and credentialed API calls. | Same-origin-only can avoid CORS entirely; CORS is useful for a separately hosted UI. | “It allows only the configured frontend origin and credentials.” |
| Helmet | HTTP security headers | Yes | `app.js` | Sets headers and custom CSP directives. | Manually managing headers risks omissions; CSP still needs compatibility review. | “Helmet supplies security headers; CSP also permits the selected font and Three.js CDNs.” |
| `express-rate-limit` | Abuse resistance | Yes | `authRoutes.js` | Limits login to 10 attempts/15 min and registration to 5/hour using the default in-process store. | A shared Redis store is appropriate for horizontally scaled instances. | “Auth endpoints have per-process rate limits; production clustering needs a shared store.” |
| Multer | Multipart upload | Yes | `domainRoutes.js`, upload controller | Accepts one file, checks extension/MIME allowlist and writes it to disk. | Direct-to-object-storage uploads scale better but require a storage integration. | “Yes: Multer processes the real project file upload route and uses disk storage.” |
| `file-type` | File validation | Yes | `collaborationController.js` | Detects binary file signatures after upload. | A dedicated antivirus/content-scanning pipeline offers deeper inspection. | “It checks file contents against the claimed MIME for recognized binary formats.” |
| `dotenv` | Configuration | Yes | `config/env.js`; seed script | Loads backend `.env` into process environment without hard-coding live connection values. | Environment injection from a deployment platform avoids local files. | “dotenv loads local configuration; secrets stay server-side.” |
| Morgan | Logging | Yes | `app.js` | HTTP request logs in dev/combined production format. | Structured loggers support richer fields and correlation IDs. | “Morgan logs requests; it is not an application tracing system.” |
| Jest | Testing | Yes (dev) | `backend/package.json`, `backend/src/tests/` | Executes unit/HTTP tests in-band. | Node's built-in runner could reduce dependencies but require test changes. | “Jest runs the current two test suites.” |
| Supertest | HTTP testing | Yes (dev) | `api.test.js` | Exercises Express without a real listening socket. | Browser E2E tools test more layers but are not configured here. | “Supertest sends test requests directly to the Express app.” |
| Nodemon | Development | Yes (dev) | `npm run dev` | Restarts Node on file changes. | `node --watch` is built-in on supported Node versions but behaves differently. | “Nodemon is the dev launcher; production uses `npm start`.” |
| cross-env | Test scripts | Yes (dev) | `backend/package.json:test` | Sets test environment variables portably. | Native platform-specific shell syntax is less portable. | “It makes the Jest script's environment setup cross-platform.” |
| npm / lockfile | Package management | Yes | `backend/package.json`, `package-lock.json` | Installs and locks backend dependency graph. | pnpm/yarn use different lock formats; no root frontend package exists. | “npm manages the backend dependencies; the frontend itself has no bundler manifest.” |
| Jest transitive `deepmerge` | Test dependency | Present transitively | `npm audit` reports it through `jest-config` | No direct application role; audit reports a prototype-poisoning advisory in this dependency path. | Resolve through a compatible patched Jest/dependency graph. | “It is a transitive test-tool finding, not an application runtime library I call directly.” |

### Package classification notes

- The backend dependencies are in `backend/package.json`; installed versions were observed with `npm ls --depth=0`. There is no root `package.json`, frontend bundler, frontend package manifest, or build step.
- All listed backend production dependencies have imports in source. The direct runtime packages include Express/Mongoose plus security, parsing, validation, upload, and logging utilities.
- Development dependencies are `cross-env`, Jest, Nodemon, and Supertest. They are not required to serve the production app.
- Three.js is an external script URL in `index.html`, not an npm dependency. No chart library is installed; dashboard charts use SVG/DOM/CSS.
- Browser `fetch`, `FormData`, `Headers`, `URLSearchParams`, `requestAnimationFrame`, drag-and-drop, and DOM APIs are platform features, not npm dependencies.

## 4. Project structure

```text
Karyon/
├── README.md
├── index.html                         Landing page and auth modals
├── dashboard.html                     Workspace/dashboard DOM and modals
├── css/
│   ├── style.css                      Landing page styling and responsive rules
│   └── dashboard.css                  Dashboard, board, modal, and responsive styling
├── js/
│   ├── api.js                          Fetch client, CSRF, cookie credentials, refresh retry
│   ├── auth.js                         Signup/login/session restore/logout facade
│   ├── storage.js                      API-hydrated in-memory cache (not browser persistence)
│   ├── landing.js                      Landing animation, forms, counters
│   └── app.js                          Dashboard navigation, DOM rendering, interactions
├── public/                             Logo and favicon assets
└── backend/
    ├── package.json                    Scripts, direct dependencies, Jest configuration
    ├── package-lock.json               npm dependency lock
    ├── .env.example                    Placeholder configuration names/defaults only
    ├── .gitignore                      Excludes .env, node_modules, coverage, upload data
    ├── uploads/                        Local upload destination; .gitkeep plus ignored data
    └── src/
        ├── app.js                      Express middleware, public endpoints, routes, static UI
        ├── server.js                   Fail-fast DB startup, HTTP listener, graceful shutdown
        ├── config/
        │   ├── env.js                  dotenv + Zod configuration checks
        │   └── database.js             Mongoose connect/disconnect
        ├── constants/domain.js         Statuses and role enums
        ├── controllers/                Auth, workspace/project, task, sprint, collaboration handlers
        ├── middleware/
        │   ├── auth.js                 Access-cookie/JWT/session verification
        │   ├── csrf.js                 CSRF issuance and double-submit checking
        │   └── validate.js             Zod body/query and ObjectId checks
        ├── models/
        │   ├── identity.js             User, organization, membership, refresh session
        │   ├── work.js                 Project, task, sprint, team
        │   └── collaboration.js        Comment, notification, activity, project file metadata
        ├── routes/
        │   ├── authRoutes.js            Auth routes, login/register rate limits
        │   └── domainRoutes.js          Authenticated organization/work/project APIs and Multer config
        ├── scripts/seed.js               Explicit development fixture upserts; not run in this analysis
        ├── services/
        │   ├── sessionService.js        Registration/session lifecycle/refresh rotation
        │   └── domainService.js         Authorization helpers, notifications/activity, serializers
        ├── tests/
        │   ├── api.test.js              Express HTTP, auth boundary, CSRF, validation, static assets
        │   └── domainService.test.js     Legacy DTO/ObjectId serialization regressions
        ├── utils/
        │   ├── errors.js                AppError, async wrapper, success and error responses
        │   └── security.js              JWT, HMAC, cookie flags and TTL conversion
        └── validators/
            ├── auth.js                  Registration/login/profile/password schemas
            └── domain.js                Project/task/sprint/team/comment schemas
```

The workspace also contains a screenshot asset and an ignored local PDF upload. The guide does not inspect or reproduce either file's contents. Generated `node_modules` is intentionally excluded.

### Important file responsibilities and dependencies

| File(s) | Responsibility and key exports/functions | Important callers/dependents |
|---|---|---|
| `backend/src/server.js` | Loads config, connects MongoDB before listening, creates HTTP server, closes server and DB on SIGINT/SIGTERM. | npm `dev`/`start` scripts. |
| `backend/src/app.js` | Helmet/CSP, CORS, JSON, cookies, Morgan, CSRF, health/stats, routers, static assets, 404/errors. | `server.js`; Supertest imports it directly. |
| `backend/src/config/env.js` | `getConfig()` validates environment variables and required configuration. | App, security, upload, server, database bootstrap. |
| `backend/src/config/database.js` | `connectDatabase()` and `disconnectDatabase()`. | Server and explicit seed script. |
| `backend/src/routes/authRoutes.js` | Auth route map; login/register throttles and request validators. | Auth controllers and middleware. |
| `backend/src/routes/domainRoutes.js` | Protected route map; Multer disk config, extension/MIME allowlist. | Workspace/task/sprint/collaboration controllers. |
| `backend/src/controllers/authController.js` | HTTP handlers for auth, profile, password, org list. | `authRoutes.js`; session service. |
| `backend/src/services/sessionService.js` | Account creation transaction, bcrypt login, cookie issuance, refresh rotation/revocation. | Auth controller and auth middleware. |
| `backend/src/utils/security.js` | JWT signing/verification, refresh-token HMAC, cookie options. | Session service, auth middleware, CSRF. |
| `backend/src/middleware/auth.js` | `requireAuth`: validates access claim and active database session/user. | Protected auth routes and all domain routes. |
| `backend/src/middleware/csrf.js` | Issues a nonce and compares cookie/header in constant time on unsafe methods. | Global middleware, auth route. |
| `backend/src/middleware/validate.js` | `validateBody`, `validateQuery`, ObjectId param validation. | Both route modules. |
| `backend/src/services/domainService.js` | `requireOrganization`, `requireProject`, `requireTask`, activity/notification helpers, `legacy*` output serializers. | Domain controllers. |
| `backend/src/controllers/workspaceController.js` | Workspace hydration; org/project/team/membership handlers; project archive and summary. | Domain routes; reads/writes identity/work/collaboration models. |
| `backend/src/controllers/taskController.js` | Task list/create/update/archive/status/assignee/order/activity. | Domain routes; domain service and work/collaboration models. |
| `backend/src/controllers/sprintController.js` | Sprint CRUD and planned→active→completed transitions. | Domain routes; work model. |
| `backend/src/controllers/collaborationController.js` | Comments, mentions, notifications, project files, downloads, activity. | Domain routes; Multer and models. |
| `backend/src/models/*.js` | Mongoose schemas, validators, indexes, references, model exports. | Controllers and services. |
| `backend/src/validators/*.js` | Zod schemas for route payloads/query. | Route middleware/controllers. |
| `backend/src/utils/errors.js` | `AppError`, `asyncHandler`, response envelope, error mapping. | All controllers and app. |
| `js/api.js` | Central `Api` client, CSRF acquisition, credentials, refresh-on-401, JSON/FormData. | `auth.js`, `storage.js`, landing/dashboard scripts. |
| `js/storage.js` | `DB` in-memory view state, hydration from `/workspace`, action wrappers and refresh. | `auth.js`, `app.js`. |
| `js/auth.js` | `Auth` validation, API login/register, restore session, logout. | Landing and dashboard. |
| `js/landing.js` | Landing-page DOM behaviors, Three.js hero, public stats, auth forms. | `index.html`. |
| `js/app.js` | `App` dashboard controller, DOM rendering, drag/drop, task/project/sprint/file/comment/notification flows. | `dashboard.html`, `DB`, `Auth`. |

## 5. Architecture and request lifecycle

### System architecture

```mermaid
flowchart LR
  Browser["Browser: index.html / dashboard.html"]
  UI["Vanilla JS UI and in-memory DB cache"]
  API["Api fetch client"]
  Express["Express app on Node.js :5001"]
  Auth["Auth / CSRF / validation middleware"]
  Controllers["Route controllers"]
  Services["Session and domain services"]
  Models["Mongoose models"]
  Atlas[("MongoDB Atlas")]
  Disk[("backend/uploads or UPLOAD_DIR")]
  Browser --> UI --> API --> Express
  Express --> Auth --> Controllers
  Controllers --> Services
  Controllers --> Models --> Atlas
  Controllers --> Disk
  Express --> Browser
```

### Request lifecycle

1. A page event handler in `js/landing.js` or `js/app.js` calls `Auth`, `DB`, or `Api`.
2. `Api` builds a URL from `window.KARYON_CONFIG.apiBaseUrl` if supplied; otherwise it uses the current page origin and `/api/v1`.
3. The client sends cookies with `credentials: 'include'`. For a state-changing method it obtains/uses the CSRF cookie and adds `X-CSRF-Token`.
4. Express applies security headers, CORS, JSON parsing, cookie parsing, request logging, and global CSRF validation.
5. The route applies authentication, path/query/body validation, then invokes a controller.
6. A controller asks domain helpers to authorize tenant/project/task access, then uses Mongoose to read/write MongoDB. Some handlers record activity or create notifications alongside the main write.
7. `success()` returns `{ success, data, message }`; the error middleware maps validation/database/domain exceptions to `{ success: false, error: { code, message, details } }`.
8. The API client unwraps `data`; `DB.initialize()` reloads the authorized workspace into JavaScript memory and `App` re-renders affected DOM.

There is a logical UI/API boundary, but **not a separate runtime frontend server**: Express serves both pages and API, normally on the same origin. The current standard URL is `http://localhost:5001`.

### Frontend-to-backend interaction

```mermaid
sequenceDiagram
  participant U as User
  participant P as Browser page / App
  participant DB as In-memory DB facade
  participant API as Api client
  participant E as Express
  participant M as Mongoose
  participant D as MongoDB
  U->>P: Submit action / drag task
  P->>DB: createTask or updateTaskStatus
  DB->>API: POST/PATCH /api/v1/...
  API->>E: fetch with cookies and CSRF header
  E->>E: CORS, CSRF, auth, validation
  E->>M: authorized controller query/write
  M->>D: CRUD operation
  D-->>M: document/result
  M-->>E: result
  E-->>API: JSON success/error envelope
  API-->>DB: unwrapped data
  DB->>API: GET /workspace
  API->>E: refresh UI snapshot
  E-->>DB: serialized workspace data
  DB-->>P: update in-memory state
  P-->>U: render refreshed DOM
```

The UI uses a single authorized workspace hydration endpoint for its in-memory model, then refreshes that snapshot after several writes. The backend also has narrower paginated task and notification endpoints, but not all UI reads use them.

### Authentication and refresh lifecycle

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant DB as MongoDB
  B->>A: GET /auth/csrf
  A-->>B: readable CSRF cookie + token body
  B->>A: POST /auth/login with CSRF header
  A->>DB: find user, compare bcrypt hash
  A->>DB: create refresh session with HMAC token hash
  A-->>B: HttpOnly access JWT + HttpOnly opaque refresh cookie
  B->>A: protected request with access cookie
  A->>DB: verify session id, user, unrevoked and unexpired
  A-->>B: authorized response
  Note over B,A: On a 401 the client tries POST /auth/refresh once
  B->>A: refresh cookie + CSRF header
  A->>DB: atomically revoke old session token hash
  A->>DB: create new session and issue new cookies
  A-->>B: new access and refresh cookies
```

### Upload lifecycle

```mermaid
sequenceDiagram
  participant UI as Dashboard
  participant API as Api.upload
  participant R as Authenticated Express route
  participant M as Multer and content checks
  participant FS as Upload directory
  participant DB as MongoDB
  UI->>API: FormData field "file"
  API->>R: POST /projects/:projectId/files
  R->>R: authorize project write
  R->>M: enforce one file, limit and allowed extension/MIME
  M->>FS: random UUID filename + original extension
  M->>M: file-type signature or plain text check
  M->>DB: create ProjectFile metadata
  DB-->>UI: serialized metadata
  UI->>API: GET /files/:fileId/download
  API->>R: cookie-authenticated download request
  R->>DB: load metadata and reauthorize project
  R->>FS: stream as attachment
```

### Error flow

```mermaid
flowchart TD
  Req[Request] --> Middleware[Middleware / route validation]
  Middleware -->|valid| Handler[Async controller]
  Middleware -->|error| Catch[asyncHandler or Express next]
  Handler -->|success| Envelope[success JSON envelope]
  Handler -->|throws/rejects| Catch
  Catch --> Map[errorHandler maps Zod, Cast, Multer, Mongoose, duplicate key]
  Map --> Client[JSON error envelope with status/code/details]
```

`asyncHandler` forwards rejected promises through `next(error)`. Database connection startup is awaited before the server listens; failure gives a generic error without printing the URI. Runtime DB disconnection/error events are logged, and `/api/v1/health` reports the Mongoose ready state. The code does not add a process restart policy or a generalized outage circuit breaker.

## 6. Frontend architecture

### Pages and organization

- `index.html`: landing page, navigation, product sections, public statistic counters, signup/login modals. The external Three.js CDN is loaded before the app scripts.
- `dashboard.html`: single dashboard shell with overview/projects/project detail, tabs, task detail, team/file/sprint modals, notification panel, toast area.
- `css/style.css`: landing typography, hero, cards, transitions and mobile layout. Includes reduced-motion support and responsive media queries.
- `css/dashboard.css`: workspace shell, navigation, project/task board, tabs, dialogs, activity and responsive breakpoints.
- `js/landing.js`: page animations/reveals/counters and forms. A failure loading public stats displays em dashes; a failed background session restore sets a global availability flag rather than showing a dedicated error.
- `js/app.js`: dashboard navigation and rendering. Task cards use native HTML drag/drop; `moveTask()` persists status before rendering the refreshed cache.
- `js/api.js`: shared HTTP client; wraps JSON requests, sends `FormData` for uploads, and implements a single-flight refresh promise to avoid parallel refresh calls.
- `js/storage.js`: `DB.state` in memory. `initialize()` calls `/workspace`; write helpers often call `initialize()` again. It intentionally does not store application records in `localStorage` or `sessionStorage`.
- `js/auth.js`: basic client form checks plus API login/register; server validation remains authoritative.

Business records come from the API and MongoDB. The in-memory cache is not durable; a reload restores identity through `/auth/me` and rehydrates `/workspace`. No business-record browser storage was found.

### Current UI behavior versus API surface

The visible UI calls public stats, auth endpoints, `/workspace`, project create, task create/status, sprint create, comments create, project member add/remove/leave, organization leave, file upload, and notification mark-read operations. It renders comments, file links, activity, projects, tasks, sprint summaries and notifications from the workspace snapshot.

The backend exposes more than the UI wrapper calls. In particular, task CRUD/edit/assignee/position endpoints, organization Team CRUD, notification list/delete endpoints, file deletion, comment edit/delete, profile preferences, project updates/archive, and sprint transitions exist server-side. Do not equate “route exists” with “button/interaction is fully wired.”

### Rendering and safety

The dashboard uses DOM templates and direct `innerHTML` rendering; user-derived visible text is commonly escaped with `escapeHtml()`. Some enum/number values are interpolated directly as UI-generated fields. Treat escaping and server validation as ongoing security obligations, especially when adding render paths. No frontend framework, template compiler, charting package, browser test harness, or frontend minifier is configured.

Three.js powers only the marketing hero canvas. The sprint progress graph is hand-built SVG; task analytics bars and tables are direct DOM/CSS. Animation checks `prefers-reduced-motion` for the WebGL scene and CSS also contains reduced-motion handling.

## 7. Backend architecture and Express

### Startup and configuration

1. `npm run dev` executes `nodemon src/server.js`. `npm start` runs plain Node.
2. `config/env.js` loads `backend/.env`, validates with Zod, defaults `PORT` to `5001` and `FRONTEND_ORIGIN` to `http://localhost:5001`, and requires both token secrets. The executable server additionally requires `MONGODB_URI`.
3. `server.js` awaits `connectDatabase(uri)` before creating/listening on the HTTP server. A MongoDB startup failure prevents listening.
4. `app.js` creates Express, disables `x-powered-by`, installs Helmet/CSP, exact-origin credentialed CORS, JSON parser (1 MB), cookie parser, Morgan and CSRF middleware.
5. Public health and aggregate stats endpoints are mounted, followed by auth and protected domain routers. Static routes serve the existing pages and `/css`, `/js`, `/public`; the upload directory is not mounted as a public static directory.
6. The fallback returns JSON 404. The centralized error handler formats errors.
7. On SIGINT/SIGTERM, the server closes, disconnects Mongoose, then exits.

`req` represents request data (params, parsed body, cookies, headers, validated values, `user`); `res` sets status, headers/cookies, and sends JSON/files; `next` passes control or an error to Express. A router groups HTTP methods and paths; controller code coordinates validation results and service/model behavior; service functions centralize reusable policy and mappings.

Development config uses Morgan's concise `dev` format and local non-secure cookies by default. Test config is set by the npm script, including test-only signing secrets and frontend origin; tests import the app without starting `server.js`, so health reports a disconnected database. Production requires secure cookies, uses combined Morgan logging, and suppresses internal 500 messages. There is no separate front-end build config or deployment manifest in the inspected tree.

### Three concrete API traces

**Registration — `POST /api/v1/auth/register`**

- `authRoutes.js` applies an in-memory 5/hour rate limit, then `registerSchema`, then `authController.register`.
- Global CSRF middleware runs before routes. The browser first fetches `/auth/csrf`, then sends the CSRF cookie and matching header.
- `sessionService.registerUser()` lowercases email, rejects an existing account, hashes the password at bcrypt cost 12, and uses a MongoDB session transaction to create a user, an organization, and an active Owner membership.
- `createWorkspaceSession()` creates a random opaque refresh token, stores only its HMAC hash, creates a signed access JWT, and sets HttpOnly cookies.
- Returns 201 with a success envelope; uniqueness conflict becomes 409; invalid body 400; wrong Origin/CSRF 403; rate limit rejects excessive attempts.

**Project creation — `POST /api/v1/organizations/:organizationId/projects`**

- Enters the domain router after `router.use(requireAuth)`.
- Validates the organization ObjectId and `projectCreateSchema`.
- `workspaceController.createProject()` checks active org membership and rejects Viewer role, then creates the project (including creator as Project Manager) and an activity record.
- `legacyProject()` maps MongoDB IDs into the frontend's string-ID shape. Returns 201. Inactive/nonmember organization access is hidden as 404; Viewer write is 403; malformed ID/input is 400.

**Task create/status — `POST /api/v1/projects/:projectId/tasks`, `PATCH /api/v1/tasks/:taskId/status`**

- Authenticated router validates body; task create checks `requireProject(..., {write:true})`, validates assignee is a project member, persists organization/project/creator and fields, records activity, and may notify the assignee.
- Status change calls `requireTask()` (which re-authorizes through the task's project), validates allowed enum, writes status/completion timestamp, records activity and may notify assignee.
- Both return serialized task data; project membership/Viewer restrictions are enforced server-side. Task archive uses a soft `archivedAt` rather than a hard delete.

## 8. API endpoint catalogue

All paths below are relative to `/api/v1`. Unless marked public, auth routes are guarded individually and the entire domain router applies `requireAuth`. Body/query validators are shown where applied in `domainRoutes.js`/`authRoutes.js`.

### Public and authentication

| Method and path | Access | Handler / behavior |
|---|---|---|
| `GET /health` | Public | Mongoose ready-state check; returns status and connected/disconnected, no URI. |
| `GET /public/stats` | Public | Counts organizations/projects/tasks across the database; no user scope. |
| `GET /auth/csrf` | Public | Issues CSRF token cookie/body. |
| `POST /auth/register` | Public + rate limit | Zod registration schema; creates user/org/membership and session. |
| `POST /auth/login` | Public + rate limit | Login schema; authenticates and issues cookies. |
| `POST /auth/refresh` | Refresh cookie + CSRF | Rotates persisted refresh session and cookies. |
| `POST /auth/logout` | CSRF; no access auth required | Revokes presented refresh token, clears cookies. |
| `POST /auth/logout-all` | Auth + CSRF | Revokes all active refresh sessions. |
| `GET /auth/me` | Auth | Returns safe user and organizations. |
| `PATCH /auth/me` | Auth + CSRF + profile schema | Updates name/job title/preferences. |
| `PATCH /auth/change-password` | Auth + CSRF + password schema | Checks current password, hashes replacement, revokes sessions. |
| `GET /auth/organizations` | Auth | Lists active organizations and roles. |

### Organizations, teams, projects, tasks, collaboration

| Method and path | Handler / important guard |
|---|---|
| `GET /workspace` | Hydrates authorized workspace snapshot. |
| `GET /organizations` | Current user's organizations. |
| `POST /organizations` | Validated organization creation, transaction. |
| `GET/PATCH /organizations/:organizationId` | Membership required; update limited to Owner/Admin. |
| `GET /organizations/:organizationId/members` | Active member list. |
| `PATCH /organizations/:organizationId/members/:userId` | Zod role schema, Owner/Admin checks. |
| `DELETE /organizations/:organizationId/members/:userId` | Owner/Admin; protects Owner/self; removes access and project/team assignments. |
| `POST /organizations/:organizationId/invitations/accept` | Authenticated account accepts its own pending invitation; activates organization membership only. |
| `POST /organizations/:organizationId/leave` | Removes current membership; Owner cannot leave. |
| `GET/POST /organizations/:organizationId/projects` | Lists visible projects / creates validated project. |
| `GET/POST /organizations/:organizationId/teams` | Lists / creates organization teams. |
| `PATCH /organizations/:organizationId/teams/:teamId` | Validated team update. |
| `GET/PATCH/DELETE /teams/:teamId` | Team detail/update/delete. |
| `POST/DELETE /teams/:teamId/members[/:userId]` | Team member management, org role and active membership checks. |
| `GET/PATCH /projects/:projectId` | Detail/update with project authorization. |
| `DELETE /projects/:projectId`; `POST /projects/:projectId/archive` | Soft archive; manager authorization. |
| `GET /projects/:projectId/summary` | Task counts/progress. |
| `GET /projects/:projectId/members` | Project membership. |
| `GET/POST /projects/:projectId/invitations` | Lists invitation history / creates a pending project invitation; creation never changes project membership. |
| `POST /projects/:projectId/members` | Compatibility alias for creating a pending project invitation; membership is created only on acceptance. |
| `GET /invitations` | Authenticated recipient's invitation inbox and history. |
| `POST /invitations/:invitationId/accept` | Recipient-only acceptance; transactionally changes invitation status and creates project membership. |
| `POST /invitations/:invitationId/decline` | Recipient-only decline; does not create membership. |
| `DELETE /invitations/:invitationId` | Authorized project manager revokes a pending invitation and notifies the recipient. |
| `DELETE /projects/:projectId/members/:userId` | Remove a project member without deleting project history. |
| `POST /projects/:projectId/leave` | Leave project; owner cannot leave. |
| `GET /projects/:projectId/activity` | Project activity with bounded limit. |
| `GET /projects/:projectId/files` | Project file metadata. |
| `POST /projects/:projectId/files` | Auth, project write authorization, Multer single `file` upload. |
| `GET /projects/:projectId/tasks` | Validated filters/search/page/limit; paginated. |
| `POST /projects/:projectId/tasks` | Validated task create. |
| `GET/PATCH/DELETE /tasks/:taskId` | Read/update/soft archive. |
| `PATCH /tasks/:taskId/status` | Status enum transition/write. |
| `PATCH /tasks/:taskId/assignee` | Assignee must be a project member. |
| `PATCH /tasks/:taskId/position` | Position and optional status, used for ordering/board movement. |
| `GET /tasks/:taskId/activity` | Task activity, max 50. |
| `GET/POST /tasks/:taskId/comments` | List/add comment; create can record mentions/notifications. |
| `GET/POST /projects/:projectId/sprints` | List/create; sprint manager and same-project task checks. |
| `GET/PATCH/DELETE /sprints/:sprintId` | Read/update/delete with project authorization. |
| `POST /sprints/:sprintId/start` | Planned→active transition. |
| `POST /sprints/:sprintId/complete` | Active→completed transition. |
| `PATCH/DELETE /comments/:commentId` | Update own / delete own or admin comment. |
| `GET /notifications` | Paginated notifications for current recipient. |
| `GET /notifications/unread-count` | Current recipient count. |
| `PATCH /notifications/:notificationId/read` | Mark only recipient's notification read. |
| `PATCH /notifications/read-all` | Mark current recipient's notifications read. |
| `DELETE /notifications/:notificationId` | Delete only recipient's record. |
| `GET /files/:fileId` | Metadata after project authorization. |
| `GET /files/:fileId/download` | Authorized attachment download. |
| `DELETE /files/:fileId` | Uploader/project owner/org admin may delete; removes disk file + metadata. |

`domainRoutes.js` validates many IDs and payloads at the route boundary. Some controllers also re-parse schemas or perform manual checks. Some endpoints such as task detail and comment/task IDs rely on their service/controller checks for ObjectId validity rather than using the route parameter middleware.

## 9. MongoDB and Mongoose data model

MongoDB stores collections of documents. Mongoose adds schemas/models, validation, timestamps, indexes and reference population. Most relationships are references (`ObjectId` plus `ref`) rather than embedded child documents; project membership is embedded in the project as a small member/role array. Mongoose `populate()` joins referenced display data at query time; it is not a relational SQL join.

| Model / collection (default pluralization) | Fields and rules | Relationships, indexes, serialization |
|---|---|---|
| `User` / `users` | `name` required, trim, max 120; `email` required, unique, lowercase, trim, max 254; `passwordHash` required and `select:false`; avatar/jobTitle; Mixed preferences; active/disabled; emailVerified; lastLoginAt. | Timestamps. `toJSON` converts `_id`→`id`, removes `__v`, passwordHash and tokenHash. |
| `Organization` / `organizations` | Required name, unique lowercase slug, description, logo, owner ObjectId, Mixed settings. | `owner`→User; timestamps. Unique slug. |
| `OrganizationMembership` / `organizationmemberships` | organization, user, role Owner/Admin/Member/Viewer; status invited/active/suspended/removed; invitedBy, joinedAt. | Organization/User/Inviter refs. Compound unique `{organization,user}` for active memberships (partial index). Timestamps. |
| `RefreshSession` / `refreshsessions` | user, tokenHash (required, unique, `select:false`), expiry, revocation timestamp, user agent, IP. | User ref. User index and TTL index on `expiresAt`; timestamps. |
| `Project` / `projects` | name required max 160; description; organization; owner; embedded members `{user, role}`; active/completed/archived status; priority; dates; Team/Private/Organization visibility; archivedAt. | Org/owner/member User refs. Org and owner indexes; timestamps. |
| `Task` / `tasks` | title required max 240; description; organization/project/creator; assignee; status enum; priority/category/labels; due date; sprint/parentTask; position/completedAt/archivedAt. | Org/Project/User/Sprint/Task refs. Indexes on project, assignee, status, due date, sprint; compound `{project,status,position}` and `{organization,createdAt}`; timestamps. |
| `Sprint` / `sprints` | name, goal, org/project, start/end dates, planned/active/completed status, task ID array, createdBy. | Validates end >= start; Org/Project/Task/User refs; timestamps. |
| `Team` / `teams` | organization, name, description, User member array, createdBy. | Org and User refs; unique `{organization,name}` index; timestamps. |
| `Comment` / `comments` | org/project/task/author, content required max 5000, mentions User refs, hidden flag. | Indexes org/project/task and `{task,createdAt}`; timestamps. |
| `Notification` / `notifications` | recipient, organization, type/title/message, related project/task, actor, readAt. | User/Org/Project/Task refs; indexes recipient/org and `{recipient,createdAt}`; timestamps. |
| `ActivityLog` / `activitylogs` | organization/project/optional task, actor, action, entity type/id, summary, Mixed metadata. | Activity `createdAt` only (no `updatedAt`); index project and `{project,createdAt}`. |
| `ProjectFile` / `projectfiles` | organization/project/optional task, original filename, unique storage key, MIME, size min 1, uploader. | Indexes organization/project and `{project,createdAt}`; createdAt only. File bytes are not stored in MongoDB. |

The application's serializers in `domainService.js` return legacy UI objects with `id`, `projectId`, `orgId`, `assigneeId`, and other string fields. `legacyId()` explicitly recognizes ObjectIds via `toHexString()`, populated objects, and `_id`. `domainService.test.js` verifies hexadecimal serialization for user, project, task, sprint, comment, notification, activity and file references. This is evidence that the present serializer handles these values. The checked source/tests do **not** document the historical origin of a prior incident or prove a complete historical fix to every UI refresh/drag path.

### Relationships

```mermaid
erDiagram
  USER ||--o{ ORGANIZATION_MEMBERSHIP : joins
  ORGANIZATION ||--o{ ORGANIZATION_MEMBERSHIP : contains
  USER ||--o{ PROJECT : owns
  ORGANIZATION ||--o{ PROJECT : contains
  PROJECT ||--o{ TASK : contains
  USER ||--o{ TASK : creates_or_is_assignee
  PROJECT ||--o{ SPRINT : schedules
  SPRINT }o--o{ TASK : groups
  ORGANIZATION ||--o{ TEAM : contains
  TASK ||--o{ COMMENT : receives
  USER ||--o{ COMMENT : authors
  USER ||--o{ NOTIFICATION : receives
  PROJECT ||--o{ ACTIVITY_LOG : records
  PROJECT ||--o{ PROJECT_FILE : stores_metadata_for
  USER ||--o{ REFRESH_SESSION : authenticates
```

### Database concepts applied here

- **Database/collection/document:** an Atlas database holds collections such as `tasks`; one task is a BSON document.
- **SQL vs NoSQL:** SQL uses relational tables/constraints and joins; MongoDB stores flexible BSON documents. Kāryon uses document schemas but still models cross-entity references.
- **Schema/model:** Mongoose schema defines document shape/validation; a model is the API used to query/create that collection.
- **ObjectId:** MongoDB's identifier type. API DTO serializers convert these to stable hexadecimal strings for the browser.
- **CRUD:** Create/Read/Update/Delete. Project/task “delete” endpoints generally archive records rather than physically remove them.
- **Indexes:** improve matching/sorting and enforce some uniqueness; examples include unique email and compound task board ordering.
- **Transactions:** **yes, limited use**. Registration and organization creation use `startSession().withTransaction()` to create related records. Most task/project/comment/file flows are multiple independent writes and do not wrap all side effects in transactions. Atlas replica-set support is required for those transaction paths.
- **Connection URI:** server-only setting used by `mongoose.connect`; no URI or credentials belongs in frontend assets/logs.
- **Atlas:** deployment access depends on database user permissions and Atlas network access rules; those are outside source code.

## 10. Authentication, authorization, and security

### Authentication implementation

1. Registration and login validate on client and server; server Zod schemas are authoritative.
2. Registration normalizes email, checks duplicates, hashes the password with bcryptjs cost 12, and transactionally creates user + organization + Owner membership.
3. Login reads the hidden password hash and uses `bcrypt.compare`; error text does not reveal whether the email exists.
4. Session creation makes an access JWT with subject user ID, session ID (`sid`), type, issuer, audience and configured expiry. It creates a 48-byte random base64url refresh token and persists only `HMAC-SHA256(token, REFRESH_TOKEN_SECRET)`.
5. Both access and refresh cookies are HttpOnly, SameSite-configured, scoped to `/api/v1`, and secure in production. CSRF token is intentionally readable by JS and scoped `/`.
6. `requireAuth` verifies JWT issuer/audience/signature/type/session claim; then checks an unrevoked, unexpired `RefreshSession` and active User on each protected request.
7. `POST /auth/refresh` atomically revokes the presented live session hash before issuing a new session/cookie pair. Logout revokes one refresh session; logout-all revokes all.
8. Password change verifies current password, bcrypt-hashes the new one, revokes all sessions, and clears current cookies.

### Authorization and tenant boundaries

`requireOrganization()` requires an active membership and conceals absence as 404. `requireProject()` validates the project, checks active organization membership and project visibility/ownership/membership, and applies Viewer/write and manager rules. `requireTask()` resolves a non-archived task then delegates to project authorization. Controllers additionally scope notifications to their recipient, protect comment ownership, verify assignees are project members, and restrict file deletion.

These are application-level object-access checks; MongoDB does not itself enforce every cross-collection ownership relationship. Appropriate scenario tests are limited (see below); the existence of these checks does not prove complete tenant isolation.

### Security control inventory and boundaries

| Control | Implementation | Evidence / limitation |
|---|---|---|
| Password hashing | bcryptjs cost 12 | Hash only is stored; no password reset/email-verification flow. |
| JWT signature | `jsonwebtoken` HS256 default signing behavior, issuer/audience/expiry set | JWT payload is signed, not encrypted. |
| Refresh storage | Opaque random token, HMAC hash stored, revocation/expiry checked | Hash key is a secret; refresh-session DB check adds per-request DB work. |
| Cookie flags | HttpOnly auth cookies, SameSite; secure in production | Local dev uses non-secure cookies; production must use HTTPS and secure cookies. |
| CSRF | Double-submit random token, cookie/header timing-safe equality, unsafe-method Origin check | Test covers missing and cross-origin cases; does not replace browser-level integration testing. |
| CORS | Exact configured origin, credentials enabled | CORS is not authentication and not a CSRF replacement. Use the same `localhost` hostname as `FRONTEND_ORIGIN`; `127.0.0.1` is a different origin. |
| Security headers | Helmet + CSP | CSP allows `https:` for connect and external script/style sources needed by UI. Review before deployment. |
| Login/register throttling | 10 login attempts/15 min; 5 registrations/hour | Default in-memory limiter is per process, not shared across instances. |
| Input validation | Zod request body/query + Mongoose constraints | A few controller handlers use manual validation; input validation is not output encoding/sanitization. |
| Tenant/object access | Domain-service auth helpers and record-scoped queries | Test suite has no comprehensive cross-tenant matrix for every route. |
| File checks | Extension/MIME allowlist, size cap, file signature detection and project authorization | No antivirus, archive-bomb scanning, or remote private object storage. Text handling is basic. |
| Error handling | Avoids stack/secret detail in JSON; production 500 message generic | Dev can return error message; logs are not structured tracing and log review is limited. |

### Definitions and realistic scenarios

- **Authentication** asks “who are you?”; **authorization** asks “may you perform this action on this object?”
- **Access token** is short-lived, sent on protected requests; **refresh token** is longer-lived and exchanged to get a new pair.
- **JWT signing vs encryption:** signature detects tampering; claims remain readable. Do not put secrets in JWT claims.
- **Hashing vs encryption:** password/token hashes are one-way verification values; encryption is reversible with a key.
- **CORS vs CSRF:** CORS controls which browser origins may read/issue credentialed cross-origin API responses; CSRF protections validate intent on cookie-authenticated state changes.
- **401 vs 403:** 401 means missing/invalid authentication; 403 means authenticated but disallowed. Some tenant absence intentionally maps to 404 to avoid object disclosure.
- **Validation vs sanitization:** validation accepts/rejects data shape; sanitization changes/encodes data. UI escaping handles HTML text contexts.
- **Attack examples and implemented barriers:** stolen/guessed task ID → `requireTask` then project membership check; cross-site form submission → Origin and CSRF double-submit checks; brute-force login → rate limiter; password database leak → bcrypt hashes; forged refresh token → HMAC hash lookup and expiry/revocation checks; executable disguised as `.pdf` → allowlist + signature/MIME comparison. These controls reduce risk but do not prove immunity to XSS, compromised endpoints, malware, weak secrets, or authorization gaps.

## 11. Uploads, downloads, and Multer

**Direct answers**

1. **Multer installed?** Yes: direct dependency in `backend/package.json` and lockfile.
2. **Imported?** Yes: `backend/src/routes/domainRoutes.js`.
3. **Used by a real route?** Yes: `POST /api/v1/projects/:projectId/files` calls `upload.single('file')`.
4. **Processing middleware?** Multer disk storage, not memory/GridFS. Route first runs `collaboration.authorizeUpload`; then invokes Multer; then `collaboration.uploadFile`.
5. **Browser selection/send?** `dashboard.html` has a file input with an `accept` hint; `js/app.js:handleAddFile` reads it; `DB.uploadFile` calls `Api.upload`, which places it in `FormData` field `"file"`.
6. **Storage location?** `UPLOAD_DIR` if configured, otherwise `backend/uploads`. A random UUID + original lowercase extension is the disk name. MongoDB stores metadata only.
7. **Metadata/ownership?** `ProjectFile` stores organization, project, optional task, original name, storage key, MIME, size, uploader. Current project upload handler does not populate the optional task field.
8. **Download?** `GET /files/:fileId/download` loads metadata, rechecks project access, validates resolved path stays under upload directory, then uses `res.download()`.
9. **Deletion?** `DELETE /files/:fileId` requires write access and uploader/project-owner/org-admin authorization, unlinks local file, deletes metadata, records activity. Missing local file is tolerated; other unlink errors surface.
10. **Validation?** Default max is 10 MB, configurable from 0<`MAX_FILE_SIZE_MB`≤100; exactly one file. Extension/MIME allowlist covers PDF, PNG, JPEG, WebP, TXT, CSV, DOCX, XLSX, PPTX. Binary formats are checked with `file-type`; `.txt`/`.csv` are checked for NUL and UTF-8 replacement characters. The browser `accept` attribute is only a hint, not a server-side security control.
11. **Tests?** Current committed tests do not exercise upload success, rejected content, download authorization, or deletion. The API test verifies frontend static asset serving but not file integration.

Security limits: disk storage is local and can be ephemeral in cloud/container deployments; files lack malware scanning; untrusted text may still have semantic/content risk; there is no direct-to-object-storage flow or integration test. The upload directory is not exposed with `express.static`.

## 12. Data-flow examples

| User action | Actual path and persistence |
|---|---|
| Register | Signup form → `Auth.signup` → CSRF-aware `Api.post` → `/auth/register` → Zod → bcrypt → transaction User+Organization+Membership → refresh session/cookies → `DB.initialize()` fetches `/workspace`. |
| Create project | `App.handleNewProject` → `DB.createProject` → POST organization project → membership check → Project and ActivityLog documents → workspace rehydrate → render. |
| Create task | New-task form → `DB.createTask` → POST project tasks → project write guard/assignee validation → Task + ActivityLog + optional Notification → workspace rehydrate → Kanban render. |
| Move Kanban task | Native drag/drop/status control → `App.moveTask` → `DB.updateTaskStatus` → PATCH task status → task/project auth → save status/completedAt and activity/notification → workspace refresh → board re-render. |
| Comment | Task modal → `DB.createComment` → POST task comments → `requireTask(write)` → Comment, mention detection, ActivityLog, notifications → workspace refresh → comment display. |
| Upload file | File modal → `handleAddFile` → `DB.uploadFile` / `FormData` → authorized route + Multer → local disk + ProjectFile metadata + ActivityLog → refresh → download link. |
| Logout | UI → `Auth.logout` → POST `/auth/logout` with CSRF → refresh session revoked and cookies cleared → in-memory cache cleared → landing page. |

## 13. Feature-to-code mapping

Status definitions: **Implemented and verified** = source plus direct relevant test/runtime evidence; **implemented, not fully verified** = source exists but test coverage or browser-level checks are incomplete; **partially implemented** = only part of the end-to-end feature is wired; **missing** = no implementation found; **unverified** = evidence insufficient.

| Feature | Frontend | Route/controller/service/model | Test evidence | Status |
|---|---|---|---|---|
| Landing page/static assets | `index.html`, `css/style.css`, `js/landing.js` | Express static/page routes | `api.test.js` checks `/` and assets | Implemented and verified for HTTP serving |
| Signup/login/session restoration | `js/auth.js`, `js/api.js`, landing forms | auth routes/controller, session service, User/RefreshSession | API tests cover CSRF/validation/protected 401; no DB-backed login test | Implemented, not fully verified |
| Password change/logout-all | No dedicated current UI control found | auth route/controller/session models | Not covered by tests | Backend implemented; UI/test unverified |
| Workspace hydration | `js/storage.js:initialize` | `/workspace`, workspace controller, all domain models | Static API tests only; no fixture-backed authorization test | Implemented, not fully verified |
| Organizations/membership roles | UI supports leaving; no complete org admin screen | org routes/controller, memberships | Not DB integration-tested | Backend implemented; UI partially wired |
| Projects | Create/view/list/summary in dashboard | project routes/controller, Project | No project CRUD integration tests | Implemented, not fully verified |
| Project members | Project team modal add/remove/leave | project member routes/controller, Project.members | No DB integration tests | Implemented, not fully verified |
| Organization-level Teams | No `DB` wrapper found for Team API | Team routes/controller/model | No tests | Backend implemented, UI not wired |
| Tasks/Kanban | Board, create task, filters, status drag/drop, task detail | task routes/controller, Task | Validators and API auth boundary tested; no Kanban browser test | Implemented, not fully verified |
| Task update/assignee/position/delete | Current UI wrapper is limited; direct edit/delete wrappers not found | Routes/controller methods | No endpoint integration tests | Backend implemented, UI partially wired |
| Sprints | Create, list/progress and task completion display | sprint routes/controller/model; start/complete API | Date validators tested; no DB tests | Partially wired; transitions not visibly wired |
| Comments and mentions | List/create, mention dropdown | comments routes/controller, Comment/Notification | No DB comment/mention test | Implemented, not fully verified |
| Comment editing/deletion | No UI wrapper/control found | Backend routes/controller | None | Backend-only |
| Notifications | List in workspace, mark one/all read in UI | notification routes/controller/model | No DB tests | Partially wired |
| Activity feed | Rendered from workspace hydration | activity model/controller helpers | No persistence test | Implemented, not fully verified |
| File upload/download | Upload modal, link in project files | Multer route/controller, ProjectFile and disk | No upload/download integration tests | Implemented, not fully verified |
| File deletion | No UI wrapper/control found | Delete route/controller | None | Backend-only |
| Profile/preferences screen | No dedicated UI found | GET/PATCH `/auth/me`, User fields | None | Backend endpoint implemented; UI unverified/not found |
| Public landing counts | `landing.js` counters | public `/public/stats`, aggregate Mongoose counts | No dedicated test | Implemented; runtime smoke response was observed |
| Organization invitations | Dashboard lists and accepts pending invitations; project-team flow lets organization owners/admins invite an existing account | `invited` membership status and authenticated acceptance route; no email delivery or pre-registration invitation | Controller lifecycle tests | Implemented for registered accounts; email delivery and unknown-account invites remain absent |
| Scheduled deadline notifications | UI checks current unread badge only | No scheduler/cron/email transport | None | Missing |
| Ownership transfer | UI tells owner to transfer first | Controllers explicitly block owner removal/leave; no transfer endpoint found | None | Missing |
| Persistent browser business records | `DB.state` only | MongoDB is source of truth | Code inspection | Not used; browser state is volatile |

## 14. Testing and quality assurance

### Freshly executed evidence

From `backend/`, `npm test` completed successfully:

- **4 suites passed**
- **27 tests passed**
- `src/tests/api.test.js`: 9 tests
- `src/tests/domainService.test.js`: 1 test
- `src/tests/projectAuthorization.test.js`: 6 tests
- `src/tests/projectMembership.test.js`: 11 tests
- No snapshots.

The run covers API health shape/no configuration leakage, protected workspace 401 behavior, CSRF registration, cross-origin rejection, existing frontend serving, `.env` HTTP non-exposure, task/sprint schema validation, and ObjectId serialization in legacy DTOs.

From `backend/`, `npm run test:e2e` also completed successfully:

- **4 browser tests passed** using Playwright and Chromium.
- Coverage includes unauthenticated dashboard redirect and form validation; registration, logout, login, and session persistence; organization invitation acceptance before project membership and duplicate handling; and project/task/comment/sprint persistence after reload.
- The suite requires a local MongoDB replica set on `127.0.0.1:27018` and an unused port `5002`. It creates and drops only a per-run `karyon_e2e_*` database; it does not verify Atlas connectivity or production settings.

`npm audit` was also run from `backend/`. It exited non-zero and reported **6 low-severity vulnerabilities** through `deepmerge` under Jest/Jest config dependency paths; advisory: `GHSA-gcqx-w48m-w2h4`. Audit says `npm audit fix --force` would install Jest 25.1.0, a breaking downgrade, so no fix was applied. A prior `npm audit fix --dry-run` showed the same constraint.

Safe runtime checks observed during QA: the frontend root and `/js/api.js` returned HTTP 200; `/api/v1/health` returned `status: ok`, `database: connected`; `/api/v1/public/stats` returned a success envelope; and CSRF/configured-origin CORS preflight responded successfully. Playwright launched the application on port 5002 against its isolated local replica-set database.

### What tests do not prove

- Jest does not create real users/projects/tasks in Atlas; its health test expects a disconnected DB. Playwright creates workflow data only in a disposable local replica-set database.
- No session-rotation concurrency, logout-all, full role matrix, cross-tenant IDOR matrix, or password-change tests. Browser auth coverage is limited to registration, login, and logout.
- No upload/download/delete test, file size/type regression test, or storage failure test.
- Browser E2E covers the listed flows only; it does not provide complete route/tenant coverage, upload testing, accessibility or performance checks, or explicit console/network assertions.
- The disposable local replica-set run does not prove Atlas-specific behavior or production deployment configuration.

### Testing types

- **Unit:** direct function/schema testing; the serializer regression is unit-level.
- **HTTP integration:** Supertest exercises Express middleware/routes in-process; current tests use no live MongoDB.
- **End-to-end:** Playwright drives Chromium through the frontend, server, and a disposable local MongoDB replica set for the covered flows.
- **Manual/smoke:** safe curl checks confirmed live same-origin serving/health; they do not prove UI interactions.
- **Static/dependency analysis:** `npm audit` checks known advisories in dependency graph; it does not scan application logic.

## 15. Setup and execution

1. Use Node.js 22+ and npm. The inspected runtime was Node 22.19.0.
2. Set up a MongoDB Atlas database/user and restrict Atlas network access to the development IP.
3. Copy `backend/.env.example` to `backend/.env`; set the Atlas URI and independent random signing/HMAC secrets of at least 32 characters. Never put secrets in HTML/JS or commit `.env`.
4. From `backend/`, run:

   ```sh
   npm install
   npm run dev
   ```

5. Express serves the existing vanilla frontend and API at `http://localhost:5001`. Do not start a separate frontend server unless intentionally changing `FRONTEND_ORIGIN` and `window.KARYON_CONFIG.apiBaseUrl`.
6. Safe checks:

   ```sh
   npm test
   npm run test:e2e  # Requires local replica set on 127.0.0.1:27018 and free port 5002
   npm audit
   curl -i http://localhost:5001/
   curl -i http://localhost:5001/api/v1/health
   ```

`npm run seed` is an explicit development fixture writer that upserts demo data; it was **not run** for this analysis. Avoid using it against a database containing real user data or in production.

The `PORT` environment variable is configurable, but project setup defaults to **5001**, never 5000.

## 16. Limitations and improvement opportunities

1. Add comprehensive DB-backed API tests using isolated test fixtures, especially tenant boundaries, membership role transitions, refresh rotation/replay, and file operations.
2. Expand browser E2E coverage to uploads and additional tenant/role scenarios; add explicit console/network assertions and accessibility checks.
3. Fix the audit dependency chain through a compatible Jest update/override after verifying semver compatibility; do not use the forced breaking downgrade blindly.
4. Use shared rate-limit storage for multi-instance production.
5. Move files from local disk to private durable object storage, with malware scanning, lifecycle policy, backup, and authenticated signed downloads.
6. Make multi-document side effects atomic where needed or use an outbox pattern for activity/notification creation. Some workflow writes currently span multiple independent DB operations.
7. Scope public counters or remove them if global aggregate counts reveal cross-tenant information.
8. Add invitation email/pre-registration support, email verification, password reset, scheduled notifications, ownership transfer, and a dedicated settings surface if these are product requirements.
9. Add paging to workspace hydration; project/task APIs have pagination, but the UI snapshot loads authorized tasks/comments/files and broad workspace data together.
10. Add structured logs, request correlation IDs, monitoring, readiness/liveness distinction, and operational restart policy.
11. Review frontend `innerHTML` contexts and apply context-appropriate escaping consistently.
12. Verify production CSP, HTTPS, secure cookie flags, backup strategy, retention, privacy policy, and Atlas least-privilege/network configuration before deployment.
13. Define concurrent ordering semantics for task position updates; current position writes are last-write-wins without explicit optimistic concurrency/version checks.

## 17. Beginner's module guide

### From browser to data and back

1. `index.html` and `dashboard.html` provide the elements, forms, labels, dialogs, and containers.
2. The browser loads `api.js`, `storage.js`, `auth.js`, then the page-specific script. This order matters: later modules expect earlier globals.
3. An event listener gathers input and calls `Auth`/`DB`.
4. `DB` uses `Api`, not a MongoDB connection. The browser never sees database credentials.
5. `Api` sends HTTP; Express middleware parses and checks the request.
6. A route selects a controller; a controller checks policy and invokes Mongoose.
7. Mongoose validates and sends the DB operation; the controller serializes a response.
8. `DB.initialize()` fetches current workspace records again. `App` renders from current in-memory state.

### Why remove a layer?

- Removing `api.js` would duplicate cookie/CSRF/error/refresh logic across screens.
- Removing `storage.js` would make the UI responsible for request orchestration and cache replacement.
- Removing domain authorization helpers would encourage inconsistent object-level checks.
- Removing validators would allow malformed or unexpected request shapes into controller logic.
- Removing Mongoose schemas would lose central document validation/index definitions.
- Removing `errorHandler`/`asyncHandler` would make async errors inconsistent and risk unhandled failures.
- Removing `database.js` would duplicate connection and shutdown behavior.

### Important parameters in plain English

- Express `req`: what arrived (path ID, query, body, cookies, headers, authenticated user).
- Express `res`: how the server replies (status, JSON, cookies, file).
- `next`: move through middleware or report an error.
- Zod `safeParse(value)`: attempt validation without throwing; route middleware forwards a structured validation failure.
- `requireProject(projectId,userId,{write,manage})`: load project and require the caller's org/project access; optional flags add write/manager checks.
- `legacyId(value)`: make a stable string ID whether input is raw ObjectId, Mongoose document, or populated object.
- `DB.initialize()`: retrieve a fresh authorized snapshot; it is memory hydration, not browser persistence.

## 18. Viva question bank

### Level 1 — Basic

**1. What is Kāryon?**
- **Answer:** A project and workflow workspace for organizations, projects, tasks, sprints, comments, notifications, and files.
- **Deeper:** Its browser UI is vanilla HTML/CSS/JS; Express serves both UI and API; MongoDB stores records.
- **Source:** `README.md`, `index.html`, `backend/src/app.js`.
- **Follow-up:** Which workflows are actually available?
- **Avoid:** Claiming every planned collaboration feature is complete.

**2. What problem does the application address?**
- **Answer:** It centralizes project execution and task context in one workspace rather than scattered tools.
- **Deeper:** Dashboard summaries, Kanban status, comments/activity, notifications and files are connected through API-backed data.
- **Source:** `index.html`, `dashboard.html`, `js/app.js`.
- **Follow-up:** What is still missing from that goal?
- **Avoid:** Saying it replaces every project-management product.

**3. What is the actual stack?**
- **Answer:** Node.js, Express, Mongoose/MongoDB Atlas, and a vanilla HTML/CSS/JavaScript frontend.
- **Deeper:** Zod, bcryptjs, JWT, cookies, CSRF, Multer, Jest and Supertest support validation, security, upload and tests.
- **Source:** `backend/package.json`, `backend/src/`, root HTML/CSS/JS.
- **Follow-up:** Is there a frontend build step?
- **Avoid:** Calling the app React-based.

**4. What is Node.js?**
- **Answer:** A JavaScript runtime used to execute the backend outside a browser.
- **Deeper:** `server.js` uses Node's HTTP server and asynchronous database/network operations.
- **Source:** `backend/src/server.js`.
- **Follow-up:** What runs the browser JavaScript?
- **Avoid:** Saying Node.js is the database.

**5. What is Express?**
- **Answer:** A Node.js framework that organizes HTTP routes and middleware.
- **Deeper:** Kāryon uses it for API routing, cookies, static HTML/assets, and centralized errors.
- **Source:** `backend/src/app.js`.
- **Follow-up:** What does middleware do?
- **Avoid:** Describing Express as an ORM.

**6. What is MongoDB?**
- **Answer:** A document database that stores BSON documents in collections.
- **Deeper:** Kāryon stores records such as users, projects, tasks, memberships, and comments in collections.
- **Source:** `backend/src/models/`.
- **Follow-up:** Where are files stored?
- **Avoid:** Saying file bytes are in MongoDB; uploads are on disk.

**7. What is Mongoose?**
- **Answer:** An ODM that provides schemas and models for MongoDB in JavaScript.
- **Deeper:** It validates documents, defines references and indexes, and supports population and serialization.
- **Source:** `backend/src/models/*.js`.
- **Follow-up:** Is every relationship embedded?
- **Avoid:** Calling Mongoose the database itself.

**8. What is an API?**
- **Answer:** A defined interface through which frontend and backend exchange requests and data.
- **Deeper:** The browser calls JSON endpoints under `/api/v1`; the server authorizes and serializes responses.
- **Source:** `js/api.js`, `backend/src/routes/`.
- **Follow-up:** What response envelope does it use?
- **Avoid:** Saying the browser connects directly to Atlas.

**9. What is REST?**
- **Answer:** A style for resource-oriented HTTP interfaces using methods such as GET, POST, PATCH and DELETE.
- **Deeper:** Kāryon has resource paths for projects, tasks, sprints, comments, notifications and files.
- **Source:** `backend/src/routes/domainRoutes.js`.
- **Follow-up:** Is every route purely RESTful?
- **Avoid:** Claiming REST is a protocol or strict standard.

**10. What is CRUD?**
- **Answer:** Create, Read, Update and Delete operations on data.
- **Deeper:** Project/task APIs provide these operations, though delete commonly means archive.
- **Source:** `workspaceController.js`, `taskController.js`.
- **Follow-up:** Why soft-delete?
- **Avoid:** Assuming `DELETE` means data is physically removed.

**11. What is middleware?**
- **Answer:** Code that runs during a request before or after a handler.
- **Deeper:** Kāryon uses middleware for parsing, CORS, CSRF, auth, validation, logging and errors.
- **Source:** `backend/src/app.js`, `backend/src/middleware/`.
- **Follow-up:** What does `next(error)` do?
- **Avoid:** Saying all middleware is authentication middleware.

**12. Does Kāryon use Multer?**
- **Answer:** Yes, for the actual authenticated project upload route.
- **Deeper:** It uses disk storage, one-file and size limits, an allowlist, and a post-upload content check.
- **Source:** `backend/src/routes/domainRoutes.js`, `collaborationController.js`.
- **Follow-up:** Does Multer store bytes in MongoDB?
- **Avoid:** Saying upload security relies on the HTML `accept` field.

**13. What port does the development server use?**
- **Answer:** Port 5001 by default.
- **Deeper:** `PORT` is configurable, but the frontend fallback API URL also targets 5001.
- **Source:** `backend/src/config/env.js`, `js/api.js`.
- **Follow-up:** Does Express also serve the frontend?
- **Avoid:** Using port 5000 for this project's local setup.

**14. Is there a separate frontend server?**
- **Answer:** Not in the normal setup; Express serves both the pages and API.
- **Deeper:** `app.js` maps `/`, `/dashboard.html`, and static asset directories.
- **Source:** `backend/src/app.js`.
- **Follow-up:** What must change if the UI is separately hosted?
- **Avoid:** Starting a second server without checking origin/API configuration.

**15. Does the browser persist projects in localStorage?**
- **Answer:** No business records are stored in localStorage/sessionStorage; they are held in memory after API hydration.
- **Deeper:** Reloading restores the cookie session then fetches `/workspace`.
- **Source:** `js/storage.js`, `js/auth.js`.
- **Follow-up:** What is the database source of truth?
- **Avoid:** Confusing the `DB` object name with browser persistence.

### Level 2 — Intermediate

**16. Why use Express here?**
- **Answer:** It provides a small, familiar middleware/router layer for the API and static UI.
- **Deeper:** Routes, authentication, validation and error behavior are separated into modules.
- **Source:** `backend/src/app.js`, `routes/`.
- **Follow-up:** What could be an alternative?
- **Avoid:** Saying Express is automatically faster or safer than alternatives.

**17. Why MongoDB instead of MySQL?**
- **Answer:** The implementation uses document-oriented records and MongoDB's flexible documents.
- **Deeper:** It still uses explicit schemas and ObjectId references; no benchmark or proof of universal superiority exists.
- **Source:** `backend/src/models/`.
- **Follow-up:** What would a relational migration change?
- **Avoid:** Saying relational databases cannot handle project data.

**18. Why Mongoose?**
- **Answer:** It centralizes document shape, validation, references and indexes.
- **Deeper:** It also supports `populate`, timestamps and serialization transforms.
- **Source:** `backend/src/models/`.
- **Follow-up:** What is the trade-off compared with the native driver?
- **Avoid:** Saying schemas remove the need for authorization checks.

**19. How does the frontend communicate with the backend?**
- **Answer:** A shared fetch-based `Api` client sends requests to `/api/v1`.
- **Deeper:** It includes cookies, JSON/FormData handling, CSRF headers and one refresh retry after 401.
- **Source:** `js/api.js`.
- **Follow-up:** How is the base URL selected?
- **Avoid:** Saying the browser has MongoDB credentials.

**20. What happens when a user creates a task?**
- **Answer:** The form calls a DB wrapper, which POSTs to the project task endpoint.
- **Deeper:** The controller authorizes project access, validates the assignee, creates a Task and activity/notification, then the UI reloads workspace state.
- **Source:** `js/app.js:handleNewTask`, `js/storage.js:createTask`, `taskController.js:createTask`.
- **Follow-up:** How is the task ID returned to the browser?
- **Avoid:** Saying the frontend writes directly to MongoDB.

**21. How does authentication work?**
- **Answer:** Passwords are bcrypt-hashed; access and refresh credentials are cookies.
- **Deeper:** Access is a short-lived signed JWT; refresh is opaque and stored by HMAC hash in a DB session record.
- **Source:** `sessionService.js`, `utils/security.js`.
- **Follow-up:** Why keep a server-side refresh record?
- **Avoid:** Calling JWT payloads encrypted.

**22. Why are refresh tokens needed?**
- **Answer:** They allow a session to continue after the short-lived access token expires.
- **Deeper:** Refresh rotates the opaque token and revokes the old persisted session.
- **Source:** `sessionService.js:rotateSession`, `js/api.js:refresh`.
- **Follow-up:** What if the old token is replayed?
- **Avoid:** Saying access tokens should live forever.

**23. How are cookies and CSRF used?**
- **Answer:** HttpOnly cookies carry auth; a separate readable CSRF cookie is echoed in a header on writes.
- **Deeper:** Server checks cookie/header equality and Origin; SameSite adds another browser constraint.
- **Source:** `utils/security.js`, `middleware/csrf.js`.
- **Follow-up:** Why is one cookie readable by JavaScript?
- **Avoid:** Saying CORS alone prevents CSRF.

**24. How are database relationships represented?**
- **Answer:** Most are ObjectId references; project members are embedded with a role.
- **Deeper:** Mongoose `populate()` retrieves selected related fields for display.
- **Source:** `models/identity.js`, `models/work.js`, `models/collaboration.js`.
- **Follow-up:** Are there actual DB foreign keys?
- **Avoid:** Claiming MongoDB enforces every reference automatically.

**25. How are uploaded files processed?**
- **Answer:** Browser sends a multipart form; Multer writes a randomized filename to local disk.
- **Deeper:** The API checks project permission, extension/MIME, file signature or basic text validity, then stores metadata in MongoDB.
- **Source:** `domainRoutes.js`, `collaborationController.js`, `js/api.js`.
- **Follow-up:** What should change for a multi-instance deployment?
- **Avoid:** Saying the file is a MongoDB document.

**26. How are errors handled?**
- **Answer:** Async controller failures flow to one Express error handler.
- **Deeper:** It maps Zod/Mongoose/Multer/duplicate-key issues to predictable status, code, message and details.
- **Source:** `utils/errors.js`.
- **Follow-up:** What does production hide?
- **Avoid:** Exposing stack traces or configuration values to users.

**27. How does data survive a page reload?**
- **Answer:** MongoDB persists it; the browser restores the session and requests a workspace snapshot.
- **Deeper:** `DB.state` is memory-only and can be reconstructed from `/workspace`.
- **Source:** `js/auth.js:restoreSession`, `js/storage.js:initialize`.
- **Follow-up:** What happens if cookies are cleared?
- **Avoid:** Saying the in-memory cache itself is durable.

**28. What is a Mongoose schema versus model?**
- **Answer:** A schema defines document fields/rules; a model runs queries against a collection.
- **Deeper:** `model('Task', taskSchema)` creates the Task model used by controllers.
- **Source:** `backend/src/models/work.js`.
- **Follow-up:** How is validation triggered?
- **Avoid:** Treating the schema as the collection data itself.

**29. What is an ObjectId?**
- **Answer:** MongoDB's standard identifier type for documents and references.
- **Deeper:** UI DTOs convert identifiers to hexadecimal strings using `legacyId()`.
- **Source:** `domainService.js:legacyId`, `domainService.test.js`.
- **Follow-up:** Why does the API need a stable string format?
- **Avoid:** Passing Mongoose internal objects directly into DOM IDs.

**30. What do the roles mean?**
- **Answer:** Organization roles and project roles distinguish workspace membership and project responsibilities.
- **Deeper:** Server checks active membership, Viewer write restrictions, and management roles; project member role is separate from organization role.
- **Source:** `constants/domain.js`, `domainService.js:requireProject`.
- **Follow-up:** Where is each decision enforced?
- **Avoid:** Relying on hidden UI buttons as authorization.

### Level 3 — Advanced

**31. How is tenant isolation enforced?**
- **Answer:** Organization membership is required, and project/task/file/comment access checks are scoped through their owning project.
- **Deeper:** `requireTask` delegates to `requireProject`; file and comment handlers also re-authorize. The test suite does not prove every cross-tenant path.
- **Source:** `domainService.js`, controllers.
- **Follow-up:** How would you test IDOR boundaries?
- **Avoid:** Claiming exhaustive isolation based only on code inspection.

**32. How does refresh-token rotation work?**
- **Answer:** The old token is HMAC-hashed and atomically marked revoked before a new session is created.
- **Deeper:** Refresh lookup requires matching hash, no revocation and future expiry; access verification checks session state too.
- **Source:** `sessionService.js:rotateSession`, `middleware/auth.js`.
- **Follow-up:** What happens if the DB update succeeds but cookie delivery fails?
- **Avoid:** Claiming a transaction wraps the entire refresh sequence.

**33. How does the app prevent unauthorized object access?**
- **Answer:** It checks current user's organization/project membership after resolving the requested object.
- **Deeper:** Tasks inherit project authorization; notification reads are recipient-scoped; comment/file operations add ownership/role rules.
- **Source:** `domainService.js`, `collaborationController.js`.
- **Follow-up:** Why might 404 be used instead of 403?
- **Avoid:** Treating a valid ObjectId as permission.

**34. How are ObjectIds serialized?**
- **Answer:** `legacyId()` converts raw ObjectIds and populated refs to hex strings.
- **Deeper:** `legacyProject`, `legacyTask`, etc. normalize old UI field names; a Jest regression checks each object type.
- **Source:** `domainService.js`, `domainService.test.js`.
- **Follow-up:** Does this prove a browser Kanban regression test exists?
- **Avoid:** Claiming the tests run the full UI.

**35. What happens if MongoDB is unavailable at startup?**
- **Answer:** Startup awaits the DB connection and fails before the HTTP listener opens.
- **Deeper:** The connector uses a 10-second server selection timeout and replaces low-level details with a generic connection message.
- **Source:** `server.js`, `config/database.js`.
- **Follow-up:** What happens to an already-running process after disconnection?
- **Avoid:** Saying the app automatically recovers/restarts; no supervisor is configured here.

**36. Are transactions used?**
- **Answer:** Yes, for registration and organization creation.
- **Deeper:** User/org/membership creation is wrapped with `withTransaction`; many other multi-write flows are not.
- **Source:** `sessionService.js:registerUser`, `workspaceController.js:createOrganization`.
- **Follow-up:** Why does Atlas replica-set support matter?
- **Avoid:** Saying every business operation is transactional.

**37. Which indexes exist and why?**
- **Answer:** Unique email/slug/team name, active org membership, task board ordering, recipient/project activity and refresh TTL indexes.
- **Deeper:** They help common lookups/sorts and enforce selected uniqueness; they do not encode all business constraints.
- **Source:** `models/*.js`.
- **Follow-up:** How would you verify a query uses an index?
- **Avoid:** Claiming an index always makes a query faster.

**38. How are concurrent updates handled?**
- **Answer:** Most document writes save the latest loaded document; there is no explicit optimistic UI version protocol for task ordering.
- **Deeper:** Concurrent drag/position changes can be last-write-wins; MongoDB/Mongoose version behavior is not used as a documented conflict response here.
- **Source:** `taskController.js:changePosition`.
- **Follow-up:** What would you add?
- **Avoid:** Claiming task order updates are conflict-free.

**39. What protects the file system path on download?**
- **Answer:** The server resolves the storage key and checks it remains under the configured upload directory.
- **Deeper:** Storage key is generated as UUID plus extension, not directly from original path; project authorization is checked before download.
- **Source:** `collaborationController.js:downloadFile`, `domainRoutes.js`.
- **Follow-up:** What else is needed for uploaded content safety?
- **Avoid:** Treating path traversal protection as malware scanning.

**40. What is the risk in the public stats endpoint?**
- **Answer:** It returns aggregate organization/project/task counts without authentication or tenant scoping.
- **Deeper:** This may disclose global usage volume in a multi-tenant deployment; decide whether those counts are intentionally public, scoped, cached or removed.
- **Source:** `backend/src/app.js:/api/v1/public/stats`.
- **Follow-up:** How would you make it safer?
- **Avoid:** Assuming aggregate data can never be sensitive.

**41. How does rate limiting scale?**
- **Answer:** Login and registration have configured limits, but use the default process-local store.
- **Deeper:** Multiple instances would each keep separate counters unless a shared store is configured.
- **Source:** `backend/src/routes/authRoutes.js`.
- **Follow-up:** What backing store would you use?
- **Avoid:** Claiming the current limits are globally coordinated.

**42. How do you scale the application?**
- **Answer:** First externalize file storage, share rate-limit state, and paginate dashboard hydration.
- **Deeper:** Add stateless app instances behind a proxy, durable object storage, shared session/rate-limit design, DB indexes/metrics, queues for notifications, and horizontal scaling tests.
- **Source:** `README.md`, `workspaceController.js`, `domainRoutes.js`.
- **Follow-up:** What becomes a bottleneck first?
- **Avoid:** Claiming a single current instance is already horizontally scalable.

**43. What are the main attack surfaces?**
- **Answer:** Cookie-authenticated API routes, tenant/object IDs, user HTML rendering, multipart files, login/session management and public stats.
- **Deeper:** Current defenses include CSRF, CORS, validation, access checks, cookie flags and file restrictions, but coverage gaps remain.
- **Source:** `app.js`, auth/domain middleware/controllers.
- **Follow-up:** Which boundary has the weakest test evidence?
- **Avoid:** Saying “Helmet makes it secure.”

**44. How would you deploy it securely?**
- **Answer:** Use HTTPS, secure cookies, private Atlas networking, least-privilege DB credentials and durable private file storage.
- **Deeper:** Add secret management, shared rate limiting, backups, logs/monitoring, dependency remediation, scanning, and deployment health checks.
- **Source:** `README.md`, `config/env.js`, `utils/security.js`.
- **Follow-up:** Which cookie configuration is required?
- **Avoid:** Putting Atlas credentials in frontend configuration.

**45. What is the difference between 401 and 403 here?**
- **Answer:** 401 is missing/invalid session; 403 is an authenticated user blocked from an action.
- **Deeper:** Nonmember project/organization resources may return 404 to avoid confirming existence.
- **Source:** `middleware/auth.js`, `domainService.js`, `errors.js`.
- **Follow-up:** Why not return 403 for every denied request?
- **Avoid:** Treating 401 as a generic validation error.

### Level 4 — Evaluator challenge

**46. Why did you choose this stack?**
- **Answer:** It is a compact JavaScript full-stack design: browser JS, Node/Express API, MongoDB documents, Mongoose schemas.
- **Deeper:** The current source supports this implementation; alternatives could be better under different scale, team, reporting or transaction requirements.
- **Source:** `backend/package.json`, repository structure.
- **Follow-up:** What would make you choose PostgreSQL or React?
- **Avoid:** Saying the chosen stack is objectively best.

**47. What exactly did you personally implement?**
- **Answer:** “I can explain the implementation present in this repository; I will only claim the parts I personally authored or changed.”
- **Deeper:** This analysis cannot establish authorship from source alone; use version history or personal records for contribution claims.
- **Source:** Git history would be needed; not inferable from modules.
- **Follow-up:** Which change can you demonstrate?
- **Avoid:** Claiming authorship based solely on code presence.

**48. What was the most difficult bug and how was it solved?**
- **Answer:** “The current code includes a shared ID serializer and regression tests, but I cannot verify the historical incident's exact origin from these files alone.”
- **Deeper:** The serializers normalize ObjectIds and the test checks multiple related IDs; there is no dedicated browser Kanban refresh test.
- **Source:** `domainService.js`, `domainService.test.js`.
- **Follow-up:** How would you reproduce the UI regression?
- **Avoid:** Inventing an undocumented incident narrative.

**49. How do you prove data persists in MongoDB?**
- **Answer:** A safe test can create a record in an isolated test database, read it back through API/model, then clean only that fixture.
- **Deeper:** Existing Jest tests do not connect to Atlas; live health proves connectivity, not a specific write/read lifecycle.
- **Source:** `api.test.js`, `server.js`.
- **Follow-up:** How do you avoid deleting real data during the test?
- **Avoid:** Treating a green health check as proof of CRUD persistence.

**50. How do you prove one tenant cannot access another's records?**
- **Answer:** Build two isolated organizations and assert every project/task/file/comment endpoint denies cross-tenant IDs.
- **Deeper:** This needs table-driven authorization tests for every route and role; current tests do not provide that matrix.
- **Source:** `domainService.js`, controllers, `api.test.js`.
- **Follow-up:** What response should the attacker see?
- **Avoid:** Relying on the frontend to hide another tenant's ID.

**51. Why trust the current test results?**
- **Answer:** The latest run reported 4 passing Jest suites with 27 tests and 4 passing Playwright browser tests.
- **Deeper:** Jest runs without a live database. Playwright uses a disposable local replica set and covers selected browser workflows; neither run proves Atlas or production behavior.
- **Source:** `backend/src/tests/*.test.js`.
- **Follow-up:** What should be the next test?
- **Avoid:** Claiming the whole product is fully verified.

**52. What if a refresh token is stolen?**
- **Answer:** It is a bearer credential; if used before revocation/expiry, the attacker may rotate it.
- **Deeper:** Rotation revokes the old token hash and session checks permit logout/revocation, but there is no MFA or documented replay-family detection.
- **Source:** `sessionService.js`, `utils/security.js`.
- **Follow-up:** How could you detect reuse?
- **Avoid:** Saying HttpOnly makes token theft impossible.

**53. What if someone changes a task ID in a request?**
- **Answer:** The server loads the task and checks access through its project and organization membership.
- **Deeper:** A valid ObjectId does not grant authorization; test with a second tenant and every mutation route.
- **Source:** `domainService.js:requireTask`, `taskController.js`.
- **Follow-up:** What class of flaw does this prevent?
- **Avoid:** Assuming IDs are secret.

**54. What if a user uploads an executable renamed as a PDF?**
- **Answer:** The server checks extension/MIME allowlists and compares detected binary content to the claimed MIME.
- **Deeper:** This blocks common mismatches but is not antivirus, sandboxing, or deep document validation.
- **Source:** `domainRoutes.js`, `collaborationController.js:uploadFile`.
- **Follow-up:** How would you add malware scanning?
- **Avoid:** Saying extension validation alone is sufficient.

**55. Why isn't CORS enough for CSRF?**
- **Answer:** CORS is a browser cross-origin access policy, not an intent token for cookie-authenticated writes.
- **Deeper:** The app separately validates Origin and a double-submit token for unsafe methods.
- **Source:** `app.js`, `middleware/csrf.js`.
- **Follow-up:** What role does SameSite play?
- **Avoid:** Saying CORS prevents all cross-site requests.

**56. How would you migrate to a relational database?**
- **Answer:** Map each Mongoose model to tables, references to foreign keys, embedded project members to a join table, and enums to constrained columns.
- **Deeper:** Rewrite query/populate logic, transaction boundaries, uniqueness/index definitions, serializers and seed/test setup; migrate and verify existing data.
- **Source:** `backend/src/models/`.
- **Follow-up:** Which relation would become many-to-many?
- **Avoid:** Treating ObjectIds as directly equivalent to SQL foreign keys.

**57. What would change at 100,000 users?**
- **Answer:** Add paginated/filtered hydration, object storage, shared rate limiting, observability and load tests.
- **Deeper:** Measure query plans, indexes, cache strategy, notification queues, database sizing, tenancy partitioning, session read cost and deployment topology.
- **Source:** `workspaceController.js`, README scale note.
- **Follow-up:** What should be measured before optimizing?
- **Avoid:** Promising scale based on language choice alone.

**58. What remains incomplete?**
- **Answer:** Pending invitations for existing accounts can be accepted in the dashboard, but invitation email/pre-registration invites, verification/password reset, scheduled notifications, ownership transfer, and a dedicated settings page are not implemented.
- **Deeper:** Some API operations exist without UI controls; tests still lack an Atlas CRUD run, a complete tenant/role matrix, upload integration, and broad browser coverage.
- **Source:** routes/controllers/UI wrappers and README.
- **Follow-up:** Which gap is most important for production?
- **Avoid:** Calling planned product ideas implemented.

**59. Why is the audit non-zero?**
- **Answer:** `npm audit` reports six low-severity issues through `deepmerge` in the Jest configuration dependency chain.
- **Deeper:** The suggested forced remediation would downgrade Jest to 25.1 and break the current toolchain, so the project needs a compatible dependency-tree update and retest.
- **Source:** `backend/package.json`, `package-lock.json`, audit output.
- **Follow-up:** Why not run `npm audit fix --force`?
- **Avoid:** Saying the app has zero dependency findings.

**60. Are the current browser interactions tested?**
- **Answer:** Yes. Four Playwright browser tests cover selected auth, membership, and project-workflow scenarios.
- **Deeper:** The suite uses a disposable local replica set and does not yet test uploads, accessibility, a full authorization matrix, or explicit browser console/network assertions.
- **Source:** `backend/src/tests/`, `package.json`.
- **Follow-up:** What would a first E2E test cover?
- **Avoid:** Calling curl or Supertest a full browser test.

**61. Why are auth cookies HttpOnly?**
- **Answer:** JavaScript cannot directly read them, reducing exposure to some token theft through script access.
- **Deeper:** HttpOnly does not stop XSS from making authenticated requests; output encoding and CSP still matter.
- **Source:** `utils/security.js:cookieOptions`.
- **Follow-up:** Which cookie is readable and why?
- **Avoid:** Saying HttpOnly prevents XSS.

**62. How does the project prevent duplicate accounts?**
- **Answer:** Registration checks for an existing normalized email and the User schema has a unique email index.
- **Deeper:** The database uniqueness constraint handles concurrent registration races; duplicate-key errors map to conflict.
- **Source:** `sessionService.js:registerUser`, `models/identity.js`, `errors.js`.
- **Follow-up:** Why keep both an application check and unique index?
- **Avoid:** Relying only on a pre-insert query.

**63. What is soft deletion here?**
- **Answer:** A deleted project or task gets an archived timestamp/status rather than being physically removed.
- **Deeper:** Queries filter archived items; task archive hides comments and removes sprint references.
- **Source:** `workspaceController.js:archiveProject`, `taskController.js:deleteTask`.
- **Follow-up:** What retention or restore UI exists?
- **Avoid:** Saying archive automatically deletes dependent records.

**64. Is email functionality implemented?**
- **Answer:** No mail transport or email-sending package was found.
- **Deeper:** Mentions create in-app notification documents; they do not send email or prove delivery.
- **Source:** `collaborationController.js`, package manifest.
- **Follow-up:** How would invitation email be added safely?
- **Avoid:** Confusing email address validation with email delivery.

**65. What do the tests verify about the security headers?**
- **Answer:** One API test asserts `X-Content-Type-Options: nosniff`.
- **Deeper:** Helmet configures more headers, but tests do not comprehensively assert CSP or cookie flags.
- **Source:** `api.test.js`, `app.js`.
- **Follow-up:** How would you test production cookie behavior?
- **Avoid:** Saying every header has a regression test.

**66. Does the server store user passwords or refresh tokens in plaintext?**
- **Answer:** Passwords are bcrypt-hashed; refresh tokens are stored as HMAC hashes.
- **Deeper:** The raw refresh token exists in the browser's HttpOnly cookie and transient server memory when rotated, not as the DB value.
- **Source:** `sessionService.js`, `models/identity.js`.
- **Follow-up:** Why use a keyed HMAC for refresh hashes?
- **Avoid:** Saying JWT claims or tokens are encrypted.

**67. How is public project count calculated?**
- **Answer:** `/public/stats` counts all organizations/projects/tasks through Mongoose.
- **Deeper:** It is global and unauthenticated; whether this is acceptable is a product/privacy decision.
- **Source:** `backend/src/app.js`.
- **Follow-up:** How could it be scoped?
- **Avoid:** Assuming the count reflects only the current user.

**68. How is upload permission checked before file processing?**
- **Answer:** The route calls `authorizeUpload`, which requires project write access before Multer handles the file.
- **Deeper:** This prevents unauthorized users from using the upload handler as a storage endpoint; post-upload errors clean up the temporary disk file in common failure paths.
- **Source:** `domainRoutes.js`, `collaborationController.js`.
- **Follow-up:** What if process termination occurs mid-upload?
- **Avoid:** Saying cleanup handles every disk failure scenario.

**69. What response does the frontend use after a mutation?**
- **Answer:** The API client unwraps the response's `data`; several DB wrappers reload `/workspace`.
- **Deeper:** Rehydration ensures rendering uses server state rather than optimistic-only values, but costs a broad read.
- **Source:** `js/api.js`, `js/storage.js`.
- **Follow-up:** What scaling improvement would you make?
- **Avoid:** Saying the frontend cache is synchronized in real time.

**70. What does `npm audit` prove?**
- **Answer:** It checks known advisories against the installed dependency tree at execution time.
- **Deeper:** It does not prove application logic is secure, and advisories may be in development-only/test dependencies.
- **Source:** Backend dependency manifest and lockfile.
- **Follow-up:** What other security testing is needed?
- **Avoid:** Saying an audit scan certifies the application.

## 19. Glossary

| Term | Plain-language meaning |
|---|---|
| API | A defined request/response interface between programs. |
| Atlas | MongoDB's managed database service. |
| Authentication | Verifying the user's identity. |
| Authorization | Checking whether the identified user may access an operation/object. |
| BSON | Binary JSON-like format used by MongoDB documents. |
| CORS | Browser policy controlling cross-origin access to responses. |
| CSRF | A cross-site request that abuses a victim's existing cookies. |
| CRUD | Create, Read, Update, Delete. |
| CSP | Content Security Policy restricting script/style/resource sources. |
| DTO / serializer | A normalized object shape returned to another layer/client. |
| HMAC | A keyed cryptographic message authentication function; here hashes refresh tokens. |
| HttpOnly cookie | Cookie unavailable to JavaScript `document.cookie`. |
| Index | Database structure that helps lookups/sorts and can enforce uniqueness. |
| JWT | Signed token containing claims; claims are normally readable, not encrypted. |
| Middleware | Request-processing function between socket and route/controller. |
| ODM | Object-document mapper connecting application objects to document DB records. |
| ObjectId | MongoDB identifier/reference type. |
| Populate | Mongoose retrieval of related documents for a reference. |
| Replica set | MongoDB deployment topology that supports transactions and failover. |
| SameSite | Cookie attribute limiting certain cross-site cookie sends. |
| Soft delete/archive | Marking a record inactive rather than physically deleting it. |
| Tenant | A customer/workspace boundary; here organizations form a major boundary. |
| TTL index | MongoDB index that can expire documents after a time. |
| Validation | Checking that input meets expected types/rules. |

## 20. One-page revision sheet

- **Run:** `cd backend && npm run dev`; normal project port is **5001**. Express serves both frontend and API.
- **Frontend:** `index.html` + `dashboard.html`; `js/api.js`, `storage.js`, `auth.js`, `landing.js`, `app.js`; no framework/build process.
- **Data path:** browser → fetch API → Express middleware/router → controller/service → Mongoose → MongoDB Atlas → JSON serializer → memory cache → DOM.
- **Database truth:** MongoDB; browser `DB.state` is only a volatile cache. IDs are converted with `legacyId()`.
- **Auth:** bcrypt cost 12; access JWT cookie + opaque refresh cookie; refresh HMAC hash stored in MongoDB; rotation/revocation; `requireAuth` validates session.
- **CSRF/CORS:** readable CSRF cookie echoed in `X-CSRF-Token`; Origin checked; CORS exact origin with credentials.
- **Authorization:** active organization membership + project visibility/membership + role checks. Never rely on UI hiding IDs.
- **Uploads:** Yes, Multer is real; one file, disk storage, default 10 MB (max 100 MB), extension/MIME allowlist, content check, MongoDB metadata; no AV or cloud object store.
- **Transactions:** used for registration and organization creation; project-member changes group the project, activity, and notification writes in a transaction.
- **Tests:** latest run passed 27/27 Jest tests across 4 suites and 4/4 Playwright browser tests. Playwright used an isolated local replica-set database; there is no Atlas CRUD run, full tenant matrix, upload integration, or accessibility/performance coverage.
- **Audit:** 6 low findings via Jest's transitive `deepmerge`; forced fix breaks/downgrades Jest, not applied.
- **Missing workflows:** invitation email/pre-registration invites, email verification/password reset, scheduler, ownership transfer, settings screen.
- **Known technical risks:** public global aggregate stats; local filesystem uploads; in-memory rate limiter; dashboard hydration scale; limited security/browser tests.
- **Never claim:** that every planned feature is complete, test suite proves Atlas persistence, JWT is encrypted, CORS replaces CSRF, Multer stores file bytes in MongoDB, or the project is fully secure.

## 21. Two-minute project explanation

“Kāryon is a browser-based project execution workspace. The current frontend is intentionally plain HTML, CSS, and JavaScript rather than a framework. Express serves both the landing/dashboard pages and a versioned JSON API on port 5001. The browser uses one fetch client and keeps an in-memory view cache; MongoDB Atlas remains the source of truth.

On the backend, routes apply authentication and validation before controller logic. Mongoose schemas model users, organizations, memberships, projects, tasks, sprints, teams, comments, notifications, activity and file metadata. ObjectId references connect records, and serializers convert them into stable string IDs for the UI.

Authentication uses bcrypt password hashes, short-lived signed access JWTs in HttpOnly cookies, and rotating opaque refresh tokens whose HMAC hashes are stored in MongoDB. Unsafe requests use a double-submit CSRF token, and domain helpers check organization and project access. Project files use a real Multer disk-upload flow, with metadata in MongoDB.

The current tests include 27 Jest tests and four Playwright browser flows for authentication, organization invitations/project membership, project-ID/request-contract validation, project switching, and project/task/comment/sprint persistence. Playwright uses a disposable local replica set, so this does not prove Atlas CRUD, tenant isolation across every route, upload integration, or production behavior. The dependency audit also reports six low-severity transitive issues in the Jest dependency chain. Important future work includes broader integration/E2E coverage, durable object storage, shared rate limiting, invitation email/pre-registration support, password reset, and ownership transfer.”

## 22. Five-minute detailed project presentation script

### 0:00–0:40 — Problem and product

“Kāryon is designed to keep project execution, tasks, teams, sprints, comments, files and progress in one workspace. The repository has a landing page and an authenticated dashboard. I distinguish the product vision from what's currently wired: some API operations exist without a corresponding UI control.”

### 0:40–1:20 — Stack and hosting

“The UI is the existing vanilla HTML/CSS/JavaScript. There is no frontend build tool or framework. Node.js and Express serve the static pages and API from one server, normally at port 5001. This keeps local setup simple and same-origin, while Express CORS configuration can support a separately hosted frontend if its exact origin and API base URL are configured.”

### 1:20–2:10 — Request and data flow

“When a user acts, a page handler calls the central API client through the in-memory DB facade. The client sends a fetch request with cookies and, for state-changing requests, a CSRF header. Express middleware handles security headers, parsing, CORS, CSRF, authentication and validation. Controllers then call domain authorization helpers and Mongoose models. MongoDB stores the durable records. A serializer converts ObjectIds to strings, and the UI fetches a fresh workspace snapshot and rerenders.”

### 2:10–3:00 — Database design

“Mongoose models cover identity, work and collaboration. Users join organizations through membership records, which can remain invited until the signed-in invitee accepts. Projects belong to organizations; tasks belong to projects; sprints group tasks; comments and activity connect to project/task/user context. Most relationships use ObjectId references, while project members are embedded with project roles. Indexes support lookups, task ordering and uniqueness. Transactions protect registration, organization creation, and project-member changes with their activity and notification records.”

### 3:00–3:50 — Authentication and file safety

“Passwords are bcrypt-hashed. Access is a short-lived signed JWT in an HttpOnly cookie. Refresh is an opaque random token; only its keyed hash is stored in the database, and rotation revokes the previous session. CSRF uses a readable nonce cookie echoed in a request header, and the server also checks Origin. Authorization happens server-side through organization and project access checks. File upload is genuinely implemented with Multer to local disk, plus metadata in MongoDB and extension/MIME/content checks. That is not equivalent to antivirus scanning or durable object storage.”

### 3:50–4:35 — Verification

“The current test run passed four Jest suites with twenty-seven tests and four Playwright browser tests. Jest covers HTTP boundaries, validation, static UI serving, CSRF cases, ObjectId serializers, and project membership/authorization. Playwright exercises selected auth, membership, project-ID/request-contract, project-switching, and task workflows against an isolated local MongoDB replica set, not Atlas. The health endpoint reported a connected database during the isolated browser run. The audit reports six low-severity findings through the Jest/deepmerge dependency tree; the forced fix would make a breaking Jest downgrade, so it needs a compatible update rather than an unsafe blind fix.”

### 4:35–5:00 — Honest next steps

“The main improvements are broader DB-backed authorization and upload tests, expanded browser coverage for files/accessibility/tenant boundaries, durable private object storage, a shared rate-limit store, paginated workspace hydration, and deciding whether global public counts are acceptable. Product workflows still missing include invitation email/pre-registration invites, password reset, scheduled notifications and ownership transfer. This is the verified boundary of the current implementation.”

## 23. Likely evaluator follow-ups

1. Show `npm test` and explain why it does not prove DB persistence.
2. Explain the difference between `User` and `OrganizationMembership`.
3. Demonstrate where project/task IDs are converted to strings.
4. Explain why refresh sessions are stored even though access uses JWT.
5. Describe how a request with another tenant's task ID is checked.
6. Explain what happens when the same refresh token is submitted twice.
7. Identify exactly where the file is stored and how the download route authorizes it.
8. Explain why `accept=` on an HTML file input is not validation.
9. Identify which user actions currently lack a UI integration.
10. Explain why a transaction is needed for registration's user/org/membership group.
11. Discuss whether global public stats should be exposed.
12. Explain how the API could be run behind HTTPS with `COOKIE_SECURE=true`.
13. Explain why cross-origin CORS, CSRF and authentication are separate concerns.
14. Explain the Jest audit issue and why `--force` was not run.
15. Describe what additional tests are needed before production.
