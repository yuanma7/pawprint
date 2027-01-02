// Parks that councils describe on their websites, and a few dog-friendly cafés and pubs, for the Nearby list.
// The same for everyone, so the last list is kept on this device to show without a signal.

import { isSamePlace, type Details, type Kind, type MyPlace } from './place-details';
import type { Place } from './places';
import { supabase } from './supabase';
import { answersFrom, type AnswerColumns } from './sync';

export interface CouncilPlace extends MyPlace {
  details: Details;
  source: { name: string; url: string; checkedOn: string | null };
}

interface Row extends AnswerColumns {
  geo_id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  kind?: Kind; // missing in lists kept from before there were venues
  note: string;
  source_name: string;
  source_url: string;
  checked_on: string | null;
}

const LOCAL_KEY = 'pawprint.council-places';
const COLUMNS =
  'geo_id, name, address, lat, lng, kind, off_leash, off_leash_except, off_leash_times, fenced, swimming, water, shade, lights, dogs_allowed, note, source_name, source_url, checked_on';

function fromRow(row: Row): CouncilPlace {
  const key = `id:${row.geo_id}`;
  const place = { id: row.geo_id, name: row.name, address: row.address, lat: row.lat, lng: row.lng };
  return {
    key,
    place,
    visits: [],
    details: { key, place, kind: row.kind ?? 'outdoors', ...answersFrom(row), note: row.note, photos: [], updatedAt: 0 },
    source: { name: row.source_name, url: row.source_url, checkedOn: row.checked_on },
  };
}

let places: CouncilPlace[] | null = null;

export function councilPlaces(): CouncilPlace[] {
  if (places) return places;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]');
    places = Array.isArray(saved) ? (saved as Row[]).map(fromRow) : [];
  } catch {
    places = [];
  }
  return places;
}

/** What a council says about a place, if it is one of theirs, or the source of a café or pub. */
export function councilPlaceFor(place: Place): CouncilPlace | null {
  return councilPlaces().find((other) => isSamePlace(place, other.place)) ?? null;
}

/** Fetches the list again. Returns false if it couldn't. */
export async function loadCouncilPlaces(): Promise<boolean> {
  if (!supabase) return false;
  const { data, error } = await supabase.from('council_places').select(COLUMNS).order('name').retry(false);
  if (error) {
    console.warn('Could not load the places nearby', error);
    return false;
  }
  const rows = data as unknown as Row[];
  places = rows.map(fromRow);
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(rows));
  } catch {
    // They still show until the app is closed.
  }
  return true;
}
