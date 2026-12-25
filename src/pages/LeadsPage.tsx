import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { IconAlert, IconCheckCircle, IconDownload, IconPlus, IconX } from '../components/Icons';
import { doName, fetchLeads, profileName } from '../lib/api';
import { downloadCsv } from '../lib/csv';
import { inr, normalizeMobile } from '../lib/format';
import { formatDateIST, istMonthStart } from '../lib/ist';
import { listQueued, queueLead, removeQueued, syncQueue, type QueuedLead } from '../lib/offlineQueue';
import { supabase } from '../lib/supabaseClient';
import type { AppContext, Lead, LeadPreset, Page } from '../types';

interface Props { ctx: AppContext; preset?: LeadPreset; go: (p: Page) => void }

function stageBadgeClass(l: Lead): string {
  if (l.is_stale) return 'badge stale';
  if (l.stage_category === 'won') return 'badge won';
  if (l.stage_category === 'lost') return 'badge lost';
  return 'badge';
}

export default function LeadsPage({ ctx, preset, go }: Props) {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [queued, setQueued] = useState<QueuedLead[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showForm, setShowForm] = useState(false);
  // filters
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [fDo, setFDo] = useState(''); const [fAgent, setFAgent] = useState(preset?.agentId ?? '');
  const [fStage, setFStage] = useState(''); const [fProduct, setFProduct] = useState('');
  const [fSource, setFSource] = useState(''); const [fArea, setFArea] = useState('');
  const [staleOnly, setStaleOnly] = useState(Boolean(preset?.staleOnly));

  const load = useCallback(async () => {
    try {
      setLeads(await fetchLeads());
      setQueued(await listQueued().catch(() => []));
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load leads.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => leads.filter((l) => {
    if (preset?.month) {
      const ts = preset.metric === 'policies' ? l.issued_at : l.created_at;
      if (!ts || istMonthStart(new Date(ts)) !== preset.month) return false;
      if (preset.metric === 'policies' && l.stage_category !== 'won') return false;
    }
    if (staleOnly && !l.is_stale) return false;
    if (fDo && l.development_officer_id !== fDo) return false;
    if (fAgent && l.agent_id !== fAgent) return false;
    if (fStage && l.stage_id !== fStage) return false;
    if (fProduct && l.product_interest_id !== fProduct) return false;
    if (fSource && l.source_id !== fSource) return false;
    if (fArea && !(l.area ?? '').toLowerCase().includes(fArea.toLowerCase())) return false;
    if (from && l.created_at.slice(0, 10) < from) return false;
    if (to && l.created_at.slice(0, 10) > to) return false;
    return true;
  }), [leads, preset, staleOnly, fDo, fAgent, fStage, fProduct, fSource, fArea, from, to]);

  const exportCsv = () => downloadCsv('leads.csv',
    ['Name', 'Mobile', 'Area', 'Occupation', 'Stage', 'Agent', 'DO', 'Source', 'Product',
     'Expected premium', 'Actual premium', 'Next follow-up', 'Stale', 'Created'],
    filtered.map((l) => [
      l.name, l.mobile, l.area, l.occupation, l.stage_name,
      profileName(ctx.profiles, l.agent_id), doName(ctx.dos, ctx.profiles, l.development_officer_id),
      ctx.sources.find((s) => s.id === l.source_id)?.name ?? '',
      ctx.products.find((p) => p.id === l.product_interest_id)?.name ?? '',
      l.expected_annual_premium, l.actual_annual_premium, l.next_follow_up_date,
      l.is_stale ? 'yes' : 'no', l.created_at,
    ]));

  const sync = async () => {
    const r = await syncQueue();
    setNotice(r.synced ? `Synced ${r.synced} offline lead(s).` : 'Nothing synced yet.');
    await load();
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-header-copy">
          <div className="page-title-row">
            <h1>{preset?.label ?? 'Leads'}</h1>
            <span className="count-pill">{filtered.length}</span>
          </div>
          <p className="page-subtitle">Filter, review and export your leads.</p>
        </div>
        <div className="row">
          <button type="button" onClick={exportCsv} disabled={filtered.length === 0}>
            <IconDownload size={16} />
            Export CSV
          </button>
          {ctx.profile.role === 'agent' && (
            <button type="button" className="primary" onClick={() => setShowForm(!showForm)}>
              {showForm ? <><IconX size={16} /> Close</> : <><IconPlus size={16} /> Add lead</>}
            </button>
          )}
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

      {queued.length > 0 && (
        <div className="banner banner-stack">
          <div className="row spread">
            <strong className="row"><IconAlert size={17} /> {queued.length} unsynced lead(s) on this phone.</strong>
            <button type="button" onClick={() => void sync()}>Sync now</button>
          </div>
          {queued.map((q) => (
            <div key={q.idempotency_key} className="banner-item">
              <span>
                {String(q.payload.name ?? 'Lead')} — {String(q.payload.mobile ?? '')}
                {q.status === 'conflict' && <span className="error"> · {q.error}</span>}
              </span>
              {q.status === 'conflict' && (
                <button type="button" className="danger" onClick={async () => {
                  await removeQueued(q.idempotency_key); await load();
                }}>Discard</button>
              )}
            </div>
          ))}
        </div>
      )}

      {showForm && <LeadForm ctx={ctx} onDone={async (msg) => {
        setShowForm(false); setNotice(msg); await load();
      }} />}

      <div className="card">
        <div className="filters">
          <div>
            <label htmlFor="f-from">From date</label>
            <input id="f-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label htmlFor="f-to">To date</label>
            <input id="f-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          {ctx.profile.role === 'master_admin' && (
            <div>
              <label htmlFor="f-do">DO</label>
              <select id="f-do" value={fDo} onChange={(e) => setFDo(e.target.value)}>
                <option value="">All DOs</option>
                {ctx.dos.map((d) => <option key={d.id} value={d.id}>{doName(ctx.dos, ctx.profiles, d.id)}</option>)}
              </select>
            </div>
          )}
          {ctx.profile.role !== 'agent' && (
            <div>
              <label htmlFor="f-agent">Agent</label>
              <select id="f-agent" value={fAgent} onChange={(e) => setFAgent(e.target.value)}>
                <option value="">All agents</option>
                {ctx.profiles.filter((p) => p.role === 'agent').map((p) =>
                  <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="f-stage">Stage</label>
            <select id="f-stage" value={fStage} onChange={(e) => setFStage(e.target.value)}>
              <option value="">All stages</option>
              {ctx.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="f-product">Product</label>
            <select id="f-product" value={fProduct} onChange={(e) => setFProduct(e.target.value)}>
              <option value="">All products</option>
              {ctx.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="f-source">Source</label>
            <select id="f-source" value={fSource} onChange={(e) => setFSource(e.target.value)}>
              <option value="">All sources</option>
              {ctx.sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="f-area">Area</label>
            <input id="f-area" value={fArea} onChange={(e) => setFArea(e.target.value)} placeholder="Search area" />
          </div>
          <div>
            <label htmlFor="f-stale">Filter</label>
            <label className="checkbox-field" htmlFor="f-stale" style={{ margin: 0 }}>
              <input id="f-stale" type="checkbox" checked={staleOnly} onChange={(e) => setStaleOnly(e.target.checked)} />
              <span>Stale only</span>
            </label>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <div className="empty-state">No leads match. Nothing here yet.</div>
        </div>
      ) : (
        filtered.map((l) => (
          <div key={l.id} className="lead-card">
            <div className="row spread">
              <button
                type="button"
                className="link-btn"
                style={{ fontSize: '0.98rem' }}
                onClick={() => go({ name: 'lead-detail', leadId: l.id })}
              >
                {l.name}
              </button>
              <span className={stageBadgeClass(l)}>
                {l.stage_name}{l.is_stale ? ' · stale' : ''}
              </span>
            </div>
            <div className="lead-meta">
              <span><strong>{l.mobile}</strong></span>
              {l.area && <span>Area: <strong>{l.area}</strong></span>}
              <span>Agent: <strong>{profileName(ctx.profiles, l.agent_id)}</strong></span>
              {l.expected_annual_premium ? <span>Expected: <strong>{inr(l.expected_annual_premium)}</strong></span> : null}
              {l.actual_annual_premium ? <span>Actual: <strong>{inr(l.actual_annual_premium)}</strong></span> : null}
              {l.next_follow_up_date ? <span>Follow-up: <strong>{formatDateIST(l.next_follow_up_date)}</strong></span> : null}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export function LeadForm({ ctx, onDone }: { ctx: AppContext; onDone: (msg: string) => void }) {
  const firstStage = ctx.stages.find((s) => s.is_active && s.category === 'open') ?? ctx.stages[0];
  const [form, setForm] = useState({
    name: '', mobile: '', area: '', occupation: '', source_id: '', product_interest_id: '',
    expected: '', notes: '', followUp: '', stage_id: firstStage?.id ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setForm({ ...form, [k]: v });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = 'Name is required.';
    const mobile = normalizeMobile(form.mobile);
    if (!mobile) errs.mobile = 'Enter a valid 10-digit Indian mobile number.';
    setErrors(errs);
    if (Object.keys(errs).length || !mobile) return;
    setBusy(true);
    try {
      // Duplicate pre-check: boolean only, no other agent's details (TC13).
      if (navigator.onLine) {
        const { data: dup } = await supabase.rpc('check_duplicate_mobile', { p_mobile: mobile });
        if (dup === true) {
          setErrors({ mobile: 'This mobile number already exists in your team.' });
          return;
        }
      }
      const payload: Record<string, unknown> = {
        name: form.name.trim(), mobile,
        area: form.area.trim() || null, occupation: form.occupation.trim() || null,
        source_id: form.source_id || null, product_interest_id: form.product_interest_id || null,
        expected_annual_premium: form.expected ? Number(form.expected) : null,
        notes: form.notes.trim() || null, next_follow_up_date: form.followUp || null,
        stage_id: form.stage_id,
      };
      const idempotency_key = crypto.randomUUID();
      if (!navigator.onLine) {
        await queueLead({
          idempotency_key, agent_id: ctx.profile.id, payload,
          status: 'pending', queued_at: new Date().toISOString(),
        });
        onDone('Saved on this phone. It will sync when you are back online.');
        return;
      }
      const { error } = await supabase.from('leads')
        .insert({ ...payload, agent_id: ctx.profile.id, idempotency_key });
      if (error) {
        if (error.code === '23505') {
          setErrors({ mobile: 'This mobile number already exists in your team.' });
          return;
        }
        // Network failure mid-save: queue it instead of losing it.
        await queueLead({
          idempotency_key, agent_id: ctx.profile.id, payload,
          status: 'pending', queued_at: new Date().toISOString(),
        });
        onDone('Could not reach the server — saved on this phone and will sync later.');
        return;
      }
      onDone('Lead saved.');
    } finally { setBusy(false); }
  };

  return (
    <form className="card" onSubmit={submit}>
      <div className="card-header">
        <div>
          <h2>New lead</h2>
          <p className="card-subtitle">Enter lead details below. Offline leads sync automatically.</p>
        </div>
      </div>
      <div className="form-grid">
        <div>
          <label htmlFor="nl-name">Name *</label>
          <input id="nl-name" value={form.name} onChange={(e) => set('name', e.target.value)} />
          {errors.name && <p className="error">{errors.name}</p>}
        </div>
        <div>
          <label htmlFor="nl-mobile">Mobile *</label>
          <input
            id="nl-mobile"
            inputMode="tel"
            value={form.mobile}
            onChange={(e) => set('mobile', e.target.value)}
            placeholder="10-digit mobile"
          />
          {errors.mobile && <p className="error">{errors.mobile}</p>}
        </div>
        <div>
          <label htmlFor="nl-area">Area</label>
          <input id="nl-area" value={form.area} onChange={(e) => set('area', e.target.value)} />
        </div>
        <div>
          <label htmlFor="nl-occ">Occupation</label>
          <input id="nl-occ" value={form.occupation} onChange={(e) => set('occupation', e.target.value)} />
        </div>
        <div>
          <label htmlFor="nl-source">Source</label>
          <select id="nl-source" value={form.source_id} onChange={(e) => set('source_id', e.target.value)}>
            <option value="">—</option>
            {ctx.sources.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="nl-product">Product interest</label>
          <select id="nl-product" value={form.product_interest_id} onChange={(e) => set('product_interest_id', e.target.value)}>
            <option value="">—</option>
            {ctx.products.filter((p) => p.is_active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="nl-exp">Expected annual premium (₹)</label>
          <input
            id="nl-exp"
            inputMode="numeric"
            type="number"
            min="0"
            value={form.expected}
            onChange={(e) => set('expected', e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="nl-stage">Stage</label>
          <select id="nl-stage" value={form.stage_id} onChange={(e) => set('stage_id', e.target.value)}>
            {ctx.stages.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="nl-fu">Next follow-up</label>
          <input id="nl-fu" type="date" value={form.followUp} onChange={(e) => set('followUp', e.target.value)} />
        </div>
        <div className="span-2">
          <label htmlFor="nl-notes">Notes</label>
          <textarea id="nl-notes" rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
        </div>
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save lead'}</button>
      </div>
    </form>
  );
}
