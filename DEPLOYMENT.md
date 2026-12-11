# Netlify deployment

The production app runs as a Netlify site: Vite serves the React frontend and a Netlify Function handles `/api/v1/*`. The API uses PostgreSQL and keeps the existing `users`, `auth_sessions`, `expenses`, and `savings_goals` tables. On first request, it creates missing tables and indexes. Existing PostgreSQL records remain in place.

## Connect the repository

1. Import this Git repository in Netlify and choose the Free plan. It is $0/month and has a 300-credit monthly limit with a hard cap; sites pause when the limit is reached, so there is no overage charge on that plan. See [Netlify's Free plan](https://www.netlify.com/pricing/) for current details.
2. Netlify reads `netlify.toml` from the repository root. The build uses `frontend/`, runs `npm install && npm run build`, and publishes `frontend/dist` with its function in `frontend/netlify/functions/`.
3. Add the environment variables below under **Project configuration → Environment variables**. Set them for production and functions.
4. Deploy the site. The app and API share one origin, so leave `VITE_API_URL` empty.

## Environment variables

| Variable | Required | Value |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection URL, such as a Neon pooled connection string. |
| `GROQ_API_KEY` | For AI entry | Groq API key. Other features work without it. |
| `GROQ_MODEL` | No | Defaults to `openai/gpt-oss-20b`. |
| `APP_TIMEZONE` | No | Defaults to `Asia/Kolkata`; used for AI expense dates. |

Keep secret values in Netlify's environment variable settings; do not commit them. The function accepts both standard `postgresql://` and the existing backend's `postgresql+psycopg://` URL format.

## Free plan notes

The Free plan's 300 monthly credits are shared across deploys, compute, web requests, and bandwidth. Sites pause when the limit is reached. [Netlify's credit plan documentation](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/) describes current limits.

## Local development

The Python FastAPI backend remains available for local development through the existing Docker Compose setup. It is not used by the Netlify deployment. Configure `VITE_API_URL` only when running the frontend against a separate local API origin.
