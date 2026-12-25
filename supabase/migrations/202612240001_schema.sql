-- LeadTrack Deliverable 2 / migration 1: schema
-- Dummy data only. No LIC branding/integration. Run in order 0001 -> 0004, then seed.sql.
create extension if not exists pgcrypto;
create schema if not exists app;

create type public.user_role as enum ('master_admin', 'admin', 'agent');
create type public.stage_category as enum ('open', 'won', 'lost');
create type public.meeting_status as enum
  ('pending', 'accepted', 'rescheduled', 'declined', 'completed', 'cancelled');

create table public.development_officers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique, -- FK added after profiles exists
  code text unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  role public.user_role not null,
  full_name text not null check (btrim(full_name) <> ''),
  email text not null,
  is_active boolean not null default true,
  -- Set for agents: the DO (or master admin's DO record) who owns them.
  development_officer_id uuid references public.development_officers (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (role <> 'agent' or development_officer_id is not null),
  check (role = 'agent' or development_officer_id is null)
);
alter table public.development_officers
  add constraint development_officers_profile_fk
  foreign key (profile_id) references public.profiles (id) on delete restrict;

create table public.stages (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  category public.stage_category not null default 'open',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.lead_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.profiles (id) on delete restrict,
  -- Denormalized from the agent by trigger; drives duplicate checks + RLS.
  development_officer_id uuid not null references public.development_officers (id) on delete restrict,
  name text not null check (btrim(name) <> ''),
  mobile text not null check (mobile ~ '^[6-9][0-9]{9}$'), -- normalized 10-digit IN mobile
  area text,
  occupation text,
  source_id uuid references public.lead_sources (id) on delete restrict,
  product_interest_id uuid references public.products (id) on delete restrict,
  expected_annual_premium numeric(14, 2) check (expected_annual_premium is null or expected_annual_premium >= 0),
  actual_annual_premium numeric(14, 2) check (actual_annual_premium is null or actual_annual_premium >= 0),
  stage_id uuid not null references public.stages (id) on delete restrict, -- TC16
  notes text,
  next_follow_up_date date,
  issued_at timestamptz, -- maintained by trigger; null unless stage is 'won'
  last_activity_at timestamptz not null default now(), -- stale rule
  idempotency_key uuid, -- offline queue exactly-once sync (TC25)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- TC13: duplicate mobile blocked within one DO's team (no notes leaked).
create unique index leads_do_mobile_unique
  on public.leads (development_officer_id, mobile);
create unique index leads_agent_idempotency_unique
  on public.leads (agent_id, idempotency_key) where idempotency_key is not null;
create index leads_agent_idx on public.leads (agent_id, created_at desc);
create index leads_do_idx on public.leads (development_officer_id, created_at desc);
create index leads_stage_idx on public.leads (stage_id);
create index leads_follow_up_idx on public.leads (next_follow_up_date);

create table public.lead_stage_history (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  old_stage_id uuid references public.stages (id) on delete restrict,
  new_stage_id uuid not null references public.stages (id) on delete restrict,
  changed_by uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now()
);
create index lead_stage_history_lead_idx
  on public.lead_stage_history (lead_id, created_at);

create table public.visits (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  agent_id uuid not null references public.profiles (id) on delete restrict,
  visited_at timestamptz not null default now(),
  notes text,
  outcome text,
  created_by uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now()
);
create index visits_lead_idx on public.visits (lead_id, visited_at desc);
create index visits_agent_idx on public.visits (agent_id, visited_at);

create table public.meeting_requests (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads (id) on delete set null,
  agent_id uuid not null references public.profiles (id) on delete restrict,
  requested_do_id uuid not null references public.development_officers (id) on delete restrict,
  requested_for timestamptz not null,
  status public.meeting_status not null default 'pending',
  rescheduled_to timestamptz,
  decline_reason text,
  outcome text,
  completed_at timestamptz,
  handled_by uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'declined' or btrim(coalesce(decline_reason, '')) <> ''), -- TC18
  check (status <> 'rescheduled' or rescheduled_to is not null),
  check (status <> 'completed' or (completed_at is not null and btrim(coalesce(outcome, '')) <> ''))
);
create index meeting_requests_agent_idx on public.meeting_requests (agent_id, created_at desc);
create index meeting_requests_do_idx on public.meeting_requests (requested_do_id, status);

create table public.monthly_targets (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.profiles (id) on delete restrict,
  month date not null check (month = date_trunc('month', month)::date), -- IST month, first day
  leads_target integer not null default 0 check (leads_target >= 0),
  meetings_target integer not null default 0 check (meetings_target >= 0),
  policies_target integer not null default 0 check (policies_target >= 0),
  premium_target numeric(14, 2) not null default 0 check (premium_target >= 0),
  set_by uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent_id, month)
);
