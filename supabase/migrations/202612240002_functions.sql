-- LeadTrack migration 2: helper functions, triggers, RPCs.
-- Helpers are SECURITY DEFINER so RLS policies can use them without recursion.
-- Every helper also requires an ACTIVE profile: deactivation blocks an open
-- session at the data layer (TC04).

create or replace function app.current_profile()
returns public.profiles language sql stable security definer set search_path = public, app as $$
  select * from public.profiles where id = auth.uid() and is_active
$$;

create or replace function app.current_role()
returns public.user_role language sql stable security definer set search_path = public, app as $$
  select role from app.current_profile()
$$;

create or replace function app.is_master()
returns boolean language sql stable security definer set search_path = public, app as $$
  select coalesce(app.current_role() = 'master_admin', false)
$$;

-- DO record owned by the caller (admins and master admin), else null.
create or replace function app.current_do_id()
returns uuid language sql stable security definer set search_path = public, app as $$
  select d.id from public.development_officers d
  where d.profile_id = auth.uid() and d.is_active
    and exists (select 1 from app.current_profile())
$$;

-- Can the caller see this agent's data?
create or replace function app.can_view_agent(p_agent uuid)
returns boolean language sql stable security definer set search_path = public, app as $$
  select case
    when app.is_master() then true
    when app.current_role() = 'admin' then exists (
      select 1 from public.profiles a
      where a.id = p_agent and a.role = 'agent'
        and a.development_officer_id = app.current_do_id())
    when app.current_role() = 'agent' then p_agent = auth.uid()
    else false end
$$;

create or replace function app.can_view_lead(p_lead uuid)
returns boolean language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from public.leads l
    where l.id = p_lead and (
      app.is_master()
      or (app.current_role() = 'admin' and l.development_officer_id = app.current_do_id())
      or (app.current_role() = 'agent' and l.agent_id = auth.uid())))
$$;

-- IST month bucket for any timestamp (TC22).
create or replace function app.ist_month(p_ts timestamptz)
returns date language sql immutable as $$
  select date_trunc('month', p_ts at time zone 'Asia/Kolkata')::date
$$;

-- ---------- generic updated_at ----------
create or replace function app.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['development_officers','profiles','stages','products',
    'lead_sources','leads','meeting_requests','monthly_targets'] loop
    execute format('create trigger %I_touch before update on public.%I
      for each row execute function app.touch_updated_at()', t, t);
  end loop;
end $$;

-- ---------- profile guard: no self-promotion / silent reassignment ----------
create or replace function app.guard_profile_change()
returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if auth.uid() is null or app.is_master() then return new; end if; -- service role / master
  if new.role is distinct from old.role
     or new.development_officer_id is distinct from old.development_officer_id then
    raise exception 'Only the Master Admin can change role or DO assignment';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function app.guard_profile_change();

-- ---------- DO deactivation blocked while agents remain ----------
create or replace function app.guard_do_deactivation()
returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if old.is_active and not new.is_active and exists (
    select 1 from public.profiles
    where development_officer_id = old.id and role = 'agent' and is_active) then
    raise exception 'Move this DO''s agents to another DO before deactivating';
  end if;
  return new;
end $$;
create trigger development_officers_guard before update on public.development_officers
  for each row execute function app.guard_do_deactivation();

-- ---------- leads: DO denormalization, issued_at, activity, history ----------
create or replace function app.lead_before_write()
returns trigger language plpgsql security definer set search_path = public, app as $$
declare v_do uuid; v_category public.stage_category;
begin
  select development_officer_id into v_do from public.profiles
   where id = new.agent_id and role = 'agent';
  if v_do is null then raise exception 'Lead agent must be an agent with a DO'; end if;
  new.development_officer_id := v_do;
  new.mobile := regexp_replace(new.mobile, '[^0-9]', '', 'g');
  if length(new.mobile) = 12 and left(new.mobile, 2) = '91' then
    new.mobile := right(new.mobile, 10);
  end if;

  select category into v_category from public.stages where id = new.stage_id;
  if v_category = 'won' then
    if new.actual_annual_premium is null then
      raise exception 'Actual annual premium is required when a policy is issued';
    end if;
    if tg_op = 'INSERT' or old.issued_at is null then new.issued_at := now(); end if;
  else
    new.issued_at := null; -- TC20: moving back decrements counts immediately
  end if;

  if tg_op = 'INSERT' then
    new.last_activity_at := now();
  elsif new.stage_id is distinct from old.stage_id
     or new.notes is distinct from old.notes
     or new.next_follow_up_date is distinct from old.next_follow_up_date then
    new.last_activity_at := now(); -- stale-rule activity
  end if;
  return new;
end $$;
create trigger leads_before_write before insert or update on public.leads
  for each row execute function app.lead_before_write();

create or replace function app.lead_after_write()
returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if tg_op = 'INSERT' or new.stage_id is distinct from old.stage_id then
    insert into public.lead_stage_history (lead_id, old_stage_id, new_stage_id, changed_by)
    values (new.id, case when tg_op = 'INSERT' then null else old.stage_id end,
            new.stage_id, auth.uid());
  end if;
  return new;
end $$;
create trigger leads_history after insert or update of stage_id on public.leads
  for each row execute function app.lead_after_write();

-- Agents may not reassign their own leads; DO/master may (history preserved).
create or replace function app.guard_lead_reassign()
returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if new.agent_id is distinct from old.agent_id
     and not (app.is_master()
       or (app.current_role() = 'admin' and old.development_officer_id = app.current_do_id())) then
    raise exception 'Only the DO or Master Admin can reassign leads';
  end if;
  return new;
end $$;
create trigger leads_guard_reassign before update on public.leads
  for each row execute function app.guard_lead_reassign();

-- A logged visit is lead activity (stale rule).
create or replace function app.visit_after_insert()
returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  update public.leads set last_activity_at = greatest(last_activity_at, new.visited_at)
   where id = new.lead_id;
  return new;
end $$;
create trigger visits_activity after insert on public.visits
  for each row execute function app.visit_after_insert();

-- ---------- RPCs ----------
-- TC13 pre-check: boolean only, never another agent's data.
create or replace function public.check_duplicate_mobile(p_mobile text)
returns boolean language plpgsql stable security definer set search_path = public, app as $$
declare v_do uuid; v_mobile text;
begin
  v_mobile := regexp_replace(p_mobile, '[^0-9]', '', 'g');
  if length(v_mobile) = 12 and left(v_mobile, 2) = '91' then v_mobile := right(v_mobile, 10); end if;
  select case when app.current_role() = 'agent'
              then (select development_officer_id from app.current_profile())
              else app.current_do_id() end into v_do;
  if v_do is null then return false; end if;
  return exists (select 1 from public.leads
                  where development_officer_id = v_do and mobile = v_mobile);
end $$;

-- TC05: reassign all of one agent's leads; stage history is untouched.
create or replace function public.reassign_leads(p_from_agent uuid, p_to_agent uuid)
returns integer language plpgsql security definer set search_path = public, app as $$
declare v_count integer;
begin
  if not (app.is_master()
      or (app.current_role() = 'admin' and app.can_view_agent(p_from_agent)
          and app.can_view_agent(p_to_agent))) then
    raise exception 'Not allowed to reassign these leads';
  end if;
  update public.leads set agent_id = p_to_agent where agent_id = p_from_agent;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.deactivate_agent(p_agent uuid)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  if not (app.is_master()
      or (app.current_role() = 'admin' and app.can_view_agent(p_agent))) then
    raise exception 'Not allowed to deactivate this agent';
  end if;
  update public.profiles set is_active = false where id = p_agent and role = 'agent';
end $$;

-- Blocked by trigger while active agents remain assigned.
create or replace function public.deactivate_do(p_do uuid)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  if not app.is_master() then raise exception 'Only the Master Admin can deactivate a DO'; end if;
  update public.development_officers set is_active = false where id = p_do;
  update public.profiles p set is_active = false
    from public.development_officers d
   where d.id = p_do and p.id = d.profile_id;
end $$;

revoke all on function public.check_duplicate_mobile(text),
  public.reassign_leads(uuid, uuid), public.deactivate_agent(uuid),
  public.deactivate_do(uuid) from public, anon;
grant execute on function public.check_duplicate_mobile(text),
  public.reassign_leads(uuid, uuid), public.deactivate_agent(uuid),
  public.deactivate_do(uuid) to authenticated;
