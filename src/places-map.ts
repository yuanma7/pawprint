// The map on the Places tab. Loaded only when it is needed, because the map library is large.
import { LngLatBounds, Marker } from 'maplibre-gl';
import { newMap, pin } from './map';
import type { MyPlace } from './place-details';
import { kmBetween, type Position } from './whereabouts';

// Closer together than this, in pixels, places share one marker.
const NEAR_X = 60;
const NEAR_Y = 46;
// Around a position, the map shows this many of the nearest places, within these distances.
const CLOSEST = 5;
const MIN_KM = 1;
const MAX_KM = 10;
const FAR_KM = 60;
const KM_PER_DEGREE = 111.2;

export interface PlacesMap {
  /** Shows these places. The group is the one whose places are in the list, if any. */
  show(places: MyPlace[], group: string[] | null, nearby: Nearby | null): void;
}

/** How Nearby differs from My places. */
export interface Nearby {
  me: Position | null; // for the dot
  around: Position | null; // the middle of the map
}

/** An area with the position in the middle, wide enough for the places closest to it. */
function areaAround(middle: Position, places: MyPlace[]): LngLatBounds {
  const distances = places.map(({ place }) => kmBetween(middle, place)).sort((a, b) => a - b);
  const close = distances.filter((km) => km <= MAX_KM).slice(0, CLOSEST);
  const km = Math.max(MIN_KM, close.at(-1) ?? Math.min(FAR_KM, distances[0] ?? MAX_KM));
  const north = km / KM_PER_DEGREE;
  const east = north / Math.cos((middle.lat * Math.PI) / 180);
  return new LngLatBounds([middle.lng - east, middle.lat - north], [middle.lng + east, middle.lat + north]);
}

interface Bunch {
  x: number;
  y: number;
  places: MyPlace[];
}

export function placesMap(
  container: HTMLElement,
  open: (place: MyPlace) => void,
  pick: (keys: string[]) => void,
  onFail: () => void,
): PlacesMap {
  const map = newMap(container, { center: [0, 0], zoom: 1, cooperativeGestures: true }, onFail);
  let places: MyPlace[] = [];
  let group: string[] | null = null;
  let markers: Marker[] = [];
  let framed = ''; // the places that were last fitted into view
  let nearby: Nearby | null = null;
  let dot: Marker | null = null;

  function single(place: MyPlace): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-pin';
    button.append(pin());
    const isPicked = group?.join() === place.key;
    if (nearby) {
      button.classList.toggle('is-new', place.visits.length === 0);
      button.setAttribute('aria-label', place.place.name);
      button.setAttribute('aria-pressed', String(isPicked));
    }
    // There can be many in Nearby, so their names only show once they are tapped.
    if (!nearby || isPicked) {
      const name = document.createElement('span');
      name.textContent = place.place.name;
      button.append(name);
    }
    button.addEventListener('click', () => (nearby ? pick([place.key]) : open(place)));
    return button;
  }

  function several(all: MyPlace[]): HTMLButtonElement {
    const keys = all.map(({ key }) => key);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-group';
    button.textContent = String(all.length);
    button.setAttribute('aria-label', `${all.length} places here, show them in the list`);
    button.setAttribute('aria-pressed', String(group !== null && group.join() === keys.join()));
    button.addEventListener('click', () => pick(keys));
    return button;
  }

  function draw(): void {
    const bunches: Bunch[] = [];
    for (const place of places) {
      const { x, y } = map.project([place.place.lng!, place.place.lat!]);
      const near = bunches.find((bunch) => Math.abs(bunch.x - x) < NEAR_X && Math.abs(bunch.y - y) < NEAR_Y);
      if (near) near.places.push(place);
      else bunches.push({ x, y, places: [place] });
    }
    markers.forEach((marker) => marker.remove());
    markers = bunches.map(({ places: all }) => {
      // The marker's own element is a plain box, as the library puts styles and labels on it.
      const element = document.createElement('div');
      element.append(all.length === 1 ? single(all[0]) : several(all));
      const { lat, lng } = all[0].place;
      return new Marker({ element, anchor: 'top' }).setLngLat([lng!, lat!]).addTo(map);
    });
  }

  function drawMe(): void {
    dot?.remove();
    dot = null;
    if (!nearby?.me) return;
    const element = document.createElement('div');
    const you = document.createElement('span');
    you.className = 'map-you';
    you.setAttribute('role', 'img');
    you.setAttribute('aria-label', 'You are here');
    you.textContent = 'You';
    element.append(you);
    dot = new Marker({ element, anchor: 'left', offset: [-10, 0] }).setLngLat([nearby.me.lng, nearby.me.lat]).addTo(map);
  }

  map.on('moveend', draw);
  return {
    show(next, chosen, how) {
      places = next;
      group = chosen;
      nearby = how;
      const middle = nearby?.around ?? null;
      const frame = [nearby ? 'nearby' : 'mine', middle?.lat, middle?.lng, ...places.map(({ key }) => key).sort()].join('|');
      if (frame !== framed && (places.length > 0 || middle)) {
        framed = frame;
        map.resize();
        if (middle) map.fitBounds(areaAround(middle, places), { padding: 28, maxZoom: 15, animate: false });
        else {
          const bounds = new LngLatBounds();
          for (const { place } of places) bounds.extend([place.lng!, place.lat!]);
          map.fitBounds(bounds, { padding: { top: 46, bottom: 28, left: 56, right: 56 }, maxZoom: 14, animate: false });
        }
      }
      drawMe();
      draw();
    },
  };
}
