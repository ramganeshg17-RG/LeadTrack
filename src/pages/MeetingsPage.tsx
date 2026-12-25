import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { IconAlert, IconCalendar, IconCheckCircle } from '../components/Icons';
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
      <div className="page-header">
        <div className="page-header-copy">
          <div className="page-title-row">
            <h1>Meetings</h1>
            <span className="count-pill">{meetings.length}</span>
          </div>
          <p className="page-subtitle">Schedule, track and update Development Officer meetings.</p>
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

      {ctx.profile.role === 'agent' && (
        <form className="card" onSubmit={request}>
          <div className="card-header">
            <div>
              <h2>Request a DO meeting</h2>
              <p className="card-subtitle">Choose who to meet, an optional lead, and a preferred time.</p>
            </div>
          </div>
          <div className="form-grid">
            <div>
              <label htmlFor="m-with">With</label>
              <select
                id="m-with"
                value={withMaster ? 'master' : 'do'}
                onChange={(e) => setWithMaster(e.target.value === 'master')}
              >
                <option value="do">My Development Officer</option>
                {masterDo && <option value="master">Master Admin</option>}
              </select>
            </div>
            <div>
              <label htmlFor="m-when">Date &amp; time</label>
              <input id="m-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </div>
            <div className="span-2">
              <label htmlFor="m-lead">Lead (optional)</label>
              <select id="m-lead" value={leadId} onChange={(e) => setLeadId(e.target.value)}>
                <option value="">—</option>
                {leads.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.mobile})</option>)}
              </select>
            </div>
          </div>
          <div className="row" style={{ marginTop: 16 }}>
            <button type="submit" className="primary">
              <IconCalendar size={16} /> Send request
            </button>
          </div>
        </form>
      )}

      {meetings.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon"><IconCalendar size={20} /></div>
            <div>No meeting requests yet.</div>
          </div>
        </div>
      ) : (
        meetings.map((m) => (
          <div key={m.id} className="lead-card">
            <div className="row spread">
              <strong style={{ color: 'var(--text)' }}>
                {profileName(ctx.profiles, m.agent_id)} → {doName(ctx.dos, ctx.profiles, m.requested_do_id)}
              </strong>
              <span className={`badge ${m.status}`}>{m.status}</span>
            </div>
            <div className="lead-meta" style={{ flexDirection: 'column', gap: 4 }}>
              <span>Requested for <strong>{formatIST(m.requested_for)}</strong></span>
              {m.rescheduled_to ? <span>Rescheduled to <strong>{formatIST(m.rescheduled_to)}</strong></span> : null}
              {m.decline_reason ? <span>Decline reason: <strong>{m.decline_reason}</strong></span> : null}
              {m.outcome ? <span>Outcome: <strong>{m.outcome}</strong> ({formatIST(m.completed_at)})</span> : null}
            </div>
            {(isHandler && (m.status === 'pending' || m.status === 'rescheduled' || m.status === 'accepted'))
              || (!isHandler && m.status === 'pending') ? (
              <div className="row" style={{ marginTop: 12 }}>
                {isHandler && (m.status === 'pending' || m.status === 'rescheduled') && (
                  <>
                    <button type="button" className="primary" onClick={() => void act(m, 'accept')}>Accept</button>
                    <button type="button" onClick={() => void act(m, 'reschedule')}>Reschedule</button>
                    <button type="button" className="danger" onClick={() => void act(m, 'decline')}>Decline</button>
                  </>
                )}
                {isHandler && m.status === 'accepted' && (
                  <button type="button" className="primary" onClick={() => void act(m, 'complete')}>
                    Mark completed
                  </button>
                )}
                {!isHandler && m.status === 'pending' && (
                  <button type="button" className="danger" onClick={() => void act(m, 'cancel')}>
                    Cancel request
                  </button>
                )}
              </div>
            ) : null}
          </div>
        ))
      )}
    </div>
  );
}
