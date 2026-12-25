// LeadTrack Edge Function: admin-provisioned account creation.
// The service-role key exists ONLY here (Supabase injects it as an env var);
// it is never in browser code or the repo. Deploy with:
//   supabase functions deploy create-user
// Callers authenticate with their normal user JWT (supabase.functions.invoke).
// Rules: master_admin may create DOs/agents; a DO (admin) may create agents
// under themselves only. No public sign-up anywhere.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !serviceKey || !anonKey) return json({ error: 'Function not configured' }, 500);

  const authHeader = req.headers.get('Authorization') ?? '';
  const callerClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await callerClient.auth.getUser();
  if (userErr || !userData.user) return json({ error: 'Not signed in' }, 401);

  const admin = createClient(url, serviceKey);
  const { data: caller } = await admin.from('profiles')
    .select('*').eq('id', userData.user.id).maybeSingle();
  if (!caller || !caller.is_active) return json({ error: 'Account is not active' }, 403);
  if (caller.role === 'agent') return json({ error: 'Agents cannot create accounts' }, 403);

  const body = await req.json().catch(() => ({}));
  const fullName = String(body.full_name ?? '').trim();
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  const role = body.role === 'admin' ? 'admin' : 'agent';
  if (!fullName || !email || password.length < 8) {
    return json({ error: 'Name, email and a password of 8+ characters are required' }, 400);
  }
  if (caller.role === 'admin' && role !== 'agent') {
    return json({ error: 'A DO can only create agents' }, 403);
  }

  // Resolve which DO record owns a new agent.
  let doId: string | null = null;
  if (role === 'agent') {
    if (caller.role === 'admin') {
      const { data: myDo } = await admin.from('development_officers')
        .select('id').eq('profile_id', caller.id).maybeSingle();
      doId = myDo?.id ?? null;
    } else {
      doId = typeof body.development_officer_id === 'string'
        ? body.development_officer_id : null;
      if (!doId) {
        const { data: myDo } = await admin.from('development_officers')
          .select('id').eq('profile_id', caller.id).maybeSingle();
        doId = myDo?.id ?? null;
      }
    }
    if (!doId) return json({ error: 'No Development Officer record found for this agent' }, 400);
  }

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
  });
  if (createErr || !created.user) {
    return json({ error: createErr?.message ?? 'Could not create user' }, 400);
  }

  const { error: profileErr } = await admin.from('profiles').insert({
    id: created.user.id, role, full_name: fullName, email,
    development_officer_id: role === 'agent' ? doId : null,
  });
  if (profileErr) {
    await admin.auth.admin.deleteUser(created.user.id);
    return json({ error: profileErr.message }, 400);
  }

  if (role === 'admin') {
    const { error: doErr } = await admin.from('development_officers')
      .insert({ profile_id: created.user.id });
    if (doErr) return json({ error: doErr.message }, 400);
  }

  return json({ id: created.user.id, email, role });
});
