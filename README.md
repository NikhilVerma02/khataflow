# KhataFlow — Expense Tracker

A mobile-first, local-first PWA for recording everyday payments, tracking monthly budgets, splitting expenses with a flatmate, and following each credit card's real billing cycle — plus an optional Python / FastAPI + Gemini API free-tier assistant.

See [AGENTS.md](./AGENTS.md) for the full product specification and business rules.

## Project Status

- **Phase 1 (Done):** Pure domain engine (`src/domain/`) — integer-paise money helpers, local `YYYY-MM-DD` date math (zero UTC conversion), split engine, card statement cycles, calendar & card summaries, budget status, and unit tests.
- **Phase 2 (Done):** Dexie (IndexedDB) schema & repositories, Zod validation, starter seed data, Add/Edit transaction screen, History (search, multi-filter, soft delete with Undo), Settings (budget, flatmate name, theme, cards/accounts/apps/categories CRUD & archive, delete all data), and light/dark mobile-first UI.
- **Phase 3 (Done):** Full Home dashboard (spend hero, budget progress bar, safe-to-spend-per-day, running balance with **Settle up** modal, credit card statement cards, recent entries) and Summary screen with Calendar Month (Apache ECharts donut & daily bar charts, breakdowns, shared items, Web Share/copy text) and Card Statement (cycle dates, editable single-statement due date, flatmate share inside bill, move late-posted transactions).
- **Phase 4 (Done):** PWA install & offline caching (`vite-plugin-pwa` + Workbox), generated app icons, versioned JSON backup & restore (with overwrite confirmation & 14-day reminder), formula-injection-safe CSV & lazy-loaded PDF exports, offline status indicator, GitHub Pages deploy workflow, and Playwright E2E tests (`360px` mobile & `1280px` desktop).
- **Phase 5 (Done):** Optional FastAPI backend (`server/`) calling Gemini API free tier (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`) via `google-genai`, secret access token auth, CORS restriction, per-IP rate limiting, zero prompt/expense logging, explicit privacy consent (off by default), **Quick Add**, **Ask My Data** (executed locally — no SQL, results never sent back), **Screenshot to Draft** (on-device Tesseract.js + PII masking + review), optional **Monthly Insights** (aggregated totals only), 32 English/Hinglish evaluation samples, and mocked automated tests.
- **Phase 6 (Done):** Multi-user sync backend (`server/app/auth.py`, `models.py`, `sync_routes.py`), Argon2id password hashing, HttpOnly + Secure + SameSite cookies, double-submit CSRF protection, auth/sync rate limiting, strict `user_id` isolation on every query, incremental `updatedAt` + soft-delete delta sync, Alembic migration (`0001_initial_schema`), user data export & account deletion, `Dockerfile`, `docker-compose.yml`, `Caddyfile` (HTTPS), daily `pg_dump` backup script, and optional frontend Account & Sync card in Settings.
- **Phase 7 (Done):** All 7 extras from §5.6 complete — **Recurring expenses** (monthly/weekly/yearly with Feb clamping, Dexie v2), **Budget alerts (80% & 100%)**, **Card due-date reminders** (7-day / today / overdue), **Category monthly spending limits**, **Savings goals** (Dexie v3 with target dates & ± contributions), **Bank/card CSV & PDF statement import** with smart duplicate detection (offline CSV + backend `pdfplumber`), and **Android PWA share target** for payment screenshots.
- **Phase 8 (Done):** **1-to-1 Splitwise-style Shared Flatmate Ledger** — invite by email or shareable code (`KHT-XXXX`), automatic perspective flip between both users' phones, creator-only edit/delete enforcement, strict privacy (only shared expenses/refunds/settlements sync — never private expenses, cards, apps, budgets, or goals), soft-delete propagation, Alembic `0002_shared_ledger` migration, and full cloud sync now including recurring expenses and savings goals.

## Prerequisites

- **Frontend:** Node.js 22+ (`v22.19.0`), npm 10+ (`10.9.3`)
- **Backend (Phase 5 live Gemini calls):** Python **3.11+** (required by the official `google-genai` SDK; mocked backend tests also run on Python 3.10).

## Frontend Setup & Commands

```bash
npm install
npx playwright install chromium   # one-time browser install for E2E tests
```

| Command | Purpose |
|---|---|
| `npm run dev` | Start local Vite dev server |
| `npm run typecheck` | Run strict TypeScript type check (`tsc --noEmit`) |
| `npm run lint` | Run ESLint across the repository |
| `npm run test:run` | Run all Vitest unit tests once |
| `npm run build` | Build production PWA bundle into `dist/` |
| `npm run preview` | Preview the production PWA locally |
| `npm run test:e2e` | Run Playwright E2E tests (`360px` mobile & `1280px` desktop) |

## Phase 5 Backend Setup (`server/`)

```bash
cd server
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env            # Windows (use cp on macOS/Linux)
```

Fill in `server/.env` (never commit it — it is gitignored):
- `GEMINI_API_KEY` — from Google AI Studio (**free tier only, do NOT enable billing**)
- `GEMINI_MODEL` — defaults to `gemini-3.5-flash-lite`
- `API_ACCESS_TOKEN` — generate with `python -c "import secrets; print(secrets.token_urlsafe(32))"`
- `ALLOWED_ORIGINS` — include your browser origin (e.g. `http://localhost:5173` or your GitHub Pages URL)

Run the server and tests:

```bash
# Run mocked backend tests (no API key needed)
python -m unittest discover -s server/tests -v

# Start the FastAPI server (serve behind HTTPS via Caddy in production)
cd server
uvicorn app.main:app --reload --port 8000

# Score the real configured model against 32 English & Hinglish samples
python eval/score_model.py
```

Then in the app: **Settings → AI Assistant** → read the free-tier privacy notice → tick consent → enter your server URL & access token → **Save AI settings**.

## Deploy Backend + PostgreSQL + HTTPS (Docker Compose & Caddy)

```bash
cp server/.env.example server/.env
# Fill in POSTGRES_PASSWORD, API_DOMAIN, ALLOWED_ORIGINS, API_ACCESS_TOKEN, GEMINI_API_KEY
docker compose up -d --build
```

Services started:
- `db` — PostgreSQL 16 with persistent volume
- `api` — FastAPI (runs `alembic upgrade head` automatically on boot)
- `caddy` — Automatic HTTPS reverse proxy with HSTS & security headers
- `backup` — Daily compressed `pg_dump` backup into `./backups/` (keeps last 30 days)

## Deploy Frontend to GitHub Pages

1. Push this repo to GitHub on branch `main`.
2. In your GitHub repo settings: **Settings → Pages → Build and deployment → Source → GitHub Actions**.
3. `.github/workflows/deploy.yml` runs `typecheck`, `lint`, `test:run`, `build`, and deploys `dist/` over HTTPS automatically.

## License

MIT — see [LICENSE](./LICENSE).
