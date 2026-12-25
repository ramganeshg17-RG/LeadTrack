import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { IconAlert, IconArrowLeft, IconCheckCircle } from '../components/Icons';
import { profileName } from '../lib/api';
import { inr, normalizeMobile } from '../lib/format';
import { formatDateIST, formatIST } from '../lib/ist';
import { supabase } from '../lib/supabaseClient';
import type { AppContext, Lead, Page, StageHistory, Visit } from '../types';

interface Props { ctx: AppContext; leadId: string; go: (p: Page) => void }

export default function LeadDetail({ ctx, leadId, go }: Props) {
  const [lead, setLead] = useState<Lead | null>(null);
  const [history, setHistory] = useState<StageHistory[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [stageId, setStageId] = useState('');
  const [actual, setActual] = useState('');
  const [notes, setNotes] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [visitNotes, setVisitNotes] = useState('');
  const [visitOutcome, setVisitOutcome] = useState('');

  const load = useCallback(async () => {
    const { data, error: e1 } = await supabase
      .from('leads_with_stale').select('*').eq('id', leadId).maybeSingle();
    if (e1 || !data) { setError('Lead not found, or you do not have access to it.'); return; }
    const l = data as Lead;
    setLead(l); setStageId(l.stage_id);
    setActual(l.actual_annual_premium ? String(l.actual_annual_premium) : '');
    setNotes(l.notes ?? ''); setFollowUp(l.next_follow_up_date ?? '');
    const [h, v] = await Promise.all([
      supabase.from('lead_stage_history').select('*').eq('lead_id', leadId).order('created_at'),
      supabase.from('visits').select('*').eq('lead_id', leadId).order('visited_at', { ascending: false }),
    ]);
    setHistory((h.data ?? []) as StageHistory[]);
    setVisits((v.data ?? []) as Visit[]);
  }, [leadId]);
  useEffect(() => { void load(); }, [load]);

  if (error && !lead) {
    return (
      <div className="card">
        <div className="alert alert-error" role="alert">
          <IconAlert size={16} />
          <span>{error}</span>
        </div>
        <button type="button" onClick={() => go({ name: 'leads' })}>
          <IconArrowLeft size={16} /> Back to leads
        </button>
      </div>
    );
  }
  if (!lead) {
    return (
      <div className="card">
        <div className="empty-state">Loading lead details…</div>
      </div>
    );
  }

  const stageName = (id: string | null) =>
    id ? ctx.stages.find((s) => s.id === id)?.name ?? '—' : '(new)';
  const targetStage = ctx.stages.find((s) => s.id === stageId);
  const canEdit = ctx.profile.role !== 'agent' || lead.agent_id === ctx.profile.id;
  const badgeClass = lead.is_stale
    ? 'badge stale'
    : lead.stage_category === 'won'
      ? 'badge won'
      : lead.stage_category === 'lost'
        ? 'badge lost'
        : 'badge';

  const saveStage = async (e: FormEvent) => {
    e.preventDefault(); setError(''); setNotice('');
    if (targetStage?.category === 'won' && !(Number(actual) > 0)) {
      setError('Actual annual premium is required when a policy is issued.');
      return;
    }
    const { error: err } = await supabase.from('leads').update({
      stage_id: stageId,
      actual_annual_premium: actual ? Number(actual) : null,
      notes: notes.trim() || null,
      next_follow_up_date: followUp || null,
    }).eq('id', lead.id);
    if (err) { setError(err.message); return; }
    setNotice('Lead updated.');
    await load();
  };

  const logVisit = async (e: FormEvent) => {
    e.preventDefault();
    const { error: err } = await supabase.from('visits').insert({
      lead_id: lead.id, agent_id: lead.agent_id, created_by: ctx.profile.id,
      visited_at: new Date().toISOString(),
      notes: visitNotes.trim() || null, outcome: visitOutcome.trim() || null,
    });
    if (err) { setError(err.message); return; }
    setVisitNotes(''); setVisitOutcome(''); setNotice('Visit logged.');
    await load();
  };

  const editField = async (field: 'name' | 'mobile' | 'area' | 'occupation') => {
    const current = String(lead[field] ?? '');
    const value = window.prompt(`Edit ${field}`, current);
    if (value === null || value === current) return;
    if (field === 'name' && !value.trim()) { setError('Name is required.'); return; }
    let v = value.trim();
    if (field === 'mobile') {
      const m = normalizeMobile(v);
      if (!m) { setError('Enter a valid 10-digit Indian mobile number.'); return; }
      v = m;
    }
    const { error: err } = await supabase.from('leads').update({ [field]: v }).eq('id', lead.id);
    if (err) {
      setError(err.code === '23505'
        ? 'This mobile number already exists in your team.' : err.message);
      return;
    }
    await load();
  };

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <button type="button" className="ghost" onClick={() => go({ name: 'leads' })}>
          <IconArrowLeft size={16} /> Back to Leads
        </button>
      </div>

      <div className="card">
        <div className="row spread">
          <h1>{lead.name}</h1>
          <span className={badgeClass}>
            {lead.stage_name}{lead.is_stale ? ' · stale' : ''}
          </span>
        </div>

        <div className="info-grid">
          <div>
            <div className="info-item-label">Mobile</div>
            <div className="info-item-value">{lead.mobile}</div>
          </div>
          {lead.area && (
            <div>
              <div className="info-item-label">Area</div>
              <div className="info-item-value">{lead.area}</div>
            </div>
          )}
          {lead.occupation && (
            <div>
              <div className="info-item-label">Occupation</div>
              <div className="info-item-value">{lead.occupation}</div>
            </div>
          )}
          <div>
            <div className="info-item-label">Agent</div>
            <div className="info-item-value">{profileName(ctx.profiles, lead.agent_id)}</div>
          </div>
          <div>
            <div className="info-item-label">Added</div>
            <div className="info-item-value">{formatDateIST(lead.created_at)}</div>
          </div>
          {lead.expected_annual_premium ? (
            <div>
              <div className="info-item-label">Expected premium</div>
              <div className="info-item-value">{inr(lead.expected_annual_premium)}</div>
            </div>
          ) : null}
          {lead.actual_annual_premium ? (
            <div>
              <div className="info-item-label">Actual premium</div>
              <div className="info-item-value">{inr(lead.actual_annual_premium)}</div>
            </div>
          ) : null}
          {lead.issued_at ? (
            <div>
              <div className="info-item-label">Issued</div>
              <div className="info-item-value">{formatIST(lead.issued_at)}</div>
            </div>
          ) : null}
        </div>

        {canEdit && (
          <div className="row">
            {(['name', 'mobile', 'area', 'occupation'] as const).map((f) => (
              <button key={f} type="button" onClick={() => void editField(f)}>Edit {f}</button>
            ))}
          </div>
        )}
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

      <div className="detail-grid">
        <div className="detail-stack">
          {canEdit && (
            <form className="card" onSubmit={saveStage}>
              <div className="card-header">
                <h2>Stage, notes &amp; follow-up</h2>
              </div>
              <div className="field">
                <label htmlFor="ld-stage">Stage</label>
                <select id="ld-stage" value={stageId} onChange={(e) => setStageId(e.target.value)}>
                  {ctx.stages.filter((s) => s.is_active || s.id === lead.stage_id)
                    .map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="ld-actual">
                    Actual annual premium (₹){targetStage?.category === 'won' ? ' *' : ''}
                  </label>
                  <input
                    id="ld-actual"
                    type="number"
                    min="0"
                    inputMode="numeric"
                    value={actual}
                    onChange={(e) => setActual(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ld-fu">Next follow-up</label>
                  <input
                    id="ld-fu"
                    type="date"
                    value={followUp}
                    onChange={(e) => setFollowUp(e.target.value)}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="ld-notes">Notes</label>
                <textarea id="ld-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <button type="submit" className="primary">Save changes</button>
            </form>
          )}

          <div className="card">
            <div className="card-header">
              <h2>Stage history</h2>
              <span className="count-pill">{history.length}</span>
            </div>
            {history.length === 0 ? (
              <p className="muted">No stage changes yet.</p>
            ) : (
              <ul className="timeline">
                {history.map((h) => (
                  <li key={h.id}>
                    <div>
                      {stageName(h.old_stage_id)} → <strong>{stageName(h.new_stage_id)}</strong>
                    </div>
                    <div className="muted">
                      by {profileName(ctx.profiles, h.changed_by)} · {formatIST(h.created_at)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2>Visits</h2>
            <span className="count-pill">{visits.length}</span>
          </div>
          {visits.length === 0 ? (
            <p className="muted" style={{ marginBottom: 16 }}>No visits logged yet.</p>
          ) : (
            <ul className="timeline" style={{ marginBottom: 18 }}>
              {visits.map((v) => (
                <li key={v.id}>
                  <div><strong>{formatIST(v.visited_at)}</strong></div>
                  <div className="muted">
                    {v.outcome ?? ''}{v.outcome && v.notes ? ' — ' : ''}{v.notes ?? ''}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <form onSubmit={logVisit} style={{ paddingTop: 14, borderTop: '1px solid var(--border)' }}>
              <h3 style={{ marginBottom: 12 }}>Log a visit</h3>
              <div className="field">
                <label htmlFor="lv-outcome">Visit outcome</label>
                <input
                  id="lv-outcome"
                  value={visitOutcome}
                  onChange={(e) => setVisitOutcome(e.target.value)}
                  placeholder="e.g. Interested, asked for proposal"
                />
              </div>
              <div className="field">
                <label htmlFor="lv-notes">Visit notes</label>
                <textarea
                  id="lv-notes"
                  rows={2}
                  value={visitNotes}
                  onChange={(e) => setVisitNotes(e.target.value)}
                />
              </div>
              <button type="submit" className="primary">Log visit now</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
