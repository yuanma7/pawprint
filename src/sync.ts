import { supabase } from './supabase';
import { currentAccount, readStored, waitingCount, writeStored, type Walk } from './walks';

const PAGE_SIZE = 500;
const RETRY_MS = 30_000;

interface WalkRow {
  id: string;
  date: string;
  start_time: string | null; // HH:MM:SS
  minutes: number;
  note: string;
  created_at: string;
}

let onChange: () => void = () => {};
let current: Promise<void> | null = null;
let again = false;
let failed = false;
let retryTimer: number | undefined;

export function onSync(listener: () => void): void {
  onChange = listener;
}

/** True when a walk couldn't be uploaded and is only on this device for now. */
export function isWaiting(): boolean {
  return failed && waitingCount(currentAccount()) > 0;
}

async function fetchAll(client: NonNullable<typeof supabase>): Promise<WalkRow[]> {
  const rows: WalkRow[] = [];
  for (;;) {
    const { data, error } = await client
      .from('walks')
      .select('id, date, start_time, minutes, note, created_at')
      .retry(false) // the library's own retries would hide a lost signal for several seconds
      .order('id')
      .range(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

async function syncOnce(account: string): Promise<void> {
  if (!supabase) return;
  if (!navigator.onLine) throw new Error('offline');

  const { data, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (data.session?.user.id !== account) throw new Error('Not signed in to this account');

  const stored = readStored(account);
  const deletedIds = new Set(stored.filter((walk) => walk.deleted).map((walk) => walk.id));
  const added = stored.filter((walk) => !walk.synced && !walk.deleted);
  const addedIds = new Set(added.map((walk) => walk.id));

  if (deletedIds.size > 0) {
    const { error } = await supabase.from('walks').delete().in('id', [...deletedIds]);
    if (error) throw error;
  }
  if (added.length > 0) {
    const { error } = await supabase.from('walks').upsert(
      added.map(({ id, date, time, minutes, note, createdAt }) => ({
        id,
        date,
        start_time: time ?? null,
        minutes,
        note,
        created_at: new Date(createdAt).toISOString(),
      })),
    );
    if (error) throw error;
  }
  const rows = await fetchAll(supabase);
  if (currentAccount() !== account) return;

  // Read again, as walks may have been added or deleted here during the requests above.
  const pending = readStored(account).filter((walk) =>
    walk.deleted ? !deletedIds.has(walk.id) : !walk.synced && !addedIds.has(walk.id),
  );
  const pendingIds = new Set(pending.map((walk) => walk.id));
  const fromDatabase: Walk[] = rows
    .filter((row) => !pendingIds.has(row.id))
    .map(({ created_at, start_time, ...row }) => ({
      ...row,
      time: start_time?.slice(0, 5) ?? null,
      createdAt: Date.parse(created_at),
      synced: true,
    }));
  writeStored(account, [...pending, ...fromDatabase]);
}

async function run(): Promise<void> {
  clearTimeout(retryTimer);
  do {
    again = false;
    const account = currentAccount();
    if (!account) return;
    try {
      // One tab at a time, so that two tabs don't overwrite each other's changes.
      if (navigator.locks) await navigator.locks.request('pawprint-sync', () => syncOnce(account));
      else await syncOnce(account);
      failed = false;
    } catch (error) {
      failed = true;
      if (navigator.onLine) {
        console.warn('Could not sync walks, will try again', error);
        retryTimer = window.setTimeout(sync, RETRY_MS);
      }
    }
    onChange();
  } while (again && !failed);
}

/** Uploads changes and fetches walks from other devices. Safe to call at any time. */
export function sync(): Promise<void> {
  if (!supabase || !currentAccount()) return Promise.resolve();
  if (current) {
    again = true;
    return current;
  }
  current = run().finally(() => {
    current = null;
  });
  return current;
}

window.addEventListener('online', () => void sync());
