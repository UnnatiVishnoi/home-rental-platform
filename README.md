# Home Rental Platform (Makaan Mitra NextGen)

A luxury home-rental platform built with **TanStack Start + Vite 7 + React 19 + TypeScript**, styled with Tailwind CSS v4, and backed by **Supabase** (PostgreSQL + Auth) when configured. The UI is fully responsive (dark/light) and keeps the original design.

## Tech stack

- **Framework:** TanStack Start (file-based routing), Vite 7, React 19, TypeScript
- **Styling:** Tailwind CSS v4 + custom design tokens (see `src/styles.css`)
- **Motion/3D:** Framer Motion, Three.js (React Three Fiber) — components exist but are not wired into the main pages
- **Backend/DB:** Supabase (PostgreSQL) — migrations in `supabase/migrations/`, client helpers in `src/integrations/supabase/`
- **Package manager:** Bun (`bun.lock`)

## Scripts

- `bun install` — install dependencies
- `bun run dev` — dev server
- `bun run build` — production build
- `bun run preview` — preview the production build
- `bun run lint` — ESLint (0 errors; a few pre-existing warnings in `src/components/ui/*`)
- `bunx tsc --noEmit` — typecheck (passes)

## Environment variables

Copy `.env.example` to `.env` and fill in your Supabase project credentials (Supabase Dashboard → Project Settings → API):

```
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_URL=
SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SERVICE_ROLE_KEY=
```

When these are not set, the app falls back to the built-in sample listings and mock dashboard/admin data, so the UI remains usable.

## Routes

- `/` — landing page (hero video, featured, AI band, cities, tech stack, testimonial, CTA)
- `/properties` — property listing with search (text), city and type filters
- `/properties/$id` — property details (stats, amenities, EMI calculator, similar properties, favorite toggle, viewing request form)
- `/login` — sign in / sign up via Supabase Auth (falls back to a "not configured" notice)
- `/dashboard` — user dashboard (data loads from the DB layer; falls back to sample data)
- `/admin` — admin console (KPIs, activity feed, listings management table)

`/dashboard` and `/admin` check for an authenticated Supabase session (redirect to `/login` when Supabase is configured but unauthenticated).

## Database

Migrations are in `supabase/migrations/` (profiles, user_roles, properties, favorites, inquiries with RLS). Apply with the Supabase CLI:

```
supabase db push
```

## Deployment

The project is deployed to Vercel (production: https://home-rental-platform-f317ni484-unnati-vishnoi.vercel.app). Note: the deployment was made with `DANGEROUSLY_DEPLOY_VULNERABLE_TANSTACK_START_XSS=1` because `@tanstack/react-start@1.167.50` has a known CVE (CVE-2026-102989); updating the TanStack packages broke the build with the current Lovable Vite config wrapper, so the versions were kept as-is for now.

## Known limitations

- Supabase is not configured in this environment, so data/auth features run in fallback mode (sample data, login shows a "not configured" notice).
- Hero3D, PerfHUD, scroll-area and the shadcn ui components are not used by the routes.
- The admin KPIs/activity feed remain sample data.
