import { supabase } from './supabaseClient';

// Offline queue for NEW leads (bonus, TC25-TC27). Hand-written IndexedDB
// wrapper, no extra dependency. Each queued lead carries a client-generated
// idempotency_key; the unique index on (agent_id, idempotency_key) makes a
// retried sync insert exactly once. A duplicate-mobile conflict is kept in
// the queue with status 'conflict' and surfaced to the agent, never dropped.
// The queue lives in IndexedDB, so service-worker updates cannot lose it.

export interface QueuedLead {
  idempotency_key: string;
  agent_id: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'conflict';
  error?: string;
  queued_at: string;
}

const DB_NAME = 'leadtrack';
const STORE = 'lead_queue';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'idempotency_key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const queueLead = (item: QueuedLead): Promise<unknown> =>
  tx('readwrite', (s) => s.put(item));

export const listQueued = (): Promise<QueuedLead[]> =>
  tx('readonly', (s) => s.getAll() as IDBRequest<QueuedLead[]>);

export const removeQueued = (key: string): Promise<unknown> =>
  tx('readwrite', (s) => s.delete(key));

export async function pendingCount(): Promise<number> {
  try {
    return (await listQueued()).length;
  } catch {
    return 0;
  }
}

/** Clear all cached lead data on logout for shared phones (TC26). */
export async function clearLocalLeadData(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const t = db.transaction(STORE, 'readwrite');
      t.objectStore(STORE).clear();
      t.oncomplete = () => resolve();
      t.onerror = () => resolve();
    });
  } catch { /* nothing cached */ }
  try {
    localStorage.removeItem('leadtrack.cachedLeads');
    sessionStorage.clear();
  } catch { /* ignore */ }
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHES' });
  }
}

export interface SyncResult { synced: number; conflicts: QueuedLead[] }

/** Push pending leads to Supabase. Safe to call repeatedly / on reconnect. */
export async function syncQueue(): Promise<SyncResult> {
  const items = await listQueued().catch(() => [] as QueuedLead[]);
  let synced = 0;
  const conflicts: QueuedLead[] = [];
  for (const item of items) {
    if (item.status === 'conflict') { conflicts.push(item); continue; }
    const { error } = await supabase.from('leads').insert({
      ...item.payload,
      agent_id: item.agent_id,
      idempotency_key: item.idempotency_key,
    });
    if (!error) {
      await removeQueued(item.idempotency_key);
      synced += 1;
    } else if (error.code === '23505' && /idempotency/.test(error.message)) {
      // Already synced by an earlier attempt: exactly once achieved.
      await removeQueued(item.idempotency_key);
      synced += 1;
    } else if (error.code === '23505') {
      // Duplicate mobile in the DO's team: surface it, do not drop (TC25).
      const conflict: QueuedLead = {
        ...item, status: 'conflict',
        error: 'This mobile number already exists in your team. Edit or discard this lead.',
      };
      await queueLead(conflict);
      conflicts.push(conflict);
    }
    // Other errors (still offline etc.): leave pending for the next reconnect.
  }
  return { synced, conflicts };
}
