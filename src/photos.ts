// Pictures are too big for localStorage, so they are kept in IndexedDB. A small to-do list in
// localStorage says which ones still have to be uploaded to, or deleted from, the account.

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { currentAccount, newId } from './walks';

const BUCKET = 'photos';
const JOBS_KEY = 'pawprint.photo-jobs';
const QUALITY = 0.82;

interface Job {
  id: string;
  type: 'upload' | 'delete';
}

const keyFor = (account: string | null) => (account ? `${JOBS_KEY}.${account}` : JOBS_KEY);
const pathFor = (account: string, id: string) => `${account}/${id}.jpg`;

const drafts = new Map<string, Blob>(); // chosen in a form that hasn't been saved
const ready = new Map<string, string>(); // addresses of pictures that can be shown right away
const loading = new Map<string, Promise<string | null>>();

// ---------- On this device ----------

let opening: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('pawprint', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    opening = null; // so that the next try starts again
    throw error;
  });
  return opening;
}

async function store<T>(mode: IDBTransactionMode, use: (photos: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await database()).transaction('photos', mode);
  const request = use(transaction.objectStore('photos'));
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function readJobs(account: string | null): Job[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyFor(account)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((job) => typeof job?.id === 'string') : [];
  } catch {
    return [];
  }
}

function writeJobs(account: string | null, jobs: Job[]): void {
  if (jobs.length > 0) localStorage.setItem(keyFor(account), JSON.stringify(jobs));
  else localStorage.removeItem(keyFor(account));
}

function finishJob(account: string, done: Job): void {
  writeJobs(
    account,
    readJobs(account).filter((job) => job.id !== done.id || job.type !== done.type),
  );
}

/** How many photos are only on this device. */
export function waitingPhotos(account: string | null): number {
  return readJobs(account).filter((job) => job.type === 'upload').length;
}

// ---------- Choosing ----------

/** Part of a picture: a square, in the picture's own pixels. */
export interface Crop {
  x: number;
  y: number;
  size: number;
}

/** Opens a chosen file. Throws if the browser can't. Close it afterwards to free its memory. */
export async function openPicture(file: File): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
  } catch (error) {
    closePicture(image);
    throw error;
  }
  return image;
}

export function closePicture(image: HTMLImageElement): void {
  URL.revokeObjectURL(image.src);
}

/**
 * Makes a smaller copy of a picture, or of part of it. Drawing it again also leaves out
 * everything hidden in the file, such as where it was taken.
 */
async function shrink(image: HTMLImageElement, longest: number, crop?: Crop): Promise<Blob> {
  const { x, y } = crop ?? { x: 0, y: 0 };
  const width = crop?.size ?? image.naturalWidth;
  const height = crop?.size ?? image.naturalHeight;
  const scale = Math.min(1, longest / Math.max(width, height));

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas');
  context.fillStyle = '#fff'; // behind see-through pictures
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Empty picture'))), 'image/jpeg', QUALITY),
  );
}

function addDraft(blob: Blob): string {
  const id = newId();
  drafts.set(id, blob);
  ready.set(id, URL.createObjectURL(blob));
  return id;
}

/** Prepares a photo of a walk and returns its id. It is only kept once the form is saved. */
export async function draftPhoto(file: File): Promise<string> {
  const image = await openPicture(file);
  try {
    return addDraft(await shrink(image, 1280));
  } finally {
    closePicture(image);
  }
}

/** The same for the chosen part of a dog's photo. */
export async function draftDogPhoto(image: HTMLImageElement, crop: Crop): Promise<string> {
  return addDraft(await shrink(image, 512, crop));
}

function forget(id: string): void {
  drafts.delete(id);
  const address = ready.get(id);
  if (address) URL.revokeObjectURL(address);
  ready.delete(id);
}

/** Throws away new pictures from a form that was closed. Saved ones are left alone. */
export function discardDrafts(): void {
  [...drafts.keys()].forEach(forget);
}

/** Keeps the new pictures among these on this device, to be uploaded. */
export async function keepDrafts(ids: string[]): Promise<void> {
  const added = ids.filter((id) => drafts.has(id));
  if (added.length === 0) return;
  const account = currentAccount();
  for (const id of added) await store('readwrite', (photos) => photos.put(drafts.get(id)!, id));
  writeJobs(account, [...readJobs(account), ...added.map((id): Job => ({ id, type: 'upload' }))]);
  added.forEach((id) => drafts.delete(id));
}

/** Deletes saved pictures here, and later from the account. */
export function dropPhotos(ids: string[]): void {
  if (ids.length === 0) return;
  const account = currentAccount();
  const others = readJobs(account).filter((job) => !ids.includes(job.id));
  const deletions = account ? ids.map((id): Job => ({ id, type: 'delete' })) : [];
  writeJobs(account, [...others, ...deletions]);
  for (const id of ids) {
    forget(id);
    store('readwrite', (photos) => photos.delete(id)).catch((error) => console.warn('Could not delete a photo', error));
  }
}

// ---------- Showing ----------

async function find(id: string): Promise<string | null> {
  const account = currentAccount();
  try {
    let blob = (await store('readonly', (photos) => photos.get(id))) as Blob | undefined;
    if (!blob) {
      if (!supabase || !account) return null;
      const { data } = await supabase.storage.from(BUCKET).download(pathFor(account, id));
      // Don't keep it if they signed out while it was loading.
      if (!data || currentAccount() !== account) return null;
      blob = data;
      await store('readwrite', (photos) => photos.put(data, id)).catch(() => undefined); // still show it
    }
    if (currentAccount() !== account) return null;
    const address = URL.createObjectURL(blob);
    ready.set(id, address);
    return address;
  } catch (error) {
    console.warn('Could not load a photo', error);
    return null;
  }
}

/** The address of a picture, or null if it isn't here and can't be downloaded now. */
export async function photoAddress(id: string): Promise<string | null> {
  const known = ready.get(id);
  if (known) return known;
  const search = loading.get(id) ?? find(id).finally(() => loading.delete(id));
  loading.set(id, search);
  return search;
}

const waiting = new WeakMap<Element, () => void>();
const observer = new IntersectionObserver(
  (entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      waiting.get(target)?.();
    }
  },
  { rootMargin: '200px' },
);

/** Fills an element with a picture, which is only loaded when it is about to be seen. */
export function showPhoto(holder: HTMLElement, id: string): void {
  const image = document.createElement('img');
  image.alt = '';
  holder.append(image);
  const known = ready.get(id);
  if (known) {
    image.src = known;
    return;
  }
  waiting.set(holder, () => {
    void photoAddress(id).then((address) => {
      if (address) image.src = address;
    });
  });
  observer.observe(holder);
}

// ---------- The account ----------

/** Uploads and deletes what is on the to-do list. Throws if something has to wait. */
export async function syncPhotos(client: SupabaseClient, account: string): Promise<void> {
  const bucket = client.storage.from(BUCKET);
  for (const job of readJobs(account).filter(({ type }) => type === 'upload')) {
    const blob = (await store('readonly', (photos) => photos.get(job.id))) as Blob | undefined;
    if (blob) {
      const { error } = await bucket.upload(pathFor(account, job.id), blob, { contentType: 'image/jpeg' });
      // It is already there if the answer to an earlier upload got lost.
      const isThere = error && 'statusCode' in error && String(error.statusCode) === '409';
      if (error && !isThere) throw error;
    }
    finishJob(account, job);
  }

  const deletions = readJobs(account).filter(({ type }) => type === 'delete');
  if (deletions.length === 0) return;
  const { error } = await bucket.remove(deletions.map(({ id }) => pathFor(account, id)));
  if (error) throw error;
  deletions.forEach((job) => finishJob(account, job));
}

/** Moves photos added before signing in to the account. */
export function adoptLocalPhotos(account: string): void {
  const local = readJobs(null);
  if (local.length === 0) return;
  writeJobs(account, [...readJobs(account), ...local]);
  writeJobs(null, []);
}

/** Clears photos from this device at sign-out, except any that haven't been uploaded. */
export async function forgetPhotos(): Promise<void> {
  [...ready.keys()].forEach(forget);
  const keep = new Set(
    Object.keys(localStorage)
      .filter((key) => key.startsWith(JOBS_KEY))
      .flatMap((key) => readJobs(key === JOBS_KEY ? null : key.slice(JOBS_KEY.length + 1)))
      .map((job) => job.id),
  );
  try {
    const ids = (await store('readonly', (photos) => photos.getAllKeys())) as string[];
    for (const id of ids) if (!keep.has(id)) await store('readwrite', (photos) => photos.delete(id));
  } catch (error) {
    console.warn('Could not clear the photos', error);
  }
}
