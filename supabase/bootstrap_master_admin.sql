-- LeadTrack: create the FIRST Master Admin (run once, manually).
--
-- Before running:
-- 1. In Supabase Dashboard -> Authentication -> Providers -> Email,
--    DISABLE public sign-ups ("Allow new users to sign up" = off).
-- 2. Dashboard -> Authentication -> Users -> "Add user": create the owner
--    with email + password and tick "Auto Confirm User".
-- 3. Replace the two placeholders below, then run this file in the SQL editor.
--    (SQL editor runs as service role; never put that key in the frontend.)
-- 4. Run migrations 0001-0004 and seed.sql first (or run seed after; order
--    between seed and this file does not matter).
--
-- After this, the Master Admin provisions DOs/agents from inside the app
-- (server-side user creation only). Do not re-run with a second email unless
-- you intentionally want another master admin.

do $$
declare
  v_email text := 'ramganeshg76@gmail.com';
  v_name  text := 'RAM GANESH GANDREDDY';
  v_user  uuid;
  v_do    uuid;
begin
  select id into v_user from auth.users where email = v_email;
  if v_user is null then
    raise exception 'No Auth user with email %. Create it in the dashboard first.', v_email;
  end if;

  insert into public.profiles (id, role, full_name, email)
  values (v_user, 'master_admin', v_name, v_email)
  on conflict (id) do update
    set role = 'master_admin', full_name = excluded.full_name, is_active = true;

  -- Master admin also gets a DO record so they can own agents directly.
  insert into public.development_officers (profile_id, code)
  values (v_user, 'MASTER')
  on conflict (profile_id) do update set is_active = true
  returning id into v_do;

  raise notice 'Master Admin ready: % (DO record %)', v_email, v_do;
end $$;
