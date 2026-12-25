# LeadTrack PWA

Lead, meeting and monthly-target tracking for agents and their Development
Officers (DOs), with a Master Admin. Installable Progressive Web App,
mobile-first (360px), dummy data only.

**Not included:** LIC logo/branding or system integration, premium
calculation, payments, SMS, WhatsApp, public sign-up, native Android/iOS app.

**Stack:** React + TypeScript (strict) + Vite · Supabase (Postgres, Auth,
Row Level Security, Edge Function) · Vercel.

- Architecture: [`docs/01-architecture.md`](docs/01-architecture.md)
- Test checklist TC01–TC28: [`docs/02-verification-checklist.md`](docs/02-verification-checklist.md)

---

## 1. Create the Supabase project

1. Go to [supabase.com](https://supabase.com), sign up / log in, **New project**.
   Pick a name, a strong database password (save it), and a region near India
   (e.g. Mumbai `ap-south-1`) if offered. Wait for provisioning.
2. **Disable public sign-ups:** Dashboard → **Authentication → Providers →
   Email** → turn **off** "Allow new users to sign up". Accounts are created
   only by the Master Admin / DOs.
3. Note your keys: **Project Settings → API** →
   - **Project URL** → `VITE_SUPABASE_URL`
   - **anon / publishable key** → `VITE_SUPABASE_ANON_KEY`
   - The **service_role key is secret**: never put it in this repo, in Vercel
     frontend env vars, or in browser code. The Edge Function receives it
     automatically from Supabase.

## 2. Run the database migrations + seed

Dashboard → **SQL Editor** → New query. Run each file's contents **in order**,
one at a time:

1. `supabase/migrations/202612240001_schema.sql`
2. `supabase/migrations/202612240002_functions.sql`
3. `supabase/migrations/202612240003_rls.sql`
4. `supabase/migrations/202612240004_views.sql`
5. `supabase/seed.sql` (dummy stages, products, lead sources; safe to re-run)

(With the Supabase CLI instead: `supabase link --project-ref <ref>` then
`supabase db push`, and run `seed.sql` in the SQL editor.)

## 3. Create the first Master Admin

1. Dashboard → **Authentication → Users → Add user**: owner's email + password,
   tick **Auto Confirm User**.
2. Open `supabase/bootstrap_master_admin.sql`, replace the two placeholders
   (email, name), run it in the SQL Editor.
3. That user can now log in to the app as Master Admin and create DOs/agents
   from the **Admin** tab.

## 4. Deploy the create-user Edge Function

This lets the Master Admin/DOs create accounts from inside the app while the
service-role key stays server-side.

```bash
npm install -g supabase        # or: brew install supabase/tap/supabase
supabase login
supabase link --project-ref YOUR-PROJECT-REF
supabase functions deploy create-user
```

No extra secrets to set: Supabase injects `SUPABASE_URL`,
`SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` into the function.
(Alternative without the CLI: Dashboard → **Edge Functions → Deploy a new
function**, name it `create-user`, paste `supabase/functions/create-user/index.ts`.)

## 5. Run locally

```bash
npm install
cp .env.example .env.local     # fill in VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY
npm run dev                    # http://localhost:5173
```

Other scripts: `npm run typecheck`, `npm run build`, `npm run preview`.

## 6. Deploy on Vercel (fresh account)

1. Push this folder to a GitHub/GitLab/Bitbucket repo (`.env.local` is
   gitignored — do not commit it).
2. Go to [vercel.com](https://vercel.com), sign up / log in, **Add New →
   Project**, import the repo.
3. Framework preset: **Vite** (auto-detected). Build command `npm run build`,
   output directory `dist` (defaults are fine).
4. **Environment Variables** — add both, for Production (and Preview if wanted):
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your anon/publishable key
5. **Deploy.** Open the production URL and log in as the Master Admin.
6. In Supabase → **Authentication → URL Configuration**, set **Site URL** to
   your Vercel URL (and add it under Redirect URLs).

Every later push to the main branch redeploys automatically. To ship a PWA
update that prompts users, bump `VERSION` in `public/sw.js` in the same commit.

## 7. Install the PWA on a phone

- **Android (Chrome):** open the Vercel URL → menu (⋮) → **Install app** /
  "Add to Home screen". It opens full-screen like a native app.
- **iPhone (Safari, optional):** Share → **Add to Home Screen**.

Offline: new leads added without network are queued on the phone and sync
exactly once when back online; duplicates are shown to the agent instead of
being dropped. Logging out warns about unsynced leads and clears cached data.

## Project layout

```text
src/            React app (App shell, pages: Dashboard/Leads/LeadDetail/Meetings/Admin,
                lib: supabaseClient, ist, csv, format, offlineQueue, api)
public/         manifest.webmanifest, sw.js (service worker), icons/
supabase/       migrations/, seed.sql, bootstrap_master_admin.sql,
                functions/create-user/ (Edge Function)
docs/           01-architecture.md, 02-verification-checklist.md
```

## Security notes

- All access rules are enforced by Postgres Row Level Security, not just the
  UI: a DO sees only their agents' data, an agent only their own, deactivated
  accounts get nothing even with an open session.
- Only the anon key reaches the browser; RLS is what protects the data.
- Month boundaries (targets/actuals) use Asia/Kolkata (IST) in both SQL and UI.
