import { readDogs, waitingDogs, writeDogs, type Dog } from './dogs';
import { dropPhotos, syncPhotos, waitingPhotos } from './photos';
import { fillGaps, readPlaces, waitingPlaces, writePlaces, type Answers, type Details, type Exception, type Kind } from './place-details';
import { writeShares } from './shares';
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
  place_name: string | null;
  place_address: string | null;
  place_id: string | null;
  place_lat: number | null;
  place_lng: number | null;
  dog_ids: string[];
  photo_ids: string[];
  created_at: string;
}

interface DogRow {
  id: string;
  name: string;
  breed: string;
  birthday: string | null;
  photo_id: string | null;
  gone: boolean;
  created_at: string;
}

const COLUMNS =
  'id, date, start_time, minutes, note, place_name, place_address, place_id, place_lat, place_lng, dog_ids, photo_ids, created_at';
const DOG_COLUMNS = 'id, name, breed, birthday, photo_id, gone, created_at';

function toRow(walk: Walk): WalkRow {
  return {
    id: walk.id,
    date: walk.date,
    start_time: walk.time ?? null,
    minutes: walk.minutes,
    note: walk.note,
    place_name: walk.place?.name ?? null,
    place_address: walk.place?.address ?? null,
    place_id: walk.place?.id ?? null,
    place_lat: walk.place?.lat ?? null,
    place_lng: walk.place?.lng ?? null,
    dog_ids: walk.dogs ?? [],
    photo_ids: walk.photos ?? [],
    created_at: new Date(walk.createdAt).toISOString(),
  };
}

function fromRow(row: WalkRow): Walk {
  return {
    id: row.id,
    date: row.date,
    time: row.start_time?.slice(0, 5) ?? null,
    minutes: row.minutes,
    note: row.note,
    place: row.place_name
      ? {
          name: row.place_name,
          address: row.place_address ?? undefined,
          id: row.place_id ?? undefined,
          lat: row.place_lat ?? undefined,
          lng: row.place_lng ?? undefined,
        }
      : null,
    dogs: row.dog_ids ?? [],
    photos: row.photo_ids ?? [],
    createdAt: Date.parse(row.created_at),
    synced: true,
  };
}

const toDogRow = (dog: Dog): DogRow => ({
  id: dog.id,
  name: dog.name,
  breed: dog.breed,
  birthday: dog.birthday,
  photo_id: dog.photo ?? null,
  gone: dog.gone ?? false,
  created_at: new Date(dog.createdAt).toISOString(),
});

const fromDogRow = ({ created_at, photo_id, ...row }: DogRow): Dog => ({
  ...row,
  photo: photo_id,
  createdAt: Date.parse(created_at),
  synced: true,
});

/** The answers about a place, as the database keeps them. */
export interface AnswerColumns {
  off_leash: string | null;
  off_leash_except: string[];
  off_leash_times: string;
  fenced: string | null;
  swimming: string | null;
  water: string | null;
  shade: string | null;
  lights: string | null;
  dogs_allowed?: string | null;
}

interface PlaceRow extends AnswerColumns {
  place_key: string;
  name: string;
  address: string | null;
  geo_id: string | null;
  lat: number | null;
  lng: number | null;
  kind: string | null;
  note: string;
  photo_ids: string[];
  share_asked: boolean;
  updated_at: string;
}

const PLACE_COLUMNS =
  'place_key, name, address, geo_id, lat, lng, kind, off_leash, off_leash_except, off_leash_times, fenced, swimming, water, shade, lights, dogs_allowed, note, photo_ids, share_asked, updated_at';

const toPlaceRow = ({ key, place, kind, answers, ...details }: Details): PlaceRow => ({
  place_key: key,
  // The database refuses longer ones, and a refused place would hold up everything after it.
  name: place.name.slice(0, 200),
  address: place.address?.slice(0, 400) ?? null,
  geo_id: place.id ?? null,
  lat: place.lat ?? null,
  lng: place.lng ?? null,
  kind,
  off_leash: answers.offLeash ?? null,
  off_leash_except: details.except,
  off_leash_times: details.times,
  fenced: answers.fenced ?? null,
  swimming: answers.swimming ?? null,
  water: answers.water ?? null,
  shade: answers.shade ?? null,
  lights: answers.lights ?? null,
  dogs_allowed: answers.dogs ?? null,
  note: details.note,
  photo_ids: details.photos,
  share_asked: details.shareAsked ?? false,
  updated_at: new Date(details.updatedAt).toISOString(),
});

export function answersFrom(row: AnswerColumns): Pick<Details, 'answers' | 'except' | 'times'> {
  const answers = {
    offLeash: row.off_leash,
    fenced: row.fenced,
    swimming: row.swimming,
    water: row.water,
    shade: row.shade,
    lights: row.lights,
    dogs: row.dogs_allowed ?? null,
  };
  return {
    answers: Object.fromEntries(Object.entries(answers).filter(([, answer]) => answer !== null)) as Answers,
    except: row.off_leash_except as Exception[],
    times: row.off_leash_times,
  };
}

function fromPlaceRow(row: PlaceRow): Details {
  return {
    key: row.place_key,
    place: {
      name: row.name,
      address: row.address ?? undefined,
      id: row.geo_id ?? undefined,
      lat: row.lat ?? undefined,
      lng: row.lng ?? undefined,
    },
    kind: row.kind as Kind | null,
    ...answersFrom(row),
    note: row.note,
    photos: row.photo_ids,
    shareAsked: row.share_asked,
    updatedAt: Date.parse(row.updated_at),
    synced: true,
  };
}

let onChange: () => void = () => {};
let current: Promise<void> | null = null;
let again = false;
let failed = false;
let retryTimer: number | undefined;
let onArrival: () => void = () => {};
let arrived = false; // the account's walks and dogs have been fetched since signing in

export function onSync(listener: () => void): void {
  onChange = listener;
}

/** Runs once after opening the app or signing in, when everything in the account has been fetched. */
export function onFirstSync(listener: () => void): void {
  onArrival = listener;
}

export function forgetSync(): void {
  arrived = false;
}

/** True when a walk, dog or photo couldn't be uploaded and is only on this device for now. */
export function isWaiting(): boolean {
  const account = currentAccount();
  if (!failed || account === null) return false; // a guest's are never uploaded
  return waitingCount(account) + waitingDogs(account) + waitingPlaces(account) + waitingPhotos(account) > 0;
}

type Client = NonNullable<typeof supabase>;

async function fetchAll<Row>(client: Client, table: string, columns: string, order = 'id'): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const { data, error } = await client
      .from(table)
      .select(columns)
      .retry(false) // the library's own retries would hide a lost signal for several seconds
      .order(order)
      .range(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data as Row[]));
    if (data.length < PAGE_SIZE) return rows;
  }
}

async function syncDogs(client: Client, account: string): Promise<void> {
  const changed = readDogs(account).filter((dog) => !dog.synced);
  const sent = new Map(changed.map((dog) => [dog.id, JSON.stringify(dog)]));
  if (changed.length > 0) {
    const { error } = await client.from('dogs').upsert(changed.map(toDogRow));
    if (error) throw error;
  }
  const rows = await fetchAll<DogRow>(client, 'dogs', DOG_COLUMNS);
  if (currentAccount() !== account) return;

  // Keep dogs added or edited here during the requests above.
  const pending = readDogs(account).filter((dog) => !dog.synced && sent.get(dog.id) !== JSON.stringify(dog));
  const pendingIds = new Set(pending.map((dog) => dog.id));
  writeDogs(account, [...pending, ...rows.filter((row) => !pendingIds.has(row.id)).map(fromDogRow)]);
}

async function syncPlaces(client: Client, account: string): Promise<void> {
  // A guest may have described a place that their account already knows, so compare them first.
  if (readPlaces(account).some((details) => details.adopted)) {
    const rows = await fetchAll<PlaceRow>(client, 'places', PLACE_COLUMNS, 'place_key');
    if (currentAccount() !== account) return;
    const known = new Map(rows.map((row) => [row.place_key, fromPlaceRow(row)]));
    const compared = readPlaces(account).map(({ adopted, ...details }) => {
      const other = known.get(details.key);
      return adopted && other ? fillGaps(other, details) : details;
    });
    const kept = new Set(compared.flatMap(({ photos }) => photos));
    const unused = readPlaces(account).flatMap(({ photos }) => photos.filter((id) => !kept.has(id)));
    writePlaces(account, compared);
    dropPhotos(unused, 'place');
  }

  const changed = readPlaces(account).filter((details) => !details.synced);
  const sent = new Map(changed.map((details) => [details.key, JSON.stringify(details)]));
  if (changed.length > 0) {
    const { error } = await client.from('places').upsert(changed.map(toPlaceRow));
    if (error) throw error;
  }
  const rows = await fetchAll<PlaceRow>(client, 'places', PLACE_COLUMNS, 'place_key');
  if (currentAccount() !== account) return;

  // Keep details changed here during the requests above.
  const pending = readPlaces(account).filter(
    (details) => !details.synced && sent.get(details.key) !== JSON.stringify(details),
  );
  const pendingKeys = new Set(pending.map((details) => details.key));
  writePlaces(account, [...pending, ...rows.filter((row) => !pendingKeys.has(row.place_key)).map(fromPlaceRow)]);
}

/** Sharing is done on the spot by share-sheet.ts, so this only fetches. */
async function fetchShares(client: Client, account: string): Promise<void> {
  const rows = await fetchAll<{ place_key: string; with_name: boolean }>(client, 'shares', 'place_key, with_name', 'place_key');
  if (currentAccount() !== account) return;
  writeShares(account, rows.map((row) => ({ key: row.place_key, withName: row.with_name })));
}

async function syncOnce(account: string): Promise<void> {
  if (!supabase) return;
  if (!navigator.onLine) throw new Error('offline');

  const { data, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (data.session?.user.id !== account) throw new Error('Not signed in to this account');

  // Dogs first, so that a walk never arrives on another device before its dogs.
  await syncDogs(supabase, account);
  if (currentAccount() !== account) return;

  const stored = readStored(account);
  const deletedIds = new Set(stored.filter((walk) => walk.deleted).map((walk) => walk.id));
  const added = stored.filter((walk) => !walk.synced && !walk.deleted);
  // What was sent for each walk, to notice if it is edited again before the upload finishes.
  const sent = new Map(added.map((walk) => [walk.id, JSON.stringify(walk)]));

  if (deletedIds.size > 0) {
    const { error } = await supabase.from('walks').delete().in('id', [...deletedIds]);
    if (error) throw error;
  }
  if (added.length > 0) {
    const { error } = await supabase.from('walks').upsert(added.map(toRow));
    if (error) throw error;
  }
  const rows = await fetchAll<WalkRow>(supabase, 'walks', COLUMNS);
  if (currentAccount() !== account) return;

  // Read again, as walks may have been added, edited or deleted here during the requests above.
  const pending = readStored(account).filter((walk) =>
    walk.deleted ? !deletedIds.has(walk.id) : !walk.synced && sent.get(walk.id) !== JSON.stringify(walk),
  );
  const pendingIds = new Set(pending.map((walk) => walk.id));
  const fromDatabase = rows.filter((row) => !pendingIds.has(row.id)).map(fromRow);
  writeStored(account, [...pending, ...fromDatabase]);

  onChange();
  if (!arrived) {
    arrived = true;
    onArrival();
  }
  await syncPlaces(supabase, account);
  if (currentAccount() !== account) return;
  await fetchShares(supabase, account);
  if (currentAccount() !== account) return;

  // Photos last, as they are slow: everything else is safe and on show by now.
  onChange();
  await syncPhotos(supabase, account);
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
        console.warn('Could not sync, will try again', error);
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
