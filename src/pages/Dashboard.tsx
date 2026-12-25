import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  IconAlert,
  IconCalendar,
  IconCheckCircle,
  IconChevronLeft,
  IconChevronRight,
  IconFileCheck,
  IconRupee,
  IconUsers,
} from '../components/Icons';
import { fetchActuals, fetchLeads, fetchTargets, profileName } from '../lib/api';
import { inr, num, pct } from '../lib/format';
import { addMonths, istMonthStart, monthLabel } from '../lib/ist';
import type { AppContext, Lead, MonthlyActual, MonthlyTarget, Page, Role } from '../types';

interface Props { ctx: AppContext; go: (p: Page) => void }

function roleLabel(role: Role): string {
  if (role === 'master_admin') return 'Master Admin';
  if (role === 'admin') return 'Development Officer';
  return 'Agent';
}

function pctChipClass(value: number): string {
  if (value >= 100) return 'pct-chip good';
  if (value >= 50) return 'pct-chip mid';
  return 'pct-chip';
}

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

  const metric = (
    label: string,
    actual: number,
    target: number,
    icon: ReactNode,
    tone: string,
    onClick?: () => void,
  ) => {
    const p = pct(actual, target);
    return (
      <button type="button" className="metric" onClick={onClick} disabled={!onClick}>
        <div className="metric-top">
          <span className="metric-label">{label}</span>
          <span className={`metric-icon ${tone}`}>{icon}</span>
        </div>
        <span className="big">
          {actual} <span className="denom">/ {target}</span>
        </span>
        <span className="metric-foot">{p}% of target</span>
        <div className="bar">
          <div style={{ width: `${Math.min(100, p)}%` }} />
        </div>
      </button>
    );
  };

  const premActual = sum('premA');
  const premTarget = sum('premT');
  const premPct = pct(premActual, premTarget);

  return (
    <div>
      <div className="page-header">
        <div className="page-header-copy">
          <div className="page-title-row">
            <h1>Welcome back, {ctx.profile.full_name}</h1>
            <span className="badge role">{roleLabel(ctx.profile.role)}</span>
          </div>
          <p className="page-subtitle">
            {title} overview · Monthly targets and actuals follow IST.
          </p>
        </div>

        <div className="month-stepper" role="group" aria-label="Select month">
          <button
            type="button"
            onClick={() => setMonth(addMonths(month, -1))}
            aria-label="Previous month"
          >
            <IconChevronLeft size={16} />
          </button>
          <span className="month-stepper-label">{monthLabel(month)}</span>
          <button
            type="button"
            onClick={() => setMonth(addMonths(month, 1))}
            aria-label="Next month"
          >
            <IconChevronRight size={16} />
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <IconAlert size={16} />
          <span>{error}</span>
        </div>
      )}

      <div className="grid">
        {metric(
          'Leads added',
          sum('leadsA'),
          sum('leadsT'),
          <IconUsers size={17} />,
          '',
          () => go({ name: 'leads', preset: { month, metric: 'leads', label: `Leads added in ${monthLabel(month)}` } }),
        )}
        {metric(
          'Meetings held',
          sum('meetA'),
          sum('meetT'),
          <IconCalendar size={17} />,
          'indigo',
        )}
        {metric(
          'Policies issued',
          sum('polA'),
          sum('polT'),
          <IconFileCheck size={17} />,
          'green',
          () => go({ name: 'leads', preset: { month, metric: 'policies', label: `Policies issued in ${monthLabel(month)}` } }),
        )}
        <button
          type="button"
          className="metric"
          onClick={() => go({ name: 'leads', preset: { month, metric: 'policies', label: `Premium in ${monthLabel(month)}` } })}
        >
          <div className="metric-top">
            <span className="metric-label">Actual premium</span>
            <span className="metric-icon green"><IconRupee size={17} /></span>
          </div>
          <span className="big">{inr(premActual)}</span>
          <span className="metric-foot">{premPct}% of {inr(premTarget)}</span>
          <div className="bar green">
            <div style={{ width: `${Math.min(100, premPct)}%` }} />
          </div>
        </button>
      </div>

      <div className="dashboard-split">
        <div className="card">
          <div className="card-header">
            <div>
              <h2>Conversion funnel</h2>
              <p className="card-subtitle">Active lead distribution by stage</p>
            </div>
            <span className="count-pill">{leads.length} total</span>
          </div>
          {funnel.every((f) => f.count === 0) ? (
            <div className="empty-state">No leads yet.</div>
          ) : (
            <div className="funnel-list">
              {funnel.map((f) => (
                <div key={f.stage.id} className="funnel-row">
                  <span className="funnel-label" title={f.stage.name}>{f.stage.name}</span>
                  <div className={`bar ${f.stage.category === 'won' ? 'won' : f.stage.category === 'lost' ? 'lost' : ''}`}>
                    <div style={{ width: `${(f.count / maxFunnel) * 100}%` }} />
                  </div>
                  <span className="funnel-count">{f.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <div className="row">
                <h2>Stale leads</h2>
                <span className={`badge ${stale.length > 0 ? 'stale' : 'won'}`}>{stale.length}</span>
              </div>
              <p className="card-subtitle">Open leads with no activity for 14 days</p>
            </div>
            <button
              type="button"
              onClick={() => go({ name: 'leads', preset: { staleOnly: true, label: 'Stale leads' } })}
            >
              View all
            </button>
          </div>
          {stale.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon"><IconCheckCircle size={20} /></div>
              <div>No stale leads. Everything is up to date.</div>
            </div>
          ) : (
            <ul className="clean-list">
              {stale.slice(0, 5).map((l) => (
                <li key={l.id} className="clean-list-item">
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => go({ name: 'lead-detail', leadId: l.id })}
                  >
                    {l.name}
                  </button>
                  <span className="row">
                    <span className="muted">{l.stage_name}</span>
                    <span className="badge stale">stale</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2>Target vs actual by agent</h2>
            <p className="card-subtitle">Monthly performance breakdown for {monthLabel(month)}</p>
          </div>
        </div>
        {rows.length === 0 ? (
          <div className="empty-state">No agents yet.</div>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Leads</th>
                  <th>Meetings</th>
                  <th>Policies</th>
                  <th>Premium</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const lp = pct(r.leadsA, r.leadsT);
                  const mp = pct(r.meetA, r.meetT);
                  const pp = pct(r.polA, r.polT);
                  const prp = pct(r.premA, r.premT);
                  return (
                    <tr key={r.id}>
                      <td>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => go({ name: 'leads', preset: { agentId: r.id, label: `${r.name}'s leads` } })}
                        >
                          {r.name}
                        </button>
                      </td>
                      <td>
                        {r.leadsA}/{r.leadsT}
                        <span className={pctChipClass(lp)}>{lp}%</span>
                      </td>
                      <td>
                        {r.meetA}/{r.meetT}
                        <span className={pctChipClass(mp)}>{mp}%</span>
                      </td>
                      <td>
                        {r.polA}/{r.polT}
                        <span className={pctChipClass(pp)}>{pp}%</span>
                      </td>
                      <td>
                        {inr(r.premA)} / {inr(r.premT)}
                        <span className={pctChipClass(prp)}>{prp}%</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {ctx.profile.role !== 'agent' && ranking.length > 1 && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2>Agent ranking</h2>
              <p className="card-subtitle">Ranked by policies issued vs monthly target</p>
            </div>
          </div>
          <ul className="clean-list">
            {ranking.map((r, idx) => {
              const pp = pct(r.polA, r.polT);
              return (
                <li key={r.id} className="clean-list-item">
                  <div className="row" style={{ gap: 12 }}>
                    <span className={`rank-num${idx === 0 ? ' top' : ''}`}>{idx + 1}</span>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => go({ name: 'leads', preset: { agentId: r.id, label: `${r.name}'s leads` } })}
                    >
                      {r.name}
                    </button>
                  </div>
                  <div className="row" style={{ gap: 12 }}>
                    <span className="muted">{r.polA} issued</span>
                    <span className={pctChipClass(pp)}>{pp}% of target</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
