# LeadTrack — Deliverable 4: Verification Checklist (TC01–TC28)

Status key: **Build/SQL** = verified by typecheck/build or by the SQL as
written (still re-check on the live project); **Live** = needs a live Supabase
project; **Device** = needs a real Android phone / deployed URL.
Setup for manual tests: Master Admin + DO-A (agents A1, A2) + DO-B (agent B1),
per the spec. Use dummy data only.

| ID | Level | Implemented in | How to verify | Status |
|---|---|---|---|---|
| TC01 | M | `src/App.tsx` (profile load, role nav), `src/pages/Dashboard.tsx` (role titles) | Log in as master/DO/agent; each lands on Home with correct scope ("All teams"/"My team"/"My progress") and nav (Admin tab only for master/DO). | Live |
| TC02 | M | `src/App.tsx` `Login` | Wrong password → generic "Invalid email or password.", no access, no hint whether email exists. | Live |
| TC03 | M | `supabase/functions/create-user`, `src/pages/AdminPage.tsx` | As DO-A add agent; agent logs in, appears under DO-A, sees only own data. | Live |
| TC04 | S | RLS helpers `app.current_profile()` (active-only) in migration 0002; blocked screen in `src/App.tsx` | Deactivate A1 while A1 is logged in; A1's next load shows "Access blocked", API returns no rows; leads still exist for DO-A. | Live |
| TC05 | S | `public.reassign_leads` RPC; Admin → Reassign leads | Reassign A1's leads to A2; open a lead: stage history unchanged, agent now A2. | Live |
| TC06 | M | `leads_select` RLS policy (migration 0003); Dashboard/Leads queries | As DO-A, check dashboard totals, leads, funnel: nothing from B1. | Live |
| TC07 | M | RLS + `LeadDetail` not-found state | As DO-A open B1's lead id (paste via devtools/state): "Lead not found, or you do not have access". | Live |
| TC08 | M | RLS on `leads` | As A1, call REST `GET /rest/v1/leads` with A1's JWT: only A1's rows returned. | Live |
| TC09 | M | `src/App.tsx` admin guard; RLS write policies; Edge Function role check | As agent, no Admin tab; forcing admin page shows "Access denied"; admin RPCs/Edge Function return errors. | Live |
| TC10 | M | `app.is_master()` in RLS | As Master Admin, dashboard/leads include DO-A and DO-B data. | Live |
| TC11 | M | `LeadForm` in `src/pages/LeadsPage.tsx` (defaults to first open stage) | Agent adds valid lead → saved in "New" stage, history shows "(new) → New". | Live |
| TC12 | M | `normalizeMobile` in `src/lib/format.ts`; form errors | Missing name / bad mobile (e.g. 12345) → clear field errors, nothing saved. +91/0 prefixes normalize. | Build/SQL |
| TC13 | M | `check_duplicate_mobile` RPC + unique index `(development_officer_id, mobile)` | A2 adds lead with A1's lead mobile → "already exists in your team", no name/notes shown. Same mobile under DO-B is allowed. | Live |
| TC14 | M | `lead_stage_history` trigger; history list in `LeadDetail` | Change stage → history shows old, new, who, IST time. | Live |
| TC15 | B | Admin → Stages (add/rename/reorder ↑↓/activate) | Add/reorder a stage; reload web + installed PWA: order/names reflected in lead form + funnel. | Live |
| TC16 | B | FK `ON DELETE RESTRICT`; Admin delete error message | Delete "New" while leads use it → blocked with clear message; deactivate instead. | Live |
| TC17 | S | `meetings_insert/select` RLS; `MeetingsPage` | A1 requests meeting with DO-A (and separately Master); only chosen DO/master + A1 see it, DO-B does not. | Live |
| TC18 | S | `MeetingsPage` actions; DB checks (decline reason, outcome) | DO reschedules/declines with reason → agent sees new status/time/reason; complete with outcome → counts in meetings held. | Live |
| TC19 | M | `monthly_agent_actuals` view; `pct()` in `src/lib/format.ts` | Set policies target 4, issue 1 → dashboard shows 25%. | Live |
| TC20 | M | `issued_at` trigger (cleared when leaving won stage) | Move issued policy back a stage → policies/premium counts and % drop immediately on dashboard reload. | Live |
| TC21 | S | Filters + CSV in `LeadsPage`; metric drill-down presets from `Dashboard` | Apply combined filters; list count = heading count; exported CSV row count matches (minus header). | Live |
| TC22 | S | `app.ist_month()` SQL; `src/lib/ist.ts` | Create/issue a lead at 23:58 IST on month-end and 00:02 IST next day (or backdate in SQL); each counts in its IST month. | Live |
| TC23 | M | `pct()`/`num()` guards; empty states in Dashboard/Leads/Meetings/Admin | Fresh project, no data: empty states everywhere, no errors, no "NaN". | Build/SQL |
| TC24 | S | `public/manifest.webmanifest`, icons, `public/sw.js`, registration in `src/main.tsx` | Open deployed URL on Android Chrome → Install app → opens full-screen standalone at 360px. iPhone optional. | Device |
| TC25 | B | `src/lib/offlineQueue.ts` (IndexedDB + idempotency key) | Airplane mode → add lead → "saved on this phone"; reconnect/reopen → syncs exactly once; duplicate mobile shows conflict banner with Discard, not dropped. | Device |
| TC26 | S | Logout flow in `src/App.tsx`; `clearLocalLeadData()` | Log out on shared phone (warns first if unsynced); log in as another agent: no previous leads cached/visible. | Device |
| TC27 | B | SW update prompt in `src/App.tsx`; queue in IndexedDB untouched by SW | Queue an offline lead, deploy new version (bump `VERSION` in `sw.js`), accept update → app reloads, queued lead still syncs. | Device |
| TC28 | S | `README.md` | Fresh Vercel + Supabase accounts, follow README only → working deployed app. | Live |

## Already verified in this workspace

- `npx tsc --noEmit` — passes (TypeScript `"strict": true`).
- `npm run build` — passes; `dist/` contains `index.html`, `manifest.webmanifest`,
  `sw.js`, icons, hashed assets. Preview server returns HTTP 200.
- No service-role key reference in browser code (`src/`, `index.html`, `.env.example`);
  it appears only in the server-side Edge Function via Supabase env vars.
- SQL migrations were written but **not yet executed** against a live Supabase
  project — TC03–TC22 need that live pass, TC24–TC27 need a device, TC28 needs
  fresh accounts.
