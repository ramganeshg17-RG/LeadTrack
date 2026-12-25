import { useCallback, useEffect, useState } from 'react';
import { fetchActuals, fetchLeads, fetchTargets, profileName } from '../lib/api';
import { inr, num, pct } from '../lib/format';
import { addMonths, istMonthStart, monthLabel } from '../lib/ist';
import type { AppContext, Lead, MonthlyActual, MonthlyTarget, Page } from '../types';

interface Props { ctx: AppContext; go: (p: Page) => void }

export default function Dashboard({ ctx, go }: Props) {
  const [month, setMonth] = useState(istMonthStart());
  const [targets, setTargets] = useState<MonthlyTarget[]>([]);
  const [actuals, setActuals] = useState<MonthlyActual[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [t, a, l] = await Promise.all([fetchTargets(month), fetchActuals(month), fetchLeads()]);
      setTargets(t); setActuals(a); setLeads(l); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load dashboard.'); }
  }, [month]);
  useEffect(() => { void load(); }, [load]);

  const agents = ctx.profiles.filter((p) => p.role === 'agent');
  const agentIds = ctx.profile.role === 'agent' ? [ctx.profile.id] : agents.map((a) => a.id);
  const stale = leads.filter((l) => l.is_stale);
  const title = ctx.profile.role === 'master_admin' ? 'All teams'
    : ctx.profile.role === 'admin' ? 'My team' : 'My progress';

  const rows = agentIds.map((id) => {
    const t = targets.find((x) => x.agent_id === id);
    const a = actuals.find((x) => x.agent_id === id);
    return {
      id, name: profileName(ctx.profiles, id),
      leadsT: num(t?.leads_target), leadsA: num(a?.leads_added),
      meetT: num(t?.meetings_target), meetA: num(a?.meetings_held),
      polT: num(t?.policies_target), polA: num(a?.policies_issued),
      premT: num(t?.premium_target), premA: num(a?.actual_premium),
    };
  });
  const sum = (k: keyof typeof rows[number]) => rows.reduce((s, r) => s + num(r[k]), 0);
  const ranking = [...rows].sort((x, y) => pct(y.polA, y.polT) - pct(x.polA, x.polT) || y.polA - x.polA);
  const funnel = ctx.stages.filter((s) => s.is_active).map((s) => ({
    stage: s, count: leads.filter((l) => l.stage_id === s.id).length,
  }));
  const maxFunnel = Math.max(1, ...funnel.map((f) => f.count));

  const metric = (label: string, actual: number, target: number, onClick?: () => void) => (
    <button type="button" className="card metric" onClick={onClick} disabled={!onClick}>
      <span className="muted">{label}</span>
      <span className="big">{actual} <span className="muted">/ {target}</span></span>
      <span>{pct(actual, target)}% of target</span>
      <div className="bar"><div style={{ width: `${Math.min(100, pct(actual, target))}%` }} /></div>
    </button>
  );

  return (
    <div>
      <div className="row spread">
        <h1>{title}</h1>
        <div className="row">
          <button type="button" onClick={() => setMonth(addMonths(month, -1))}>‹</button>
          <strong>{monthLabel(month)}</strong>
          <button type="button" onClick={() => setMonth(addMonths(month, 1))}>›</button>
        </div>
      </div>
      <p className="muted">Welcome, {ctx.profile.full_name} ({ctx.profile.role.replace('_', ' ')}). Months follow IST.</p>
      {error && <p className="error">{error}</p>}

      <div className="grid">
        {metric('Leads added', sum('leadsA'), sum('leadsT'), () =>
          go({ name: 'leads', preset: { month, metric: 'leads', label: `Leads added in ${monthLabel(month)}` } }))}
        {metric('Meetings held', sum('meetA'), sum('meetT'))}
        {metric('Policies issued', sum('polA'), sum('polT'), () =>
          go({ name: 'leads', preset: { month, metric: 'policies', label: `Policies issued in ${monthLabel(month)}` } }))}
        <button type="button" className="card metric" onClick={() =>
          go({ name: 'leads', preset: { month, metric: 'policies', label: `Premium in ${monthLabel(month)}` } })}>
          <span className="muted">Actual premium</span>
          <span className="big">{inr(sum('premA'))}</span>
          <span>{pct(sum('premA'), sum('premT'))}% of {inr(sum('premT'))}</span>
          <div className="bar"><div style={{ width: `${Math.min(100, pct(sum('premA'), sum('premT')))}%` }} /></div>
        </button>
      </div>

      <div className="card">
        <div className="row spread">
          <h2 style={{ margin: 0 }}>Stale leads ({stale.length})</h2>
          <button type="button" onClick={() => go({ name: 'leads', preset: { staleOnly: true, label: 'Stale leads' } })}>
            View all
          </button>
        </div>
        <p className="muted">Open leads with no stage change, note, visit or follow-up update for 14 days.</p>
        {stale.length === 0 ? <p>No stale leads. 🎉</p> : (
          <ul>{stale.slice(0, 5).map((l) => (
            <li key={l.id}>
              <button type="button" onClick={() => go({ name: 'lead-detail', leadId: l.id })}>{l.name}</button>
              {' '}<span className="badge stale">stale</span> <span className="muted">{l.stage_name}</span>
            </li>))}
          </ul>
        )}
      </div>

      <h2>Target vs actual by agent</h2>
      {rows.length === 0 ? <div className="card">No agents yet.</div> : (
        <div className="card scroll-x"><table>
          <thead><tr><th>Agent</th><th>Leads</th><th>Meetings</th><th>Policies</th><th>Premium</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td><button type="button" onClick={() => go({ name: 'leads', preset: { agentId: r.id, label: `${r.name}'s leads` } })}>{r.name}</button></td>
              <td>{r.leadsA}/{r.leadsT} ({pct(r.leadsA, r.leadsT)}%)</td>
              <td>{r.meetA}/{r.meetT} ({pct(r.meetA, r.meetT)}%)</td>
              <td>{r.polA}/{r.polT} ({pct(r.polA, r.polT)}%)</td>
              <td>{inr(r.premA)}/{inr(r.premT)} ({pct(r.premA, r.premT)}%)</td>
            </tr>))}
          </tbody>
        </table></div>
      )}

      <h2>Conversion funnel</h2>
      <div className="card">
        {funnel.every((f) => f.count === 0) ? <p className="muted">No leads yet.</p> :
          funnel.map((f) => (
            <div key={f.stage.id} className="row" style={{ margin: '6px 0' }}>
              <span style={{ minWidth: 140 }}>{f.stage.name}</span>
              <div className="bar" style={{ flex: 1 }}>
                <div style={{ width: `${(f.count / maxFunnel) * 100}%` }} />
              </div>
              <strong>{f.count}</strong>
            </div>
          ))}
      </div>

      {ctx.profile.role !== 'agent' && ranking.length > 1 && (
        <>
          <h2>Agent ranking (policies vs target)</h2>
          <div className="card"><ol style={{ margin: 0, paddingLeft: 20 }}>
            {ranking.map((r) => <li key={r.id}>{r.name} — {r.polA} issued, {pct(r.polA, r.polT)}% of target</li>)}
          </ol></div>
        </>
      )}
    </div>
  );
}
