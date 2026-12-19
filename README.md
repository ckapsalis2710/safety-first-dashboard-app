# 🦺 SafetyFirst Dashboard

**SafetyFirst Dashboard** is an interactive web application for construction site safety supervision. It provides real-time worker monitoring, PPE (Personal Protective Equipment) compliance analysis, incident detection, and personalized improvement recommendations using data from robots (Unitree), wearable sensors, and incident logs.

## 🌐 Live Demo & Source

- **Live demo:** <https://safety-first-dashboard-app.vercel.app/>
- **Repository:** <https://github.com/ckapsalis2710/safety-first-dashboard-app>

---

## ✨ Features

| Page | Description |
|------|-------------|
| **Dashboard** | KPI cards (worker count, PPE compliance, active alerts), worker table with search/filter, worker details (PPE status, heart rate trend), alerts panel with severity/worker filtering |
| **Workers** | 30-day compliance trend (line chart), biometrics (heart rate, fatigue), incidents & violations log per worker |
| **Role Analysis** | Compliance rate comparison by role (horizontal bar chart), top violations per role, detailed statistics table |
| **Sites** | Site summary with KPI cards, 6-month compliance trend (line chart), risk zone map with site markers, risk zones |
| **Incidents** | Monthly incident trend (bubble chart), distribution by shift hour (bar chart), top incident conditions, incident log |
| **Robot Unitree** | Simulated camera live feed, robot status (battery, connection, mode, temperature, gas), sorted detection list, patrol route |
| **Recommendations** | Personalized PPE recommendations per worker (based on actual PPE gaps), send/acknowledge recommendations, data sources overview |
| **Loading Skeletons:** | Enhances user experience with smooth loading states across all pages (Dashboard, Sites, Robot, etc.), indicating when data is being fetched |

---

## 🛠️ Tech Stack

| Technology | Usage |
|------------|-------|
| **React 19** | UI library |
| **TypeScript 6** | Static typing |
| **Vite 8** | Build tool & dev server |
| **MUI 9** (Material UI) | UI components & theming (light/dark) |
| **React Router 7** | SPA routing |
| **Recharts 3** | Charts (Bar, Line) |
| **Emotion 11** | CSS-in-JS styling |

---

## 🚀 Installation & Usage

```bash
# 1. Install dependencies
npm install

# 2. Start development server (hot-reload)
npm run dev
```

The app will be available at **http://localhost:5173**.

### Local PostgreSQL

The local Alerts API reads and acknowledges alerts in PostgreSQL. Start the database and configure a server-only `DATABASE_URL` before starting Express.

```bash
docker compose up -d --wait db
cp .env.example .env.server.local
npm run db:check
```

In PowerShell, use `Copy-Item .env.example .env.server.local` in place of `cp`. The database is bound to `127.0.0.1:5433`; the example credentials are for local use only.

The named `postgres-data` volume stores both `safetyfirst_dev` and `safetyfirst_test`. The PostgreSQL image creates the development database and runs `docker/postgres/init-test-db.sql` to create the test database on first initialization. Existing volumes are preserved. If you already have an initialized volume without the test database, create it once with:

```bash
docker compose exec -T db psql -U safetyfirst -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE safetyfirst_test"
```

To check the separate test database, copy `.env.example` to `.env.server.test.local`, change the database name at the end of `DATABASE_URL` to `safetyfirst_test`, and run:

```bash
node --env-file=.env.server.test.local server/db/check.ts
```

These files are ignored by Git and loaded by Node for the check. An already exported `DATABASE_URL` takes precedence; clear it before checking the database specified by an environment file. Keep the URL on the server and never give it a `VITE_` prefix. The databases share the local server and credentials but have separate data and schemas. Existing HTTP tests still use in-memory alerts.

Use `docker compose stop db` to stop PostgreSQL while retaining the volume. Neither Express startup nor `db:check` applies migrations or resets data.

### Database migrations

Apply the committed migrations explicitly from the repository root. Clear any exported URL so the chosen environment file selects the target database.

```powershell
Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
node --env-file=.env.server.local ./node_modules/drizzle-kit/bin.cjs migrate
node --env-file=.env.server.test.local ./node_modules/drizzle-kit/bin.cjs migrate
```

With `DATABASE_URL` already set to the intended database, use `npm run db:migrate`. For schema changes, run `npm run db:generate -- --name=describe_change` and review the generated SQL before applying it. Drizzle tracks applied migrations in its own schema.

### PostgreSQL Alerts API

After applying migrations and, for demo data, running the explicit seed command below, start Express and Vite in separate terminals:

```bash
npm run dev:server
npm run dev
```

Express listens on port 3001 by default. Vite forwards `/api` requests from port 5173 to `http://localhost:3001`. Both `dev:server` and `start:server` load `.env.server.local` when present; an exported `DATABASE_URL` takes precedence. The URL is required. For compiled execution, run `npm run build:server` followed by `npm run start:server`. SIGINT/SIGTERM shutdown drains HTTP requests and closes the pg pool.

`GET /api/alerts` returns the complete worker-linked alert collection, including acknowledged alerts, ordered by occurrence descending and ID ascending. Site-wide records with a null worker remain in PostgreSQL and are excluded from this worker-focused API. `PATCH /api/alerts/:id/acknowledge` atomically sets the first acknowledgement timestamp and preserves it on retries. Unknown and workerless IDs return 404. Acknowledgement records receipt of an alert independently of hazard resolution. Database query failures return JSON 500 responses. `GET /health` remains a lightweight liveness check.

Run the PostgreSQL HTTP tests with `npm run test:api:db`. They require a running PostgreSQL service, migrated and empty `safetyfirst_test`, and `.env.server.test.local` pointing to it. An inherited URL pointing to development is rejected before connecting. These tests use an ephemeral HTTP server with queries bound to a single rollback transaction. They serialize fixture setup with database table locks and leave all seven tables empty. This verifies HTTP behavior and actual SQL, but does not exercise concurrent transactions on separate connections. A closed pg pool verifies error responses without disrupting the database. Existing `npm run test:server` tests remain isolated in-memory HTTP tests.

### Deterministic demo seed

After migrations, seed an empty local development database explicitly:

```powershell
Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
npm run db:seed
# Optional reproducible overrides
npm run db:seed -- --seed=42 --reference-date=2026-11-26T18:00:00.000Z
```

The command reads `.env.server.local`. It accepts only loopback connections to `safetyfirst_dev` or `safetyfirst_test`, with `NODE_ENV` unset, `development`, or `test`. It locks and checks all seven tables before inserting in one transaction. Any existing row aborts the seed, and any insertion failure rolls back the entire operation. The command closes its pool on success or failure.

The synthetic scenario preserves the existing 15 worker identities and three construction sites. Defaults are integer seed `20261126` and reference instant `2026-11-26T18:00:00.000Z`. A 32-bit linear congruential generator controls measurement values and gaps. IDs use explicit sequences in a fixed UUID namespace (alerts use sequential opaque text IDs). IDs are stable across seed overrides. Alerts span 90 calendar dates with six recent unacknowledged records, and 24 incidents store dates and shifts. W-101 has older events from a Site B visit while currently assigned to Site A.

Readings and manual PPE observations cover 30 completed UTC dates, sampled at 10:00 UTC, with deliberate gaps. Sites report in `Europe/Athens`; the chosen default samples fall on the same local reporting date. Incident dates are explicit calendar dates without invented incident times. Two wearable heartbeats are stale relative to the reference instant. Freshness in this fixed historical sample must be assessed against that instant. Suspected hazards in alerts are supervisor reports, independent of daily sensor samples and PPE observations.

Run all four seed tests, including the PostgreSQL integration test, with:

```powershell
npm run test:seed
```

Prerequisites are a running local PostgreSQL service, an already migrated and empty `safetyfirst_test` database, and an ignored `.env.server.test.local` file containing its `DATABASE_URL`. Copy `.env.example` to that file and change the database name to `safetyfirst_test`. Expected output is **4 passed, 0 skipped**. Missing configuration, an unavailable database, or a target other than `safetyfirst_test` fails the command.

Node gives an exported `DATABASE_URL` precedence over the environment file. The test checks the target before creating its pool and rejects `safetyfirst_dev`. If a stale shell variable causes failure, clear it with `Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue` in PowerShell or `unset DATABASE_URL` in Bash, then rerun the command.

The database test uses nested transactions and rolls back all verification rows. It fails if the database contains application data. Keep the test database empty by running the persistent demo seed against development only.

---

## 📜 Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start development server |
| `npm run build` | TypeScript compilation + production build (output: `dist/`) |
| `npm run preview` | Preview production build locally |
| `npm run lint` | Lint code with ESLint |
| `npm run db:check` | Run `SELECT 1` against the server-only `DATABASE_URL` |

---

## 📁 Project Structure

```
safety-first-dashboard-app/
├── index.html
├── package.json
├── vite.config.ts
├── eslint.config.js
├── public/
└── src/
    ├── main.tsx                 # Entry point
    ├── App.tsx                  # Routing & ThemeProvider
    ├── index.css                # Global styles & Inter font
    ├── types/index.ts           # TypeScript types
    ├── theme/theme.ts           # MUI theme (light/dark)
    ├── data/
    │   ├── mockData.ts          # Mock data
    │   └── enrichedData.ts      # Data helpers
    ├── components/
    │   ├── common/
    │   │   ├── Layout/Layout.tsx
    │   │   ├── Layout/Sidebar.tsx
    │   │   ├── PageHeader.tsx
    │   │   └── NotificationMenu.tsx
    │   └── dashboard/
    │       └── WorkerDetails.tsx
    └── pages/
        ├── Dashboard.tsx
        ├── WorkerHistoryPage.tsx
        ├── RoleAnalysisPage.tsx
        ├── SitesPage.tsx
        ├── IncidentsPage.tsx
        ├── RobotPage.tsx
        └── RecommendationsPage.tsx
```

---

## 🌗 Theme

Supports **Light** and **Dark** mode. Toggle via the sun/moon icon in the page header.

---

## 📊 Data Sources

The app uses **mock data** for demonstration. The simulated data sources include:

| Source | Description |
|--------|-------------|
| **Robot Unitree** | PPE violation detection, obstacle detection, unauthorized entry detection |
| **Wearable Sensors** | Heart rate, fatigue level, battery status, connection status |
| **Incident Logs** | Incident records with environmental conditions (weather, temperature, humidity, lighting) |
| **AI Analysis Engine** | Compliance score calculation, trends, personalized recommendations |

---

## 🧪 Production Roadmap

- Replace mock data with real API calls (REST / GraphQL)
- Add authentication & authorization
- Unit & integration tests (Vitest + React Testing Library)
- WebSocket for real-time updates
- Docker containerization
- CI/CD pipeline

