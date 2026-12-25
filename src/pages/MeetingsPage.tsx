import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { doName, fetchLeads, profileName } from '../lib/api';
import { formatIST } from '../lib/ist';
import { supabase } from '../lib/supabaseClient';
import type { AppContext, Lead, MeetingRequest } from '../types';

export default function MeetingsPage({ ctx }: { ctx: AppContext }) {
  const [meetings, setMeetings] = useState<MeetingRequest[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [when, setWhen] = useState('');
  const [leadId, setLeadId] = useState('');
  const [withMaster, setWithMaster] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('meeting_requests')
      .select('*').order('created_at', { ascending: false });
    if (e) { setError(e.message); return; }
    setMeetings((data ?? []) as MeetingRequest[]);
    if (ctx.profile.role === 'agent') setLeads(await fetchLeads().catch(() => []));
  }, [ctx.profile.role]);
  useEffect(() => { void load(); }, [load]);

  const masterDo = ctx.dos.find((d) =>
    ctx.profiles.find((p) => p.id === d.profile_id)?.role === 'master_admin');

  const request = async (e: FormEvent) => {
    e.preventDefault(); setError(''); setNotice('');
    const doId = withMaster ? masterDo?.id : ctx.profile.development_officer_id;
    if (!doId) { setError('No DO found to request a meeting with.'); return; }
    if (!when) { setError('Pick a date and time.'); return; }
    const { error: err } = await supabase.from('meeting_requests').insert({
      agent_id: ctx.profile.id, requested_do_id: doId,
      lead_id: leadId || null, requested_for: new Date(when).toISOString(),
    });
    if (err) { setError(err.message); return; }
    setWhen(''); setLeadId(''); setNotice('Meeting requested.');
    await load();
  };

  const act = async (m: MeetingRequest, action: string) => {
    setError(''); setNotice('');
    const patch: Record<string, unknown> = { handled_by: ctx.profile.id };
    if (action === 'accept') patch.status = 'accepted';
    if (action === 'cancel') patch.status = 'cancelled';
    if (action === 'decline') {
      const reason = window.prompt('Reason for declining (the agent will see this)');
      if (!reason?.trim()) return;
      patch.status = 'declined'; patch.decline_reason = reason.trim();
    }
    if (action === 'reschedule') {
      const t = window.prompt('New date/time (YYYY-MM-DDTHH:MM)');
      if (!t) return;
      patch.status = 'rescheduled'; patch.rescheduled_to = new Date(t).toISOString();
    }
    if (action === 'complete') {
      const outcome = window.prompt('Meeting outcome');
      if (!outcome?.trim()) return;
      patch.status = 'completed'; patch.outcome = outcome.trim();
      patch.completed_at = new Date().toISOString();
    }
    const { error: err } = await supabase.from('meeting_requests')
      .update(patch).eq('id', m.id);
    if (err) { setError(err.message); return; }
    setNotice('Meeting updated.');
    await load();
  };

  const isHandler = ctx.profile.role !== 'agent';

  return (
    <div>
      <h1>Meetings</h1>
      {error && <p className="error">{error}</p>}
      {notice && <p>{notice}</p>}

      {ctx.profile.role === 'agent' && (
        <form className="card" onSubmit={request}>
          <h2 style={{ marginTop: 0 }}>Request a DO meeting</h2>
          <label>With</label>
          <select value={withMaster ? 'master' : 'do'}
            onChange={(e) => setWithMaster(e.target.value === 'master')}>
            <option value="do">My Development Officer</option>
            {masterDo && <option value="master">Master Admin</option>}
          </select>
          <label>Lead (optional)</label>
          <select value={leadId} onChange={(e) => setLeadId(e.target.value)}>
            <option value="">—</option>
            {leads.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.mobile})</option>)}
          </select>
          <label>Date & time</label>
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          <p><button type="submit" className="primary">Send request</button></p>
        </form>
      )}

      {meetings.length === 0 ? <div className="card">No meeting requests yet.</div> :
        meetings.map((m) => (
          <div key={m.id} className="card">
            <div className="row spread">
              <strong>{profileName(ctx.profiles, m.agent_id)} → {doName(ctx.dos, ctx.profiles, m.requested_do_id)}</strong>
              <span className="badge">{m.status}</span>
            </div>
            <div className="muted">
              Requested for {formatIST(m.requested_for)}
              {m.rescheduled_to ? <><br />Rescheduled to {formatIST(m.rescheduled_to)}</> : null}
              {m.decline_reason ? <><br />Decline reason: {m.decline_reason}</> : null}
              {m.outcome ? <><br />Outcome: {m.outcome} ({formatIST(m.completed_at)})</> : null}
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              {isHandler && (m.status === 'pending' || m.status === 'rescheduled') && <>
                <button type="button" className="primary" onClick={() => void act(m, 'accept')}>Accept</button>
                <button type="button" onClick={() => void act(m, 'reschedule')}>Reschedule</button>
                <button type="button" className="danger" onClick={() => void act(m, 'decline')}>Decline</button>
              </>}
              {isHandler && m.status === 'accepted' &&
                <button type="button" className="primary" onClick={() => void act(m, 'complete')}>Mark completed</button>}
              {!isHandler && m.status === 'pending' &&
                <button type="button" className="danger" onClick={() => void act(m, 'cancel')}>Cancel request</button>}
            </div>
          </div>
        ))}
    </div>
  );
}
