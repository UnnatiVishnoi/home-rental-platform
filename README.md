# Home Rental Platform (Makaan Mitra NextGen)

A luxury home-rental platform built with **TanStack Start + Vite 8 + React 19 + TypeScript**, styled with Tailwind CSS v4, and backed by **Supabase** (PostgreSQL + Auth) when configured. The UI is fully responsive (dark/light) and keeps the original design.

## Tech stack

- **Framework:** TanStack Start (file-based routing), Vite 8, React 19, TypeScript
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

- `VITE_*` variables are embedded into the browser bundle at **build time**. Set them in Vercel (Project Settings → Environment Variables) and redeploy after changing them.
- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are read by server-side auth/middleware; `SUPABASE_SERVICE_ROLE_KEY` is for the server admin client only (never expose it to the browser).
- When credentials are not set, the app falls back to built-in sample listings and sample dashboard/admin data, so the UI remains usable.

## Routes

- `/` — landing page (hero video, featured, AI band, cities, tech stack, testimonial, CTA)
- `/properties` — property listing with search (text), city and type filters
- `/properties/$id` — property details (stats, amenities, EMI calculator, similar properties, favorite toggle, viewing request form)
- `/login` — sign in / sign up via Supabase Auth (falls back to a "not configured" notice)
- `/dashboard` — user dashboard (data loads from the DB layer; falls back to sample data)
- `/admin` — admin console (KPIs, activity feed, listings management table; requires the `admin` role when Supabase is configured)

`/dashboard` and `/admin` check for an authenticated Supabase session (redirect to `/login` when Supabase is configured but unauthenticated). The access token is mirrored into a cookie on sign-in so SSR loaders can validate it.

## Database

Migrations are in `supabase/migrations/` (profiles, user_roles, properties, favorites, inquiries with RLS, plus a follow-up migration that fixes the RLS role helper grants). Apply with the Supabase CLI:

```
supabase login
supabase link --project-ref viuwuemiadtmizfpljih
supabase db push
```

To grant admin access to a user after sign-up, run in the Supabase SQL editor (or via `psql`):

```sql
insert into public.user_roles (user_id, role)
values ('<user-uuid>', 'admin')
on conflict (user_id, role) do nothing;
```

## Security

The project uses patched TanStack Start packages (`@tanstack/react-start >= 1.168.60`, `@tanstack/start-server-core >= 1.169.39`); the currently resolved versions are `@tanstack/react-start@1.170.3` and `@tanstack/start-server-core@1.170.1`. CVE-2026-102989 is resolved at the dependency level — **no `DANGEROUSLY_DEPLOY_VULNERABLE_TANSTACK_START_XSS` bypass is required or set**.

## Deployment

The project is deployed to Vercel (production: https://home-rental-platform-gipeds22t-unnati-vishnoi.vercel.app) from `github.com/UnnatiVishnoi/home-rental-platform`. Ensure the dangerous XSS bypass environment variable is absent from Vercel and that patched dependencies are present before deploying.

## Known limitations

- Supabase is not configured in this environment, so data/auth features run in fallback mode (sample data, login shows a "not configured" notice).
- Hero3D, PerfHUD, scroll-area and the shadcn ui components are not used by the routes.
- The admin KPIs/activity feed remain sample data.
