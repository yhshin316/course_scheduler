# ScheduleSpark frontend

The frontend is a React 19 single-page app built with Vite. It calls the ScheduleSpark ASP.NET Core API and uses Google Identity Services to sign users in.

## Requirements

- Node.js 20.19 or later and npm.
- The API and MongoDB for live scheduling data; see the [root README](../README.md) for local setup.

## Run locally

From this folder, create `.env.local` and use the same Google Web client ID configured on the API:

```dotenv
VITE_API_BASE_URL=http://localhost:8080
VITE_GOOGLE_CLIENT_ID=your-web-client-id.apps.googleusercontent.com
```

Install and start Vite:

```powershell
npm ci
npm run dev
```

Open the Vite URL, usually <http://localhost:5173>. Add that exact origin to the Google OAuth client's **Authorized JavaScript origins**. Restart Vite after changing `.env.local`.

## Main workflows

- **Planning Workspace:** choose a semester, maintain offerings and resources, review constraints and university blocks, and import data.
- **Schedule Builder:** generate and edit a weekly schedule, review conflicts, and export or print it.
- **Conflict Review:** inspect affected assignments and suggested actions.
- **Saved Drafts:** open, duplicate, delete, compare, and restore schedule versions.

Navigation uses the URL hash so browser back/forward works across sections.

## Commands and tests

```powershell
npm run dev       # Start Vite
npm run build     # Build static assets in dist/
npm run preview   # Preview the production bundle locally
npm run lint      # Run Oxlint
npm run test:unit # Run assignment suggestion rules without backend services
npm run test:e2e  # Run Playwright system tests (requires dedicated test MongoDB)
```

See the [project testing guide](../ScheduleSpark/ScheduleSpark.Api/TESTING.md) for test setup and the latest test summary.

Latest browser test result (2026-12-01): **12 passed, 0 failed**.
Assignment recommendation unit tests: **16 passed, 0 failed** (`npm run test:unit`).

## Production deployment

The frontend Dockerfile builds Vite assets and serves them with Nginx on port 8080. `VITE_API_BASE_URL` and `VITE_GOOGLE_CLIENT_ID` are build-time values, so pass them as Docker build arguments when creating the production image. Changing Cloud Run runtime environment variables after the image is built does not change those baked-in frontend values.

Follow the [Google Cloud deployment guide](../ScheduleSpark/ScheduleSpark.Api/DEPLOYMENT.md) for the complete frontend, API, MongoDB Atlas, CORS, OAuth, and secrets setup.

For local Docker use, provide the API URL and Google client ID at image build time:

```powershell
docker build `
  --build-arg VITE_API_BASE_URL=http://localhost:8080 `
  --build-arg VITE_GOOGLE_CLIENT_ID=your-web-client-id.apps.googleusercontent.com `
  -t schedulespark-frontend .
docker run --rm -p 8081:8080 schedulespark-frontend
```

The Vite development server does not proxy API requests. The frontend calls the API origin directly, which must allow the frontend origin through CORS.
