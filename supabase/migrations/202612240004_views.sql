-- LeadTrack migration 4: dashboard views.
-- security_invoker = true so the caller's RLS policies still filter every row.

create or replace view public.leads_with_stale
with (security_invoker = true) as
select l.*, s.name as stage_name, s.category as stage_category,
  (s.category = 'open' and l.last_activity_at < now() - interval '14 days') as is_stale
from public.leads l
join public.stages s on s.id = l.stage_id;

-- Monthly actuals per agent, IST month buckets (TC19-TC23).
-- Meetings held = logged visits + completed DO meetings.
-- Policies/premium count only leads currently in a 'won' stage, by issued_at,
-- so moving a policy backward decrements immediately (TC20).
create or replace view public.monthly_agent_actuals
with (security_invoker = true) as
with months as (
  select agent_id, app.ist_month(created_at) as month from public.leads
  union select agent_id, app.ist_month(visited_at) from public.visits
  union select agent_id, app.ist_month(completed_at) from public.meeting_requests
        where status = 'completed' and completed_at is not null
  union select agent_id, month from public.monthly_targets
)
select m.agent_id, m.month,
  (select count(*) from public.leads l
    where l.agent_id = m.agent_id and app.ist_month(l.created_at) = m.month) as leads_added,
  (select count(*) from public.visits v
    where v.agent_id = m.agent_id and app.ist_month(v.visited_at) = m.month)
  + (select count(*) from public.meeting_requests r
      where r.agent_id = m.agent_id and r.status = 'completed'
        and app.ist_month(r.completed_at) = m.month) as meetings_held,
  (select count(*) from public.leads l
     join public.stages s on s.id = l.stage_id and s.category = 'won'
    where l.agent_id = m.agent_id and l.issued_at is not null
      and app.ist_month(l.issued_at) = m.month) as policies_issued,
  coalesce((select sum(l.actual_annual_premium) from public.leads l
     join public.stages s on s.id = l.stage_id and s.category = 'won'
    where l.agent_id = m.agent_id and l.issued_at is not null
      and app.ist_month(l.issued_at) = m.month), 0) as actual_premium
from months m;

grant select on public.leads_with_stale, public.monthly_agent_actuals to authenticated;
revoke all on public.leads_with_stale, public.monthly_agent_actuals from anon;
