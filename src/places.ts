export interface Place {
  name: string;
  // The rest is missing when a place was typed in but not chosen from the list.
  address?: string;
  id?: string; // Geoapify's id
  lat?: number;
  lng?: number;
}

interface SearchResult {
  name?: string;
  address_line1?: string;
  address_line2?: string;
  place_id?: string;
  lat: number;
  lon: number;
}

const key = import.meta.env.VITE_GEOAPIFY_KEY;

/** False until a Geoapify key is set up. Places can still be typed in. */
export const canSearchPlaces = Boolean(key);

/** Within about 10 km, as a search only needs to know roughly where to look. */
const rough = (degrees: number) => Math.round(degrees * 10) / 10;

/** Finds places matching the text, starting near the given place, or else in the person's country. */
export async function searchPlaces(text: string, near: Place | null, signal: AbortSignal): Promise<Place[]> {
  const nearby = near?.lat !== undefined && near.lng !== undefined ? `proximity:${rough(near.lng)},${rough(near.lat)}|` : '';
  const params = new URLSearchParams({
    text,
    format: 'json',
    limit: '5',
    bias: `${nearby}countrycode:auto`,
    apiKey: key,
  });
  const response = await fetch(`https://api.geoapify.com/v1/geocode/autocomplete?${params}`, { signal });
  if (!response.ok) throw new Error(`Place search failed with status ${response.status}`);

  const { results = [] } = (await response.json()) as { results?: SearchResult[] };
  return results.map((result) => ({
    name: result.name || result.address_line1 || text,
    address: result.address_line2,
    id: result.place_id,
    lat: result.lat,
    lng: result.lon,
  }));
}

/** The middle of a suburb, town or postcode. Looks around the given position first, as many share a name. */
export async function findArea(text: string, near: { lat: number; lng: number } | null): Promise<Place | null> {
  const areas = near ? [`circle:${rough(near.lng)},${rough(near.lat)},100000`, ''] : [''];
  for (const filter of areas) {
    const params = new URLSearchParams({ text, type: 'locality', format: 'json', limit: '1', bias: 'countrycode:auto', apiKey: key });
    if (filter) params.set('filter', filter);
    const response = await fetch(`https://api.geoapify.com/v1/geocode/autocomplete?${params}`);
    if (!response.ok) throw new Error(`Suburb search failed with status ${response.status}`);
    const { results = [] } = (await response.json()) as { results?: SearchResult[] };
    if (results[0]) return { name: results[0].name || results[0].address_line1 || text, lat: results[0].lat, lng: results[0].lon };
  }
  return null;
}
