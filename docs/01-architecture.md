# LeadTrack PWA — Deliverable 1: Architecture

Dummy data only. No LIC logo/branding, no LIC integration, no payments,
premium calculation, SMS, WhatsApp, public sign-up, or native wrapper.

## Stack

- Frontend (next phase, after confirmation): React + TypeScript strict, Vite,
  mobile-first at 360px, installable PWA (manifest + service worker).
- Backend: Supabase Postgres + Auth + Row Level Security (RLS).
- Hosting: Vercel. Only `VITE_SUPABASE_URL` and the anon/publishable key reach
  the browser. The service-role key is never in browser code or the repo; it is
  used only server-side (Supabase Edge Function / dashboard) to provision users.
- Time zone for all month boundaries: `Asia/Kolkata` (IST), enforced in SQL.

## Roles and isolation (enforced in Postgres, not just UI)

| Role | Visibility | Manages |
|---|---|---|
| `master_admin` | All DOs, agents, leads | DOs, agents, stages, products, lead sources; also has a DO record so they can own agents directly |
| `admin` (DO) | Only own agents' data | Own agents (add/deactivate), targets, meeting requests |
| `agent` | Only own leads/progress | Own leads, visits, follow-ups, meeting requests |

Every table has RLS enabled. Policies call `security definer` helper functions
(`app.current_role()`, `app.current_do_id()`, `app.can_view_agent()`, …) that
also require the caller's profile to be active — so deactivating a user blocks
data access even for an already-open session (TC04). Direct API calls are
filtered the same way as UI queries (TC06–TC09).

## Data model

- `profiles` — one row per Auth user: role, name, email, `is_active`,
  `development_officer_id` (set for agents).
- `development_officers` — DO record linked to a profile (admins and the
  master admin). Agents point at a DO record.
- `stages` — configurable journey: `category` (`open`/`won`/`lost`),
  `sort_order`, `is_active`. FK from leads is `ON DELETE RESTRICT`, so a stage
  in use cannot be deleted (TC16).
- `products`, `lead_sources` — master-admin-managed lookup lists.
- `leads` — name, mobile (normalized 10-digit), area, occupation, source,
  product interest, expected/actual annual premium, stage, notes,
  next follow-up, `agent_id`, denormalized `development_officer_id`,
  `idempotency_key` (offline exactly-once sync, TC25), `last_activity_at`
  (stale rule), `issued_at` (set/cleared by trigger as stage enters/leaves a
  `won` stage, so moving a policy backward immediately decrements counts, TC20).
  Unique index on `(development_officer_id, mobile)` blocks duplicate mobiles
  within a DO's team without exposing another agent's notes (TC13); a
  boolean-only RPC lets the UI pre-check.
- `lead_stage_history` — written only by trigger: lead, old/new stage,
  changed-by, timestamp (TC14). Reassignment does not touch history (TC05).
- `visits` — logged agent visits/activities per lead.
- `meeting_requests` — agent → DO/master: pending → accepted / rescheduled /
  declined (reason required) → completed (outcome + `completed_at` required).
- `monthly_targets` — per agent per IST month: leads, meetings, policies,
  premium. Month stored as the first day of the IST month.

## Business rules in SQL

- **IST months:** `app.ist_month(timestamptz)` converts via
  `AT TIME ZONE 'Asia/Kolkata'` before truncating, so near-midnight month-end
  activity lands in the correct month (TC22).
- **Actuals view** (`monthly_agent_actuals`, `security_invoker` so RLS still
  applies): leads added (created in month), meetings held (visits in month +
  completed DO meetings in month), policies issued (currently `won` with
  `issued_at` in month), premium (sum of actual premium for those policies).
  Percentages are computed in the UI with a zero-target guard (no `NaN`, TC23).
- **Stale:** `leads_with_stale.is_stale` = stage category `open` and
  `last_activity_at` older than 14 days. Activity = stage change, note edit,
  follow-up change (trigger), or a logged visit. Won/lost are never stale.
- **Leaving:** `app.deactivate_do()` refuses while active agents are still
  assigned; `app.reassign_leads(from, to)` moves leads (and their DO) while
  preserving stage history; deactivated agents' leads are kept.
- **Duplicate on offline sync:** the unique index + idempotency key make a
  retried insert either a no-op (same key) or a visible conflict (same mobile,
  different key) that the client surfaces instead of dropping.

## Planned file tree

```text
leadtrack/
  docs/
    01-architecture.md          <- this file (Deliverable 1)
    02-verification-checklist.md  (Deliverable 4, TC01-TC28)
  supabase/
    migrations/
      202612240001_schema.sql        tables, constraints, indexes
      202612240002_functions.sql     helpers, triggers, RPCs
      202612240003_rls.sql           Row Level Security policies
      202612240004_views.sql         stale + monthly actuals views
    seed.sql                         stages, products, lead sources (dummy)
    bootstrap_master_admin.sql       first Master Admin (run once, manually)
  src/                               (Deliverable 3, after confirmation)
    main.tsx  App.tsx  routes/  components/  features/
      auth/ leads/ meetings/ targets/ dashboard/ admin/ offline/
    lib/  supabaseClient.ts  ist.ts  csv.ts  format.ts
    types/ database.ts (generated) + domain types
  public/ manifest.webmanifest  icons/
  index.html  vite.config.ts  tsconfig.json ("strict": true)
  .env.example  README.md            (Deliverable 5)
```

## Account provisioning (no public sign-up)

Disable sign-ups in Supabase Auth settings. Admins create users through a
server-side path only (Supabase dashboard, or a service-role Edge Function the
frontend calls with the caller's JWT; the function checks the caller is master
admin, or a DO creating an agent under themselves). The matching `profiles`
row is created in the same step. First Master Admin: see
`supabase/bootstrap_master_admin.sql`.

## Offline/PWA design (implemented in Deliverable 3)

Service worker caches the app shell; new leads created offline go to an
IndexedDB queue with a client-generated `idempotency_key`, sync on reconnect,
and surface duplicate-mobile conflicts to the agent. Logout warns if the queue
is non-empty and clears cached lead data for shared phones (TC25–TC27).
