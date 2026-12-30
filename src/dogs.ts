// Dogs are kept like walks: on this device first, then copied to the account by sync.ts.

import { currentAccount, newId } from './walks';

export interface Dog {
  id: string;
  name: string;
  breed: string;
  birthday: string | null; // YYYY-MM-DD
  photo?: string | null; // id
  gone?: boolean; // deleted, but kept so that past walks still show the name
  createdAt: number;
  synced?: boolean; // the database has it
}

const LOCAL_KEY = 'pawprint.dogs';

const keyFor = (account: string | null) => (account ? `${LOCAL_KEY}.${account}` : LOCAL_KEY);

function isDog(value: unknown): value is Dog {
  if (typeof value !== 'object' || value === null) return false;
  const dog = value as Record<string, unknown>;
  return typeof dog.id === 'string' && typeof dog.name === 'string' && typeof dog.createdAt === 'number';
}

export function readDogs(account: string | null): Dog[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyFor(account)) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isDog) : [];
  } catch {
    return [];
  }
}

/** Throws if the browser refuses to save, such as when storage is full or blocked. */
export function writeDogs(account: string | null, dogs: Dog[]): void {
  localStorage.setItem(keyFor(account), JSON.stringify(dogs));
}

/** Every dog, oldest first, including deleted ones. */
export function allDogs(): Dog[] {
  return readDogs(currentAccount()).sort((a, b) => a.createdAt - b.createdAt);
}

export function loadDogs(): Dog[] {
  return allDogs().filter((dog) => !dog.gone);
}

/** Adds a dog, or saves changes to one, and marks it to be uploaded. */
export function saveDog(dog: Pick<Dog, 'name' | 'breed' | 'birthday'> & Partial<Dog>): Dog {
  const saved: Dog = { id: newId(), createdAt: Date.now(), ...dog, synced: false };
  const others = readDogs(currentAccount()).filter((other) => other.id !== saved.id);
  writeDogs(currentAccount(), [...others, saved]);
  return saved;
}

export function waitingDogs(account: string | null): number {
  return readDogs(account).filter((dog) => !dog.synced).length;
}

/** Moves dogs added before signing in to the account. */
export function adoptLocalDogs(account: string): void {
  const local = readDogs(null);
  if (local.length === 0) return;
  const stored = readDogs(account);
  const known = new Set(stored.map((dog) => dog.id));
  writeDogs(account, [...stored, ...local.filter((dog) => !known.has(dog.id))]);
  localStorage.removeItem(LOCAL_KEY);
}

/** Clears an account's dogs from this device, unless some haven't been uploaded. */
export function forgetDogs(account: string): void {
  if (waitingDogs(account) === 0) localStorage.removeItem(keyFor(account));
}

/** "Biscuit, Juno and Maple" */
export function dogNames(dogs: Dog[]): string {
  const names = dogs.map((dog) => dog.name);
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
