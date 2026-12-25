import { useState, type FormEvent } from 'react';
import { IconAlert, IconCheckCircle } from '../components/Icons';
import { doName } from '../lib/api';
import { istMonthStart } from '../lib/ist';
import { supabase } from '../lib/supabaseClient';
import type { AppContext, Lookup, Stage, StageCategory } from '../types';

export default function AdminPage({ ctx }: { ctx: AppContext }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const isMaster = ctx.profile.role === 'master_admin';
  const agents = ctx.profiles.filter((p) => p.role === 'agent');
  const myDo = ctx.dos.find((d) => d.profile_id === ctx.profile.id);

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    setError(''); setNotice('');
    const { error: err } = await fn();
    if (err) { setError(err.message); return false; }
    setNotice(ok);
    await ctx.refreshLookups();
    return true;
  };

  // ---- create user via Edge Function (service role stays server-side) ----
  const [newUser, setNewUser] = useState({ name: '', email: '', password: '', role: 'agent', doId: '' });
  const createUser = async (e: FormEvent) => {
    e.preventDefault(); setError(''); setNotice('');
    const { data, error: err } = await supabase.functions.invoke('create-user', {
      body: {
        full_name: newUser.name.trim(), email: newUser.email.trim(),
        password: newUser.password, role: isMaster ? newUser.role : 'agent',
        development_officer_id: isMaster && newUser.role === 'agent'
          ? (newUser.doId || myDo?.id) : undefined,
      },
    });
    if (err) {
      setError('Could not create user. Is the create-user Edge Function deployed? ' + err.message);
      return;
    }
    if ((data as { error?: string } | null)?.error) {
      setError((data as { error: string }).error); return;
    }
    setNewUser({ name: '', email: '', password: '', role: 'agent', doId: '' });
    setNotice('User created. They can log in now.');
    await ctx.refreshLookups();
  };

  // ---- targets ----
  const [target, setTarget] = useState({
    agentId: '', month: istMonthStart(), leads: '0', meetings: '0', policies: '0', premium: '0',
  });
  const saveTarget = async (e: FormEvent) => {
    e.preventDefault();
    if (!target.agentId) { setError('Choose an agent for the target.'); return; }
    await run(() => supabase.from('monthly_targets').upsert({
      agent_id: target.agentId, month: target.month,
      leads_target: Number(target.leads) || 0, meetings_target: Number(target.meetings) || 0,
      policies_target: Number(target.policies) || 0, premium_target: Number(target.premium) || 0,
      set_by: ctx.profile.id,
    }, { onConflict: 'agent_id,month' }), 'Target saved.');
  };

  const reassign = async (fromId: string) => {
    const others = agents.filter((a) => a.id !== fromId && a.is_active);
    if (!others.length) { setError('No other active agent to reassign leads to.'); return; }
    const list = others.map((a, i) => `${i + 1}. ${a.full_name}`).join('\n');
    const pick = window.prompt(`Reassign all leads to which agent?\n${list}\nEnter number:`);
    const to = others[Number(pick) - 1];
    if (!to) return;
    const { data, error: err } = await supabase.rpc('reassign_leads', {
      p_from_agent: fromId, p_to_agent: to.id,
    });
    if (err) { setError(err.message); return; }
    setNotice(`Reassigned ${String(data ?? 0)} lead(s) to ${to.full_name}. Stage history preserved.`);
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-header-copy">
          <h1>{isMaster ? 'Admin' : 'My agents & targets'}</h1>
          <p className="page-subtitle">
            {isMaster
              ? 'Manage users, agents, monthly targets, pipeline stages and lookup lists.'
              : 'Add agents, manage assignments and set monthly IST targets.'}
          </p>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <IconAlert size={16} />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="alert alert-success" role="status">
          <IconCheckCircle size={16} />
          <span>{notice}</span>
        </div>
      )}

      <form className="card" onSubmit={createUser}>
        <div className="card-header">
          <div>
            <h2>Add {isMaster ? 'user' : 'agent'}</h2>
            <p className="card-subtitle">
              Accounts are admin-provisioned only — there is no public sign-up. Creation runs in
              the <code>create-user</code> Edge Function.
            </p>
          </div>
        </div>
        <div className="form-grid">
          <div>
            <label htmlFor="au-name">Full name</label>
            <input
              id="au-name"
              value={newUser.name}
              onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
              required
            />
          </div>
          <div>
            <label htmlFor="au-email">Email</label>
            <input
              id="au-email"
              type="email"
              value={newUser.email}
              onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
              required
            />
          </div>
          <div>
            <label htmlFor="au-pw">Temporary password</label>
            <input
              id="au-pw"
              type="text"
              value={newUser.password}
              onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
              required
              minLength={8}
            />
          </div>
          {isMaster && (
            <>
              <div>
                <label htmlFor="au-role">Role</label>
                <select
                  id="au-role"
                  value={newUser.role}
                  onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                >
                  <option value="agent">Agent</option>
                  <option value="admin">Development Officer (admin)</option>
                </select>
              </div>
              {newUser.role === 'agent' && (
                <div>
                  <label htmlFor="au-do">Under DO</label>
                  <select
                    id="au-do"
                    value={newUser.doId}
                    onChange={(e) => setNewUser({ ...newUser, doId: e.target.value })}
                  >
                    <option value="">Myself (Master Admin)</option>
                    {ctx.dos.filter((d) => d.id !== myDo?.id).map((d) =>
                      <option key={d.id} value={d.id}>{doName(ctx.dos, ctx.profiles, d.id)}</option>)}
                  </select>
                </div>
              )}
            </>
          )}
        </div>
        <div className="row" style={{ marginTop: 16 }}>
          <button type="submit" className="primary">Create account</button>
        </div>
      </form>

      <div className="card">
        <div className="card-header">
          <div className="row">
            <h2>Agents</h2>
            <span className="count-pill">{agents.length}</span>
          </div>
        </div>
        {agents.length === 0 ? (
          <p className="muted">No agents yet.</p>
        ) : (
          <ul className="clean-list">
            {agents.map((a) => (
              <li key={a.id} className="clean-list-item">
                <div>
                  <div className="row" style={{ gap: 8 }}>
                    <strong style={{ color: 'var(--text)' }}>{a.full_name}</strong>
                    {!a.is_active && <span className="badge lost">deactivated</span>}
                  </div>
                  <div className="muted">
                    {a.email} · DO: {doName(ctx.dos, ctx.profiles, a.development_officer_id)}
                  </div>
                </div>
                <div className="row">
                  <button type="button" onClick={() => void reassign(a.id)}>Reassign leads</button>
                  {a.is_active ? (
                    <button
                      type="button"
                      className="danger"
                      onClick={() => void run(() => supabase.rpc('deactivate_agent', { p_agent: a.id }),
                        `${a.full_name} deactivated. Their leads are kept.`)}
                    >
                      Deactivate
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void run(() => supabase.from('profiles').update({ is_active: true }).eq('id', a.id),
                        `${a.full_name} reactivated.`)}
                    >
                      Reactivate
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {isMaster && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2>Development Officers</h2>
              <p className="card-subtitle">
                A DO cannot be deactivated while active agents are still assigned — move the agents first.
              </p>
            </div>
          </div>
          <ul className="clean-list">
            {ctx.dos.map((d) => (
              <li key={d.id} className="clean-list-item">
                <div className="row" style={{ gap: 8 }}>
                  <strong style={{ color: 'var(--text)' }}>{doName(ctx.dos, ctx.profiles, d.id)}</strong>
                  {!d.is_active && <span className="badge lost">deactivated</span>}
                </div>
                {d.is_active && d.profile_id !== ctx.profile.id && (
                  <button
                    type="button"
                    className="danger"
                    onClick={() => void run(() => supabase.rpc('deactivate_do', { p_do: d.id }), 'DO deactivated.')}
                  >
                    Deactivate DO
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <form className="card" onSubmit={saveTarget}>
        <div className="card-header">
          <div>
            <h2>Set monthly target</h2>
            <p className="card-subtitle">Assign monthly IST goals per agent.</p>
          </div>
        </div>
        <div className="form-grid" style={{ marginBottom: 14 }}>
          <div>
            <label htmlFor="tg-agent">Agent</label>
            <select
              id="tg-agent"
              value={target.agentId}
              onChange={(e) => setTarget({ ...target, agentId: e.target.value })}
            >
              <option value="">Choose agent</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="tg-month">Month (IST)</label>
            <input
              id="tg-month"
              type="month"
              value={target.month.slice(0, 7)}
              onChange={(e) => setTarget({ ...target, month: `${e.target.value}-01` })}
            />
          </div>
        </div>
        <div className="admin-grid-4">
          <div>
            <label htmlFor="tg-leads">Leads</label>
            <input
              id="tg-leads"
              type="number"
              min="0"
              value={target.leads}
              onChange={(e) => setTarget({ ...target, leads: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="tg-meet">Meetings</label>
            <input
              id="tg-meet"
              type="number"
              min="0"
              value={target.meetings}
              onChange={(e) => setTarget({ ...target, meetings: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="tg-pol">Policies</label>
            <input
              id="tg-pol"
              type="number"
              min="0"
              value={target.policies}
              onChange={(e) => setTarget({ ...target, policies: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="tg-prem">Premium (₹)</label>
            <input
              id="tg-prem"
              type="number"
              min="0"
              value={target.premium}
              onChange={(e) => setTarget({ ...target, premium: e.target.value })}
            />
          </div>
        </div>
        <div className="row" style={{ marginTop: 16 }}>
          <button type="submit" className="primary">Save target</button>
        </div>
      </form>

      {isMaster && <StageManager ctx={ctx} run={run} setError={setError} />}
      {isMaster && <LookupManager title="Products" table="products" items={ctx.products} run={run} />}
      {isMaster && <LookupManager title="Lead sources" table="lead_sources" items={ctx.sources} run={run} />}
    </div>
  );
}

type RunFn = (fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) => Promise<boolean>;

function StageManager({ ctx, run, setError }: { ctx: AppContext; run: RunFn; setError: (s: string) => void }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<StageCategory>('open');
  const stages = [...ctx.stages].sort((a, b) => a.sort_order - b.sort_order);

  const move = async (s: Stage, dir: -1 | 1) => {
    const i = stages.findIndex((x) => x.id === s.id);
    const other = stages[i + dir];
    if (!other) return;
    await run(async () => {
      const r1 = await supabase.from('stages').update({ sort_order: other.sort_order }).eq('id', s.id);
      if (r1.error) return r1;
      return supabase.from('stages').update({ sort_order: s.sort_order }).eq('id', other.id);
    }, 'Stage order updated.');
  };

  const del = async (s: Stage) => {
    if (!window.confirm(`Delete stage "${s.name}"?`)) return;
    const ok = await run(() => supabase.from('stages').delete().eq('id', s.id), 'Stage deleted.');
    if (!ok) setError(`Stage "${s.name}" cannot be deleted because leads are using it. Deactivate it instead.`);
  };

  return (
    <div className="card">
      <div className="card-header">
        <div className="row">
          <h2>Stages</h2>
          <span className="count-pill">{stages.length}</span>
        </div>
      </div>
      <ul className="clean-list">
        {stages.map((s) => (
          <li key={s.id} className="clean-list-item">
            <div className="row" style={{ gap: 8 }}>
              <span className="rank-num">{s.sort_order}</span>
              <strong style={{ color: 'var(--text)' }}>{s.name}</strong>
              <span className={`badge ${s.category === 'won' ? 'won' : s.category === 'lost' ? 'lost' : ''}`}>
                {s.category}
              </span>
              {!s.is_active && <span className="badge lost">inactive</span>}
            </div>
            <div className="row">
              <button type="button" className="icon-btn" onClick={() => void move(s, -1)} aria-label={`Move ${s.name} up`}>↑</button>
              <button type="button" className="icon-btn" onClick={() => void move(s, 1)} aria-label={`Move ${s.name} down`}>↓</button>
              <button type="button" onClick={() => {
                const n = window.prompt('Rename stage', s.name);
                if (n?.trim()) void run(() =>
                  supabase.from('stages').update({ name: n.trim() }).eq('id', s.id), 'Stage renamed.');
              }}>Rename</button>
              <button type="button" onClick={() => void run(() =>
                supabase.from('stages').update({ is_active: !s.is_active }).eq('id', s.id),
                s.is_active ? 'Stage deactivated.' : 'Stage activated.')}>
                {s.is_active ? 'Deactivate' : 'Activate'}
              </button>
              <button type="button" className="danger" onClick={() => void del(s)}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
      <form
        className="inline-add-form stage-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const next = Math.max(0, ...stages.map((s) => s.sort_order)) + 1;
          void run(() => supabase.from('stages')
            .insert({ name: name.trim(), category, sort_order: next }), 'Stage added.')
            .then(() => setName(''));
        }}
      >
        <div>
          <label htmlFor="st-name">New stage name</label>
          <input id="st-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Proposal Sent" />
        </div>
        <div>
          <label htmlFor="st-cat">Category</label>
          <select id="st-cat" value={category} onChange={(e) => setCategory(e.target.value as StageCategory)}>
            <option value="open">Open</option>
            <option value="won">Won</option>
            <option value="lost">Lost</option>
          </select>
        </div>
        <button type="submit" className="primary">Add stage</button>
      </form>
    </div>
  );
}

function LookupManager({ title, table, items, run }:
  { title: string; table: string; items: Lookup[]; run: RunFn }) {
  const [name, setName] = useState('');
  const inputId = `lk-${table}`;
  return (
    <div className="card">
      <div className="card-header">
        <div className="row">
          <h2>{title}</h2>
          <span className="count-pill">{items.length}</span>
        </div>
      </div>
      <ul className="clean-list">
        {items.map((it) => (
          <li key={it.id} className="clean-list-item">
            <div className="row" style={{ gap: 8 }}>
              <strong style={{ color: 'var(--text)' }}>{it.name}</strong>
              {!it.is_active && <span className="badge lost">inactive</span>}
            </div>
            <div className="row">
              <button type="button" onClick={() => {
                const n = window.prompt('Rename', it.name);
                if (n?.trim()) void run(() =>
                  supabase.from(table).update({ name: n.trim() }).eq('id', it.id), 'Renamed.');
              }}>Rename</button>
              <button type="button" onClick={() => void run(() =>
                supabase.from(table).update({ is_active: !it.is_active }).eq('id', it.id),
                it.is_active ? 'Deactivated.' : 'Activated.')}>
                {it.is_active ? 'Deactivate' : 'Activate'}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <form
        className="inline-add-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          void run(() => supabase.from(table).insert({ name: name.trim() }), 'Added.')
            .then(() => setName(''));
        }}
      >
        <div>
          <label htmlFor={inputId}>New {title.toLowerCase().replace(/s$/, '')}</label>
          <input id={inputId} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <button type="submit" className="primary">Add</button>
      </form>
    </div>
  );
}
