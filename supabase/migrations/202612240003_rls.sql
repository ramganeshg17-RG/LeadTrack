-- LeadTrack migration 3: Row Level Security (TC06-TC10).
-- No policies for anon: unauthenticated / public sign-up access gets nothing.
alter table public.profiles enable row level security;
alter table public.development_officers enable row level security;
alter table public.stages enable row level security;
alter table public.products enable row level security;
alter table public.lead_sources enable row level security;
alter table public.leads enable row level security;
alter table public.lead_stage_history enable row level security;
alter table public.visits enable row level security;
alter table public.meeting_requests enable row level security;
alter table public.monthly_targets enable row level security;

-- profiles: self; master all; DO own agents; agent own DO's profile (for names)
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid() and exists (select 1 from app.current_profile())
  or app.is_master()
  or (app.current_role() = 'admin' and role = 'agent'
      and development_officer_id = app.current_do_id())
  or (app.current_role() = 'agent' and id = (
        select d.profile_id from public.development_officers d
        where d.id = (select development_officer_id from app.current_profile())))
);
-- Provisioning: master creates anyone; a DO creates agents under themselves.
-- (Auth user creation itself is server-side only; see architecture doc.)
create policy profiles_insert on public.profiles for insert to authenticated with check (
  app.is_master()
  or (app.current_role() = 'admin' and role = 'agent'
      and development_officer_id = app.current_do_id())
);
create policy profiles_update on public.profiles for update to authenticated
  using (app.is_master()
      or (app.current_role() = 'admin' and role = 'agent'
          and development_officer_id = app.current_do_id()))
  with check (app.is_master()
      or (app.current_role() = 'admin' and role = 'agent'
          and development_officer_id = app.current_do_id()));
-- No delete policy: users are deactivated, never deleted (leads are kept).

-- development_officers
create policy dos_select on public.development_officers for select to authenticated using (
  app.is_master() or id = app.current_do_id()
  or (app.current_role() = 'agent'
      and id = (select development_officer_id from app.current_profile()))
);
create policy dos_write on public.development_officers for all to authenticated
  using (app.is_master()) with check (app.is_master());

-- lookups: everyone active reads active rows; master manages all
create policy stages_select on public.stages for select to authenticated using (
  exists (select 1 from app.current_profile()) and (is_active or app.is_master()));
create policy stages_write on public.stages for all to authenticated
  using (app.is_master()) with check (app.is_master());
create policy products_select on public.products for select to authenticated using (
  exists (select 1 from app.current_profile()) and (is_active or app.is_master()));
create policy products_write on public.products for all to authenticated
  using (app.is_master()) with check (app.is_master());
create policy lead_sources_select on public.lead_sources for select to authenticated using (
  exists (select 1 from app.current_profile()) and (is_active or app.is_master()));
create policy lead_sources_write on public.lead_sources for all to authenticated
  using (app.is_master()) with check (app.is_master());

-- leads: master all; DO own team; agent own only (TC06-TC08)
create policy leads_select on public.leads for select to authenticated using (
  app.is_master()
  or (app.current_role() = 'admin' and development_officer_id = app.current_do_id())
  or (app.current_role() = 'agent' and agent_id = auth.uid())
);
create policy leads_insert on public.leads for insert to authenticated with check (
  app.is_master()
  or (app.current_role() = 'admin' and app.can_view_agent(agent_id))
  or (app.current_role() = 'agent' and agent_id = auth.uid())
);
create policy leads_update on public.leads for update to authenticated
  using (app.is_master()
      or (app.current_role() = 'admin' and development_officer_id = app.current_do_id())
      or (app.current_role() = 'agent' and agent_id = auth.uid()))
  with check (app.is_master()
      or (app.current_role() = 'admin' and app.can_view_agent(agent_id))
      or (app.current_role() = 'agent' and agent_id = auth.uid()));
create policy leads_delete on public.leads for delete to authenticated using (
  app.is_master()
  or (app.current_role() = 'agent' and agent_id = auth.uid())
);

-- stage history: read with the lead; written only by trigger (no insert policy)
create policy history_select on public.lead_stage_history for select to authenticated
  using (app.can_view_lead(lead_id));

-- visits
create policy visits_select on public.visits for select to authenticated
  using (app.can_view_lead(lead_id));
create policy visits_insert on public.visits for insert to authenticated with check (
  app.can_view_lead(lead_id)
  and (app.current_role() <> 'agent' or agent_id = auth.uid())
);
create policy visits_update on public.visits for update to authenticated
  using (app.is_master() or created_by = auth.uid())
  with check (app.is_master() or created_by = auth.uid());
create policy visits_delete on public.visits for delete to authenticated
  using (app.is_master() or created_by = auth.uid());

-- meeting requests: agent own; chosen DO/master only (TC17)
create policy meetings_select on public.meeting_requests for select to authenticated using (
  app.is_master()
  or (app.current_role() = 'agent' and agent_id = auth.uid())
  or requested_do_id = app.current_do_id()
);
create policy meetings_insert on public.meeting_requests for insert to authenticated with check (
  app.current_role() = 'agent' and agent_id = auth.uid()
  and (requested_do_id = (select development_officer_id from app.current_profile())
       or exists (select 1 from public.development_officers d
                    join public.profiles p on p.id = d.profile_id
                   where d.id = requested_do_id and p.role = 'master_admin'))
  and (lead_id is null or app.can_view_lead(lead_id))
);
-- DO/master handle (accept/reschedule/decline/complete); agent may cancel own pending.
create policy meetings_update on public.meeting_requests for update to authenticated
  using (app.is_master() or requested_do_id = app.current_do_id()
      or (app.current_role() = 'agent' and agent_id = auth.uid() and status = 'pending'))
  with check (app.is_master() or requested_do_id = app.current_do_id()
      or (app.current_role() = 'agent' and agent_id = auth.uid() and status = 'cancelled'));

-- monthly targets: agent reads own; DO sets for own agents; master all
create policy targets_select on public.monthly_targets for select to authenticated
  using (app.can_view_agent(agent_id));
create policy targets_write on public.monthly_targets for all to authenticated
  using (app.is_master()
      or (app.current_role() = 'admin' and app.can_view_agent(agent_id)))
  with check (app.is_master()
      or (app.current_role() = 'admin' and app.can_view_agent(agent_id)));
