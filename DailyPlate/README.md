# DailyPlate

A calm, mobile-first meal planning **Progressive Web App** built with React, TypeScript, Vite, Tailwind CSS, and Zustand (with persistence). Recipes live in local TypeScript data — no backend required for this version.

## Prerequisites

- [Node.js](https://nodejs.org/) 20+ recommended

## Run locally

```bash
cd DailyPlate
npm install
npm run dev
```

Open the URL shown in the terminal (usually **http://localhost:5173**).

## Build & preview (PWA)

```bash
npm run build
npm run preview
```

The production build registers a service worker for offline caching of static assets (via `vite-plugin-pwa`).

## Accounts and sync (Supabase)

Accounts are optional: without the two `VITE_SUPABASE_*` values the app works on this device only.
With them, a signed-in user's data is saved to one `user_data` row and merged across devices
(`src/sync/`). Only the public anon/publishable key is in the app; row-level security keeps each
user to their own row. No service-role key is used anywhere.

Setup:
1. Supabase → Settings → API: copy the Project URL and the anon/publishable key into `.env`
   (local) and Netlify → Environment variables (all deploy contexts) as `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY`.
2. Authentication → Providers → Email: on, Confirm email on, minimum password length 8.
3. Authentication → URL Configuration: Site URL = the live site. Redirect URLs:
   `https://<site>.netlify.app/**`, `https://deploy-preview-*--<site>.netlify.app/**`,
   `https://*--<site>.netlify.app/**`, `http://localhost:5173/**`,
   `http://localhost:8888/**` (netlify dev) (plus a custom domain if any).
4. SQL Editor: run `supabase/migrations/0001_user_data.sql`.

What syncs: profile and targets, plans and locks, meal and snack logs, check-ins, favorites,
swaps, settings, checkpoints, saved foods and snacks, custom recipes, grocery/pantry checks and
the question history. What stays on the device: scan corrections and photos, the scan notice,
pending barcodes, usage counts and the question queue.

Two devices: every part (a section of settings, one day's plan, one logged meal, one snack, one
recipe or food) carries the time it last changed; the newer change wins per part, and deletions
are remembered for 180 days. Times come from the device clock.

## Project layout

| Path | Purpose |
|------|---------|
| `src/components/` | UI pieces (nav, meal cards, buttons) |
| `src/screens/` | Full-page views |
| `src/store/` | Zustand store + `persist` |
| `src/recipes/recipeLibrary.ts` | Whole-food recipe list (edit this file to change recipes) |
| `src/utils/` | Helpers (e.g. day plan generation) |
| `src/types/` | Shared TypeScript types |

## Product name

The codebase uses **DailyPlate** as the app name; you can rebrand in `index.html`, the PWA manifest in `vite.config.ts`, and UI copy as you like.
