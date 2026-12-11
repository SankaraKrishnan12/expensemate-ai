# ExpenseMate

ExpenseMate is a personal expense tracker with a calendar activity view, savings goals, and optional AI-assisted expense entry. The interface is built with React and Vite. The production deployment runs on Netlify, with a Netlify Function API backed by PostgreSQL. A Python FastAPI implementation and Docker Compose setup are also included for local development and self-hosting.

## Project report

### Purpose

ExpenseMate helps an individual record and review spending, see expense activity by date, and track progress toward savings targets. AI entry lets a user describe an expense in natural language; the service extracts its details and saves it only when the amount is clear.

### Main features

- Email and password sign-up, login, and logout.
- Per-user expense records with amount, currency, category, description, and date.
- Manual and AI-assisted expense entry, including equal expense splits.
- Monthly spending summary and recent transaction list.
- Calendar heatmap with a daily expense list.
- Savings goals with target dates, progress, and contributions.
- Responsive layout with overview, calendar, goals, and transaction tabs.

### Architecture

```text
Browser (React + Vite)
        |
        | /api/v1/*
        v
Netlify Function (Node.js) ---- PostgreSQL
        |
        +---- Groq API (optional, AI entry)
```

The frontend and API share one origin on Netlify. The function in `frontend/netlify/functions/api.mjs` handles the `/api/v1/*` routes and persists users, sessions, expenses, and savings goals in PostgreSQL. AI expense parsing calls Groq using its OpenAI-compatible chat completions API. The API key stays in server-side environment variables.

The `backend/` directory contains a Python FastAPI implementation of the same core features. `compose.yaml` runs that API with the static frontend in Docker; the frontend's Nginx configuration proxies API requests to FastAPI.

### Technology

| Area | Technology |
| --- | --- |
| Frontend | React, Vite, JavaScript, CSS |
| Production API | Netlify Functions, Node.js |
| Local/self-hosted API | Python, FastAPI, SQLAlchemy |
| Database | PostgreSQL |
| AI expense parsing | Groq API, optional |
| Containerized local stack | Docker Compose, Nginx |

### Data model

- **User**: name, unique email, password hash.
- **Auth session**: hashed session token, user reference, expiry.
- **Expense**: user, amount, currency, category, description, expense date.
- **Savings goal**: user, goal name, target and saved amounts, currency, optional target date.

## Run locally

### Docker Compose

Requirements: Docker Compose and a reachable PostgreSQL database. From the repository root, create `.env` from the example and set `DATABASE_URL`:

```sh
cp .env.example .env
docker compose up --build
```

On Windows PowerShell, use `Copy-Item .env.example .env` for the first command. Open `http://localhost:8080` after the containers start. Set `GROQ_API_KEY` in `.env` to enable AI entry; manual entry works without it.

### Run the frontend and FastAPI separately

1. Set `DATABASE_URL` and `FRONTEND_URL=http://localhost:5173` in `backend/.env` (copy `backend/.env.example`). Add `GROQ_API_KEY` if you want AI entry.
2. Install the Python dependencies and start the API:

   ```sh
   cd backend
   python -m venv .venv
   # Activate the virtual environment, then:
   pip install -r requirements.txt
   uvicorn app.main:app --reload --port 8000
   ```

3. In another terminal, start the Vite frontend:

   ```sh
   cd frontend
   npm ci
   npm run dev
   ```

   Open `http://localhost:5173`. Vite proxies `/api` and `/health` to the local API at port 8000.

## Environment variables

| Variable | Used by | Required | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | Netlify / FastAPI | Yes | PostgreSQL connection URL. |
| `GROQ_API_KEY` | Netlify / FastAPI | Optional | Enables AI expense entry. |
| `GROQ_MODEL` | Netlify / FastAPI | No | Groq model name; defaults to `openai/gpt-oss-20b`. |
| `APP_TIMEZONE` | Netlify / FastAPI | No | Time zone for AI-generated default dates; defaults to `Asia/Kolkata`. |
| `FRONTEND_URL` | FastAPI | No | Allowed frontend origin for local API CORS; defaults to `http://localhost:5173`. |
| `APP_PORT` | Docker Compose | No | Local web port; defaults to `8080`. |
| `VITE_API_URL` | Vite frontend | No | API origin when using a separate API host. Leave empty for same-origin Netlify and Docker Compose routing. |

Use `.env.example`, `backend/.env.example`, and `frontend/.env.example` as templates. Do not commit real credentials or `.env` files.

## Netlify deployment

Connect the repository to Netlify and deploy the `main` branch. The root `netlify.toml` contains the build and routing configuration:

- Base directory: repository root (leave blank in the UI).
- Build command: `npm ci --prefix frontend && npm run build --prefix frontend`
- Publish directory: `frontend/dist`
- Functions directory: `frontend/netlify/functions`

Set `DATABASE_URL` in Netlify's environment variables. Set `GROQ_API_KEY` to enable AI entry. `GROQ_MODEL` and `APP_TIMEZONE` are optional. Leave `VITE_API_URL` empty when the frontend and function are served from the same Netlify site. Keep all secret values in deployment environment settings, never in source control.

## API overview

All application endpoints use `/api/v1` and require an authenticated session except sign-up, login, and logout.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/auth/signup` | Create an account. |
| `POST` | `/auth/login` | Start a session. |
| `POST` | `/auth/logout` | End the current session. |
| `GET` | `/auth/me` | Return the current user. |
| `GET`, `POST` | `/expenses` | List or add expenses; listing supports date filters and pagination. |
| `GET` | `/expenses/summary` | Summarize spending by category for a date range and currency. |
| `GET`, `POST` | `/goals` | List or create savings goals. |
| `POST` | `/goals/:id/contributions` | Add savings to a goal. |
| `POST` | `/agent/expense` | Parse a natural-language expense with Groq and save it when details are clear. |

## Build

```sh
npm ci --prefix frontend
npm run build --prefix frontend
```
