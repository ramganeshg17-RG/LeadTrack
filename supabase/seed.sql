-- LeadTrack seed: dummy lookup data only. Safe to re-run (idempotent).
-- No users/passwords are seeded; see bootstrap_master_admin.sql.

insert into public.stages (name, category, sort_order) values
  ('New', 'open', 1),
  ('Contacted', 'open', 2),
  ('Met', 'open', 3),
  ('Canvassing', 'open', 4),
  ('DO Meeting', 'open', 5),
  ('Proposal Submitted', 'open', 6),
  ('Policy Issued', 'won', 7),
  ('Lost', 'lost', 8)
on conflict (name) do update
  set category = excluded.category, sort_order = excluded.sort_order;

insert into public.products (name) values
  ('Term Plan (dummy)'), ('Endowment Plan (dummy)'),
  ('Money Back Plan (dummy)'), ('Child Plan (dummy)'), ('Pension Plan (dummy)')
on conflict (name) do nothing;

insert into public.lead_sources (name) values
  ('Referral'), ('Walk-in'), ('Canvassing'), ('Existing Customer'), ('Other')
on conflict (name) do nothing;
