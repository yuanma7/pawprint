// What other dog owners share about places. The database counts the answers, and never says which
// account anything is from. The last list is kept on this device, to show without a signal.

import { isSamePlace, type Kind } from './place-details';
import type { Topic } from './place-words';
import type { Place } from './places';
import { supabase } from './supabase';
import { currentAccount } from './walks';

/** How many people gave each answer. */
export type Tally = Record<string, number>;

export interface SharedPlace {
  place: Place & { id: string };
  kind: Kind | null;
  answers: Partial<Record<Topic, Tally>>;
  except: Tally;
}

export interface SharedNote {
  id: string;
  text: string;
  name: string | null; // null if it was shared anonymously
  day: string; // YYYY-MM-DD
  photos: string[];
  reported: boolean; // by this person, and not looked at yet
}

export type Reason = 'wrong' | 'rude' | 'private' | 'spam';

interface Row {
  geo_id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  kind: Kind | null;
  answers: SharedPlace['answers'];
  except: Tally;
}

interface Answer {
  count: number;
  open: boolean;
  places: Row[];
}

const LOCAL_KEY = 'pawprint.shared-places';
const keyFor = (account: string | null) => (account ? `${LOCAL_KEY}.${account}` : LOCAL_KEY);

let list: { account: string | null; open: boolean; count: number | null; places: SharedPlace[] } | null = null;

const toPlace = ({ geo_id: id, name, address, lat, lng, kind, answers, except }: Row): SharedPlace => ({
  place: { id, name, address: address || undefined, lat, lng },
  kind,
  answers,
  except,
});

function current(): NonNullable<typeof list> {
  const account = currentAccount(); // the list leaves out what this account shared itself
  if (list?.account === account) return list;
  list = { account, open: false, count: null, places: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(account)) ?? 'null') as Answer | null;
    if (Array.isArray(saved?.places)) {
      list = { account, open: saved.open, count: saved.count, places: saved.places.map(toPlace) };
    }
  } catch {
    // It will be fetched again.
  }
  return list;
}

export const sharedPlaces = (): SharedPlace[] => current().places;
export const sharedCount = (): number | null => current().count;
export const isNearbyOpen = (): boolean => current().open;

export function sharedPlaceFor(place: Place): SharedPlace | null {
  return sharedPlaces().find((other) => isSamePlace(place, other.place)) ?? null;
}

export async function loadSharedPlaces(): Promise<void> {
  if (!supabase) return;
  const account = currentAccount();
  const { data, error } = await supabase.rpc('shared_places');
  if (error) {
    console.warn('Could not load what others shared', error);
    return;
  }
  if (currentAccount() !== account) return;
  const answer = data as Answer;
  list = { account, open: answer.open, count: answer.count, places: answer.places.map(toPlace) };
  try {
    localStorage.setItem(keyFor(account), JSON.stringify(answer));
  } catch {
    // It still shows until the app is closed.
  }
}

export function forgetSharedPlaces(account: string): void {
  localStorage.removeItem(keyFor(account));
}

/** Other people's notes about a place, newest first. Null if they couldn't be fetched. */
export async function loadNotes({ place }: SharedPlace): Promise<SharedNote[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('place_notes', { place: place.id });
  if (!error) return data as SharedNote[];
  console.warn('Could not load the notes', error);
  return null;
}

/** Throws if the report couldn't be sent. */
export async function reportNote(id: string, why: Reason): Promise<void> {
  if (!supabase) throw new Error('No accounts');
  const { error } = await supabase.rpc('report_note', { note_id: id, why });
  if (error) throw error;
}
