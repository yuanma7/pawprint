// What a person knows about the places they walk at. Kept like walks: on this device first, then
// copied to the account by sync.ts. A place belongs to every walk with the same key.

import type { Place } from './places';
import { currentAccount, loadWalks, type Walk } from './walks';

export type Kind = 'outdoors' | 'venue';
export type Exception = 'sport' | 'times' | 'seasons';

/** Only what was answered. A missing answer means "Not sure yet", never "No". */
export interface Answers {
  offLeash?: 'yes' | 'sometimes' | 'no';
  fenced?: 'yes' | 'partly' | 'no';
  swimming?: 'yes' | 'no';
  water?: 'yes' | 'no';
  shade?: 'lots' | 'some' | 'none';
  lights?: 'yes' | 'no';
  dogs?: 'inside' | 'outside' | 'no';
}

export interface Details {
  key: string;
  place: Place;
  kind: Kind | null;
  answers: Answers;
  except: Exception[]; // when dogs can't be off-leash, if they can sometimes
  times: string; // more about that, in the person's own words
  note: string;
  photos: string[]; // ids, at most 4
  updatedAt: number;
  synced?: boolean; // the database has it
  shareAsked?: boolean; // whether to share it, which is only asked once
  adopted?: boolean; // from before signing in, so the account may already know this place
}

/** A place with the walks there, newest first. */
export interface MyPlace {
  key: string;
  place: Place;
  visits: Walk[];
  details: Details | null;
}

const LOCAL_KEY = 'pawprint.places';
const SAME_PLACE_DEGREES = 0.003; // about 300 m

const keyFor = (account: string | null) => (account ? `${LOCAL_KEY}.${account}` : LOCAL_KEY);
const plainName = (place: Place) => place.name.trim().toLowerCase();

export function placeKey(place: Place): string {
  return (place.id ? `id:${place.id}` : `name:${plainName(place)}`).slice(0, 400);
}

/** The same id, or the same name close by, as the search can know one place under two ids. */
export function isSamePlace(place: Place, other: Place): boolean {
  if (placeKey(place) === placeKey(other)) return true;
  return plainName(place) === plainName(other) && place.lat !== undefined && isNear(place, other);
}

/** Within about 300 m, or impossible to tell. */
function isNear(place: Place, other: Place): boolean {
  return (
    place.lat === undefined ||
    place.lng === undefined ||
    other.lat === undefined ||
    other.lng === undefined ||
    (Math.abs(place.lat - other.lat) < SAME_PLACE_DEGREES && Math.abs(place.lng - other.lng) < SAME_PLACE_DEGREES)
  );
}

export function readPlaces(account: string | null): Details[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyFor(account)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((item) => typeof item?.key === 'string' && item.place) : [];
  } catch {
    return [];
  }
}

/** Throws if the browser refuses to save, such as when storage is full or blocked. */
export function writePlaces(account: string | null, places: Details[]): void {
  localStorage.setItem(keyFor(account), JSON.stringify(places));
}

export function detailsOf(place: Place): Details | null {
  const key = placeKey(place);
  return readPlaces(currentAccount()).find((details) => details.key === key) ?? null;
}

export function hasDetails(details: Details | null): details is Details {
  return !!details && (Object.keys(details.answers).length > 0 || details.note !== '' || details.photos.length > 0);
}

/** Saves the details of a place, and marks them to be uploaded. */
export function saveDetails(place: Place, details: Pick<Details, 'kind' | 'answers' | 'except' | 'times' | 'note' | 'photos'>): void {
  const account = currentAccount();
  const key = placeKey(place);
  const places = readPlaces(account);
  const shareAsked = places.find((other) => other.key === key)?.shareAsked;
  const others = places.filter((other) => other.key !== key);
  writePlaces(account, [...others, { ...details, key, place, shareAsked, updatedAt: Date.now(), synced: false }]);
}

/** Remembers, on every device, not to ask again about sharing this place. */
export function markAsked(place: Place): void {
  const account = currentAccount();
  const key = placeKey(place);
  const places = readPlaces(account);
  if (!places.some((details) => details.key === key && !details.shareAsked)) return;
  writePlaces(account, places.map((details) => (details.key === key ? { ...details, shareAsked: true, synced: false } : details)));
}

/** Every place with a walk, starting with the one visited last. */
export function myPlaces(): MyPlace[] {
  const known = new Map(readPlaces(currentAccount()).map((details) => [details.key, details]));
  const places = new Map<string, MyPlace>();
  for (const walk of loadWalks()) {
    if (!walk.place) continue;
    const key = placeKey(walk.place);
    const found = places.get(key);
    if (found) found.visits.push(walk);
    else places.set(key, { key, place: walk.place, visits: [walk], details: known.get(key) ?? null });
  }
  return [...places.values()];
}

/**
 * The place this is, if they have been there. It may have been typed in this time, or found
 * under another id, so a place with the same name nearby counts too.
 */
export function knownPlace(place: Place): Place | null {
  const places = myPlaces().map((mine) => mine.place);
  const same = places.find((other) => placeKey(other) === placeKey(place));
  // Prefer one from the search, which has an address and a position.
  const namesakes = places.filter((other) => plainName(other) === plainName(place) && isNear(place, other));
  return namesakes.find((other) => other.id && !place.id) ?? same ?? namesakes.find((other) => other.id) ?? null;
}

export function waitingPlaces(account: string | null): number {
  return readPlaces(account).filter((details) => !details.synced).length;
}

/** Puts what a guest knew into the gaps of what the account knows. The account's answers win. */
export function fillGaps(account: Details, guest: Details): Details {
  if (account.kind && guest.kind && account.kind !== guest.kind) return account;
  const sometimes = account.answers.offLeash ? account : guest;
  return {
    ...account,
    kind: account.kind ?? guest.kind,
    answers: { ...guest.answers, ...account.answers },
    except: sometimes.except,
    times: sometimes.times,
    note: account.note || guest.note,
    photos: [...new Set([...account.photos, ...guest.photos])].slice(0, 4),
    updatedAt: Date.now(),
    synced: false,
  };
}

/** Moves details added before signing in to the account. */
export function adoptLocalPlaces(account: string): void {
  const local = readPlaces(null);
  if (local.length === 0) return;
  const stored = new Map(readPlaces(account).map((details) => [details.key, details]));
  for (const details of local) {
    const known = stored.get(details.key);
    stored.set(details.key, known ? fillGaps(known, details) : { ...details, adopted: true });
  }
  writePlaces(account, [...stored.values()]);
  localStorage.removeItem(LOCAL_KEY);
}

/** Clears an account's places from this device, unless some haven't been uploaded. */
export function forgetPlaces(account: string): void {
  if (waitingPlaces(account) === 0) localStorage.removeItem(keyFor(account));
}
