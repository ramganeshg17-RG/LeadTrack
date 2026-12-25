import { useCallback, useEffect, useState, type FormEvent } from 'react';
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

  if (error) return <div className="card"><p className="error">{error}</p>
    <button type="button" onClick={() => go({ name: 'leads' })}>Back to leads</button></div>;
  if (!lead) return <p>Loading…</p>;

  const stageName = (id: string | null) =>
    id ? ctx.stages.find((s) => s.id === id)?.name ?? '—' : '(new)';
  const targetStage = ctx.stages.find((s) => s.id === stageId);
  const canEdit = ctx.profile.role !== 'agent' || lead.agent_id === ctx.profile.id;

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
      <button type="button" onClick={() => go({ name: 'leads' })}>← Leads</button>
      <div className="card">
        <div className="row spread">
          <h1 style={{ margin: 0 }}>{lead.name}</h1>
          <span className={`badge ${lead.is_stale ? 'stale' : ''}`}>
            {lead.stage_name}{lead.is_stale ? ' · stale' : ''}
          </span>
        </div>
        <p className="muted">
          {lead.mobile}{lead.area ? ` · ${lead.area}` : ''}{lead.occupation ? ` · ${lead.occupation}` : ''}
          <br />Agent: {profileName(ctx.profiles, lead.agent_id)} · Added {formatDateIST(lead.created_at)}
          {lead.expected_annual_premium ? <><br />Expected premium: {inr(lead.expected_annual_premium)}</> : null}
          {lead.actual_annual_premium ? <><br />Actual premium: {inr(lead.actual_annual_premium)}</> : null}
          {lead.issued_at ? <><br />Issued: {formatIST(lead.issued_at)}</> : null}
        </p>
        {canEdit && <div className="row">
          {(['name', 'mobile', 'area', 'occupation'] as const).map((f) => (
            <button key={f} type="button" onClick={() => void editField(f)}>Edit {f}</button>
          ))}
        </div>}
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p>{notice}</p>}

      {canEdit && (
        <form className="card" onSubmit={saveStage}>
          <h2 style={{ marginTop: 0 }}>Stage, notes & follow-up</h2>
          <label>Stage</label>
          <select value={stageId} onChange={(e) => setStageId(e.target.value)}>
            {ctx.stages.filter((s) => s.is_active || s.id === lead.stage_id)
              .map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <label>Actual annual premium (₹){targetStage?.category === 'won' ? ' *' : ''}</label>
          <input type="number" min="0" inputMode="numeric" value={actual}
            onChange={(e) => setActual(e.target.value)} />
          <label>Next follow-up</label>
          <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
          <label>Notes</label>
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <p><button type="submit" className="primary">Save changes</button></p>
        </form>
      )}

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Stage history</h2>
        {history.length === 0 ? <p className="muted">No stage changes yet.</p> : (
          <ul>{history.map((h) => (
            <li key={h.id}>
              {stageName(h.old_stage_id)} → <strong>{stageName(h.new_stage_id)}</strong>
              {' '}by {profileName(ctx.profiles, h.changed_by)} · {formatIST(h.created_at)}
            </li>))}
          </ul>
        )}
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Visits ({visits.length})</h2>
        {visits.length === 0 ? <p className="muted">No visits logged yet.</p> : (
          <ul>{visits.map((v) => (
            <li key={v.id}>{formatIST(v.visited_at)}
              {v.outcome ? ` — ${v.outcome}` : ''}{v.notes ? `: ${v.notes}` : ''}</li>))}
          </ul>
        )}
        {canEdit && (
          <form onSubmit={logVisit}>
            <label>Visit outcome</label>
            <input value={visitOutcome} onChange={(e) => setVisitOutcome(e.target.value)}
              placeholder="e.g. Interested, asked for proposal" />
            <label>Visit notes</label>
            <textarea rows={2} value={visitNotes} onChange={(e) => setVisitNotes(e.target.value)} />
            <p><button type="submit" className="primary">Log visit now</button></p>
          </form>
        )}
      </div>
    </div>
  );
}
