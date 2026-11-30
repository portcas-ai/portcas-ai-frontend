# PorTCAS AI — Frontend (Studio)

Copied out of `portcas-ai-backend` `main` (`infra-dev/manual-test-ui`, commit f790867).
`shared/env.ts` holds only the variables the Studio server reads; the backend owns its own schema.

The Studio is a small Bun server. It bundles the React app at startup and proxies `/api/*` to the
backend, adding the staff token on the server. The token never reaches the browser.

## Run locally

1. Start the backend API (default port 3000) from `../portcas-ai-backend`.
2. Copy `.env.example` to `.env` and set `STAFF_API_TOKEN` to a token registered in the backend
   (the backend's own `.env` also works: unknown variables are ignored).
3. `bun install`
4. `bun run dev` → open http://127.0.0.1:3001

Local mode only answers on `127.0.0.1`/`localhost` and refuses `NODE_ENV=production`.

## Hosted mode

Because the server adds a staff token to every allowed call, anyone who can open a hosted Studio
acts as that staff member. Hosted mode therefore puts **every** request, the page included, behind
HTTP Basic Auth and answers only on one public host.

| Variable | Value |
|---|---|
| `STUDIO_MODE` | `hosted` |
| `NODE_ENV` | `production` |
| `PORT` | The Studio's listen port (Render sets it) |
| `API_BASE_URL` | The backend's public https origin, e.g. `https://portcas-api.onrender.com` |
| `STUDIO_PUBLIC_HOST` | The Studio's own hostname, e.g. `portcas-studio.onrender.com` |
| `STUDIO_ACCESS` | `password` (default): Basic Auth on every request. `public`: no login until `STUDIO_PUBLIC_UNTIL`; anyone who can reach the host acts as the staff member, so use it only for a demo |
| `STUDIO_PUBLIC_UNTIL` | Required with `public`, at most 31 days ahead. ISO date (`2026-12-15` = 00:00 UTC) or date-time with offset (`2026-12-15T00:00:00+07:00`). Afterwards the Studio asks for the password again, or refuses everyone if none is set; no restart needed |
| `STUDIO_BASIC_AUTH_USER` | Login name (default `portcas`) |
| `STUDIO_BASIC_AUTH_PASSWORD` | Random, at least 16 characters; share it only with presenters. Optional with `public`, where it becomes the login after the demo window |
| `STAFF_API_TOKEN` | A staff token registered in the backend database |
| `PIPELINE_WORKER_ENABLED`, `POSTER_MAX_BYTES`, `SUPPLEMENTARY_*` | Same values as the backend |

The `Dockerfile` builds the hosted image. The backend repository's `render.yaml` deploys it on
Render next to the API; see the backend's `docs/RENDER_DEPLOY.md`.

## Test

`bun test` and `bun run typecheck`.
