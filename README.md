# PorTCAS AI — Frontend (Studio)

Copied out of `portcas-ai-backend` `main` (`infra-dev/manual-test-ui`, commit f790867).
`shared/env.ts` is a copy of the backend's `src/shared/env.ts`.

## Run

1. Start the backend API (default port 3000) from `../portcas-ai-backend`.
2. Copy `.env.example` to `.env` here and use the same values as the backend `.env`
   (at least `PORT`, `MANUAL_TEST_UI_PORT`, `STAFF_API_TOKEN`).
3. `bun install`
4. `bun run dev` → open http://127.0.0.1:3001
