// Loaded only when a map is opened, because the map library is large.
import { Map, Marker, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(workerUrl);

/** Draws a map with a pin. Calls onFail if it can't, such as with no signal. Returns a way to remove it. */
export function drawMap(container: HTMLElement, lat: number, lng: number, onFail: () => void): () => void {
  const map = new Map({
    container,
    style: 'https://tiles.openfreemap.org/styles/liberty',
    center: [lng, lat],
    zoom: 14,
    attributionControl: { compact: true },
  });
  new Marker({ color: '#2b1b0e' }).setLngLat([lng, lat]).addTo(map);

  let ready = false;
  map.once('style.load', () => {
    ready = true;
  });
  map.on('error', ({ error }) => {
    console.warn('Map problem', error);
    if (!ready) onFail();
  });
  return () => map.remove();
}
