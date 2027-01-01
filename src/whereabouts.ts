// Where the person is, only asked for when they sort or filter by distance. It is never saved. A suburb
// search sends it rounded to about 10 km, and nothing else sends it.

export interface Position {
  lat: number;
  lng: number;
}

const WAIT_MS = 10_000;
const KM_PER_DEGREE = 111.2;

/** Asks the phone. Null if they say no, or it can't tell. */
export function findMe(): Promise<Position | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
      () => resolve(null),
      { timeout: WAIT_MS, maximumAge: 60_000 },
    );
  });
}

/** In a straight line. Infinity for a place with no position, so that it comes last. */
export function kmBetween(from: Position, to: { lat?: number; lng?: number }): number {
  if (to.lat === undefined || to.lng === undefined) return Infinity;
  const north = to.lat - from.lat;
  const east = (((to.lng - from.lng + 540) % 360) - 180) * Math.cos((((from.lat + to.lat) / 2) * Math.PI) / 180);
  return Math.hypot(north, east) * KM_PER_DEGREE;
}
