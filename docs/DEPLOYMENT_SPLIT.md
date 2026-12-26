# Split Deployment Guide — Vercel (Frontend) + Render (Backend) + Appwrite Cloud

## Architecture
- **Vercel** (`unnati-vishnoi/home-rental-platform`, branch `master`): TanStack Start SSR frontend + thin server functions (`src/lib/api/appwrite.functions.ts`). No `APPWRITE_API_KEY` on Vercel.
- **Render** (`render.yaml`, `backend/`): Node.js HTTP API (`backend/src/index.mjs`) owning all privileged `node-appwrite` calls (session verification via `Users.listSessions`, profile provisioning, favorites, inquiries, admin role lookup, health check).
- **Appwrite Cloud**: existing database, auth users, sessions, schema and permissions remain unchanged.
- **Session bridge:** browser logs in via Appwrite Web SDK → `establishSessionFn` on Vercel forwards `(userId, sessionId)` to Render → Render verifies via `users.listSessions`, provisions the profile, and returns `Set-Cookie: mmn_session=...; HttpOnly; Secure; SameSite=Lax` → Vercel mirrors the HttpOnly cookie onto the Vercel domain. Vercel SSR loaders forward this cookie to Render on every request.
- **Local dev:** when `BACKEND_URL` is unset, the existing monolithic TanStack server functions run directly against Appwrite — no Render service required locally.

## 1. Deploy Render backend first
1. In Render Dashboard → **Blueprint** → link `UnnatiVishnoi/home-rental-platform` and apply `render.yaml` (or create a Web Service manually with root directory `backend`).
2. Settings:
   - Runtime: Node
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Health Check Path: `/health`
3. Environment variables (Render → Environment):
   - `APPWRITE_ENDPOINT`, `APPWRITE_PROJECT_ID`, `APPWRITE_DATABASE_ID`, `APPWRITE_API_KEY` (scopes: `users.read`, `users.write`, `sessions.write`, `databases.read`, `databases.write`, `tables.read`, `tables.write`, `columns.write`, `indexes.write`, `rows.read`, `rows.write`)
   - `APPWRITE_PROFILES_TABLE_ID=6b2e79c4002c65b176e7`, `APPWRITE_PROPERTIES_TABLE_ID=6b2e7b57003d8b534921`
   - `CORS_ORIGINS=https://home-rental-platform-six.vercel.app` (add local origins only for testing)
   - `COOKIE_SAMESITE=Lax`, `NODE_ENV=production`
4. Verify `https://<render-service>.onrender.com/health` returns `{"status":"ok"}`.

## 2. Deploy Vercel frontend
1. Existing Vercel project `unnati-vishnoi/home-rental-platform` → Git `UnnatiVishnoi/home-rental-platform`, production branch `master`, framework preset **TanStack Start**, build command `vite build` (or `npm run build`), root `.`.
2. Environment variables (Vercel → Project Settings → Environment Variables, Production):
   - `VITE_APPWRITE_ENDPOINT`, `VITE_APPWRITE_PROJECT_ID`, `VITE_APPWRITE_DATABASE_ID`
   - `VITE_APPWRITE_PROPERTIES_TABLE_ID=6b2e7b57003d8b534921`, `VITE_APPWRITE_PROFILES_TABLE_ID=6b2e79c4002c65b176e7`
   - `BACKEND_URL=https://<render-service>.onrender.com` (server-only; **never** prefix with `VITE_`)
   - **Do not set `APPWRITE_API_KEY` on Vercel.**
3. Push to `master` (or run `npx vercel@latest deploy --prod`) and verify https://home-rental-platform-six.vercel.app.

## 3. Appwrite Console checks
- Platforms → Web app must include `home-rental-platform-six.vercel.app` (already registered).
- Do not change database schema, table permissions, users or sessions.

## CORS, cookies & CSRF
- Render allowlists `CORS_ORIGINS`, responds with `Access-Control-Allow-Credentials: true` and handles `OPTIONS` preflight; disallowed origins get 403.
- State-changing Render requests require both an allowlisted `Origin` and header `x-requested-with: HomeRentalPlatform`.
- `mmn_session` is HttpOnly, Secure, `SameSite=Lax` when bridged via Vercel same-origin server functions. Set `COOKIE_SAMESITE=None` only if the browser calls Render directly cross-site.
- Vercel keeps `createCsrfMiddleware` in `src/start.ts` for its own server functions.

## Verification checklist
1. `curl https://<render-service>.onrender.com/health` → 200 `{"status":"ok"}`.
2. `curl -X OPTIONS https://<render-service>.onrender.com/api/auth/establish -H "Origin: https://home-rental-platform-six.vercel.app" -H "Access-Control-Request-Method: POST"` → 204 with allow-origin header.
3. Browser: `/`, `/properties`, `/properties/skyline-penthouse` → 200; `/dashboard`, `/admin` → 307 when unauthenticated.
4. Manual registration/login (one controlled attempt after rate-limit reset) → `/dashboard` loads, `mmn_session` HttpOnly cookie present on Vercel domain, `profiles` row created once.
5. Check Vercel client bundle contains no `APPWRITE_API_KEY` or backend secrets.
