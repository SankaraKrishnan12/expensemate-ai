# Container deployment

This Compose stack runs the API and frontend together. The frontend proxies `/api` to the API, so authentication cookies stay same-origin. PostgreSQL is managed externally; set `DATABASE_URL` to your Neon or other PostgreSQL connection string.

1. Copy `.env.example` to `.env` and set `DATABASE_URL` and `GROQ_API_KEY`.
2. Set `FRONTEND_URL` to the exact public frontend origin. For HTTPS, use the `https://` origin so auth cookies are secure.
3. Start the stack with `docker compose up --build -d`.
4. Open the host on port `APP_PORT` (8080 by default). Check service status with `docker compose ps` and logs with `docker compose logs -f`.

The backend creates missing tables and applies the existing ownership-column upgrade on startup. Keep `.env` out of source control. For a public deployment, terminate TLS at the hosting platform or a reverse proxy and configure its domain as `FRONTEND_URL`.

## Render

The root `render.yaml` defines a Docker API service and a static frontend. Create a Blueprint from this repository in Render and select the `main` branch. Render prompts for `DATABASE_URL`, `FRONTEND_URL`, and `GROQ_API_KEY`; use the exact frontend `onrender.com` URL for `FRONTEND_URL`. The Groq key may be blank if AI requests are not needed yet. The frontend API URL is linked automatically to the API service.
