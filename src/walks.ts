// Walks are always saved on this device first. With an account, sync.ts copies them to the database.

import type { Place } from './places';

export interface Walk {
  id: string;
  date: string; // YYYY-MM-DD
  time?: string | null; // HH:MM, missing on walks logged before start times were added
  minutes: number;
  note: string;
  place?: Place | null;
  dogs?: string[]; // ids, missing on walks logged before dogs were added
  photos?: string[]; // ids, at most 4
  createdAt: number;
  synced?: boolean; // the database has it
  deleted?: boolean; // hidden here, and still to be deleted from the database
}

const LOCAL_KEY = 'pawprint.walks';

let accountId: string | null = null;

const keyFor = (account: string | null) => (account ? `${LOCAL_KEY}.${account}` : LOCAL_KEY);

export function useAccount(id: string | null): void {
  accountId = id;
}

export function currentAccount(): string | null {
  return accountId;
}

// crypto.randomUUID only exists on https and localhost, so it fails on a phone opening a local address.
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

function toWalk(value: unknown): Walk | null {
  if (typeof value !== 'object' || value === null) return null;
  const walk = value as Record<string, unknown>;
  const valid =
    typeof walk.date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(walk.date) &&
    typeof walk.minutes === 'number' &&
    typeof walk.note === 'string';
  if (!valid) return null;
  // The first version used the time as the id.
  if (typeof walk.id === 'number') return { ...walk, id: newId(), createdAt: walk.id } as Walk;
  return typeof walk.id === 'string' && typeof walk.createdAt === 'number' ? (value as Walk) : null;
}

/** Everything stored, including deleted walks that the database doesn't know about yet. */
export function readStored(account: string | null): Walk[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyFor(account)) ?? '[]');
    if (!Array.isArray(saved)) return [];
    const walks = saved.map(toWalk).filter((walk) => walk !== null);
    // Save new ids straight away, so that a walk keeps the same one.
    if (saved.some((walk) => typeof walk?.id === 'number')) writeStored(account, walks);
    return walks;
  } catch {
    return [];
  }
}

/** Throws if the browser refuses to save, such as when storage is full or blocked. */
export function writeStored(account: string | null, walks: Walk[]): void {
  localStorage.setItem(keyFor(account), JSON.stringify(walks));
}

/** Walks to show, newest first. */
export function loadWalks(): Walk[] {
  return readStored(accountId)
    .filter((walk) => !walk.deleted)
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (b.time ?? '').localeCompare(a.time ?? '') ||
        b.createdAt - a.createdAt,
    );
}

export function addWalk(walk: Pick<Walk, 'date' | 'time' | 'minutes' | 'note' | 'place' | 'dogs' | 'photos'>): Walk {
  const added = { ...walk, id: newId(), createdAt: Date.now() };
  writeStored(accountId, [...readStored(accountId), added]);
  return added;
}

/** Saves changes to a walk, and marks it to be uploaded again. */
export function updateWalk(walk: Walk): void {
  const others = readStored(accountId).filter((other) => other.id !== walk.id);
  writeStored(accountId, [...others, { ...walk, synced: false }]);
}

export function removeWalk(id: string): void {
  const walks = readStored(accountId);
  writeStored(
    accountId,
    accountId
      ? walks.map((walk) => (walk.id === id ? { ...walk, deleted: true } : walk))
      : walks.filter((walk) => walk.id !== id),
  );
}

/** How many walks are only on this device. */
export function waitingCount(account: string | null): number {
  return readStored(account).filter((walk) => !walk.synced && !walk.deleted).length;
}

export function hasLocalWalks(): boolean {
  return readStored(null).length > 0;
}

/** Moves walks logged before signing in to the account. */
export function adoptLocalWalks(account: string): void {
  const local = readStored(null);
  if (local.length === 0) return;
  const stored = readStored(account);
  const known = new Set(stored.map((walk) => walk.id));
  writeStored(account, [...stored, ...local.filter((walk) => !known.has(walk.id))]);
  localStorage.removeItem(LOCAL_KEY);
}

/** Clears an account's copy from this device, unless it holds changes that haven't been uploaded. */
export function forgetAccount(account: string): void {
  if (readStored(account).every((walk) => walk.synced && !walk.deleted)) {
    localStorage.removeItem(keyFor(account));
  }
}
