// The map of all my places. Loaded only when it is needed, because the map library is large.
import { LngLatBounds, Marker } from 'maplibre-gl';
import { newMap, pin } from './map';
import type { MyPlace } from './place-details';

// Closer together than this, in pixels, places share one marker.
const NEAR_X = 60;
const NEAR_Y = 46;

export interface PlacesMap {
  /** Shows these places. The group is the one whose places are in the list, if any. */
  show(places: MyPlace[], group: string[] | null): void;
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

  function single(place: MyPlace): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-pin';
    const name = document.createElement('span');
    name.textContent = place.place.name;
    button.append(pin(), name);
    button.addEventListener('click', () => open(place));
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

  map.on('moveend', draw);
  return {
    show(next, chosen) {
      places = next;
      group = chosen;
      const frame = places.map(({ key }) => key).sort().join('|');
      if (frame !== framed && places.length > 0) {
        framed = frame;
        const bounds = new LngLatBounds();
        for (const { place } of places) bounds.extend([place.lng!, place.lat!]);
        map.resize();
        map.fitBounds(bounds, { padding: { top: 46, bottom: 28, left: 56, right: 56 }, maxZoom: 14, animate: false });
      }
      draw();
    },
  };
}
