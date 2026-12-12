# Kāryon

Kāryon is a vanilla HTML/CSS/JavaScript project workspace backed by an Express API and MongoDB Atlas. The existing landing page, dashboard, styles, and interactions remain in place; browser data is hydrated from the API into an in-memory view cache. MongoDB is the source of truth.

## Requirements

- Node.js 22 or newer and npm
- A MongoDB Atlas database on a replica set (Atlas clusters support the transactions used for workspace creation)

## Local setup

1. Create an Atlas database user with `readWrite` access to the application database. Add your development IP address under **Network Access**; avoid allowing access from all IP addresses except for a temporary, controlled setup.
2. Copy `backend/.env.example` to `backend/.env`.
3. Set `MONGODB_URI` to the Atlas connection string and replace both token secrets with independent, random values of at least 32 characters. Keep the `.env` file private.
4. Install dependencies and start the application:

   ```sh
   cd backend
   npm install
   npm run dev
   ```

5. Open `http://localhost:5001`. The Express server serves the existing `index.html`, `dashboard.html`, CSS, JavaScript, and public assets as well as `/api/v1`.

The backend defaults to port `5001`; macOS Control Center may use port `5000`, which Kāryon does not use. The frontend API client defaults to the current page's origin, keeping the served frontend and API same-origin. For a separately served frontend, set `FRONTEND_ORIGIN` to its exact origin and set `window.KARYON_CONFIG.apiBaseUrl` before `js/api.js` loads to the backend URL ending in `/api/v1`.

### Environment variables

| Variable | Purpose |
|---|---|
| `PORT` | Express port; defaults to `5001`. |
| `NODE_ENV` | `development`, `test`, or `production`. |
| `MONGODB_URI` | Atlas connection string; required to start the server. |
| `FRONTEND_ORIGIN` | Exact browser origin allowed to call the API. |
| `ACCESS_TOKEN_SECRET` | Private signing secret for short-lived access JWTs (minimum 32 characters). |
| `REFRESH_TOKEN_SECRET` | Independent HMAC key used to hash opaque refresh tokens at rest (minimum 32 characters). |
| `ACCESS_TOKEN_TTL` | Access-cookie/JWT lifetime, for example `15m`, `1h`, or `1d`. |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh-session lifetime in days. |
| `COOKIE_SECURE` | Set to `true` behind HTTPS; required in production. |
| `COOKIE_SAME_SITE` | `strict`, `lax`, or `none`; `none` requires secure cookies. |
| `MAX_FILE_SIZE_MB` | Maximum upload size; defaults to 10 MB. |
| `UPLOAD_DIR` | Optional local directory for uploaded files; defaults to `backend/uploads`. |

Use unique, high-entropy secrets for each environment. Do not commit `.env`, Atlas credentials, signing secrets, or uploaded files.

## Development and verification

The React frontend is kept in `frontend/` and uses JavaScript `.jsx` files with Vite.

```sh
# Terminal 1: existing Express API
cd backend
npm install
npm run dev

# Terminal 2: React frontend
cd frontend
npm install
npm run dev
```

The Vite development server runs on `http://127.0.0.1:5173` and proxies `/api` to Express on port `5001`.

For the React production build:

```sh
cd frontend
npm run build
cd ../backend
npm start
```

Express serves `frontend/dist` for `/`, `/dashboard`, and direct React route refreshes while `/api/v1/*` remains the API namespace.

```sh
cd backend
npm run dev       # Start the API and existing frontend
npm test          # API/security/static-serving tests (does not require a live database)
npm run test:e2e  # Browser tests (requires isolated local MongoDB replica set; see below)
npm audit         # Check dependency advisories
npm run seed      # Explicitly create/update the development demo workspace
```

The seed command requires a configured database and is intended only for development. It creates `demo@karyon.app` with password `demo1234` and sample workspace content. Do not run it in production.

`npm test` checks health responses, authentication boundaries, CSRF/CORS enforcement, validation, and frontend asset serving without creating or changing database records. The Playwright suite exercises authentication, project/task/comment/sprint persistence, project switching, invitation acceptance, and the project-member API request contract through a browser. It requires a local MongoDB replica set named `karyonqa` at `127.0.0.1:27018` and an unused port `5002`; it creates a uniquely named `karyon_e2e_*` database and drops only that database at teardown. It does not use Atlas. The running application should report `"database":"connected"` at `http://localhost:5001/api/v1/health` when Atlas is reachable.

## Backend layout and API

The backend is organized under `backend/src/` into configuration, Mongoose models, controllers, services, routes, middleware, validators, and tests. The server connects to MongoDB before listening, uses a shared Mongoose connection, and handles shutdown signals.

All API routes use `/api/v1`. Implemented route groups include:

- Authentication: registration, login, refresh, logout, logout-all, current profile, profile update, and password change.
- Workspace and organizations: workspace hydration, organization CRUD/settings, membership listing/role changes/removal/leave, and pending invitation acceptance.
- Projects: organization project listing/creation, project detail/update/archive/summary, membership management, and activity.
- Tasks: project listing with validated pagination/search/filters, create/update/archive, status/assignee/position changes, comments, and task activity.
- Sprints: list/create/update, planned-to-active and active-to-completed transitions, and deletion.
- Teams: organization team listing/creation and team detail/update/deletion/member management.
- Collaboration: comments, mentions, notifications/read state, activity, and project file upload/metadata/download/deletion.
- Public health and aggregate landing-page counts.

Authentication uses HttpOnly access and refresh cookies, server-side hashed refresh-session records, refresh rotation, logout revocation, and a CSRF double-submit token for state-changing requests. API authorization checks active organization membership and project visibility/roles; browser-supplied tenant identifiers are checked server-side.

## Data and current scope

- Users, memberships, organizations, projects, tasks, sprints, teams, comments, notifications, activity, uploaded-file metadata, and refresh sessions are stored in MongoDB.
- Files are stored on local disk for development, with metadata in MongoDB. Production deployments should use durable private object storage and a shared volume or remote storage service instead of an ephemeral application filesystem.
- Browser application records are not persisted to localStorage. Only the API-hydrated in-memory cache is used for rendering.
- Organization owners/admins can record a pending invitation for an existing Karyon account from the project team flow; the invitee must sign in and accept before project access is granted. The app does not send invitation email, and an unknown email must register before an organization admin can invite that account. Email verification, password reset, scheduled deadline notifications, ownership transfer, and a dedicated profile/settings screen are not implemented.
- Some dashboard views hydrate authorized workspace records together for compatibility with the current UI. Resource endpoints also provide pagination where implemented; very large workspace-specific datasets should be moved to paginated dashboard queries before production scale.

## Common setup issues

- **Port 5001 is already in use:** check for an existing Kāryon server before starting another instance. Do not terminate unrelated processes; use a different explicit `PORT` only when intentionally running a separate instance.
- **MongoDB connection fails:** verify the Atlas connection string in `backend/.env`, the database user's permissions, and Atlas Network Access for the current development IP. The server fails before listening if the database cannot connect.
- **Browser API requests are blocked:** use the exact origin in `FRONTEND_ORIGIN` (including scheme and port). Keep the frontend API URL set to the backend origin and `/api/v1`.
- **Cookies do not work in production:** serve over HTTPS and set `COOKIE_SECURE=true`; when using `COOKIE_SAME_SITE=none`, secure cookies are mandatory.
