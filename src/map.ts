// Loaded only when a map is opened, because the map library is large.
import { Map, Marker, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(workerUrl);

const CREDITS_MS = 5000;
const SVG = 'http://www.w3.org/2000/svg';

/** The app's own pin, with a paw. */
export function pin(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 32 38');
  svg.setAttribute('class', 'pin');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', '#pin');
  svg.append(use);
  return svg;
}

/** The map's credits start open, as they must be seen, then fold away as they cover a lot of a small map. */
function foldCredits(container: HTMLElement): number {
  return window.setTimeout(() => {
    const credits = container.querySelector('.maplibregl-ctrl-attrib');
    credits?.classList.remove('maplibregl-compact-show');
    credits?.removeAttribute('open');
  }, CREDITS_MS);
}

/** Draws a map with a pin. A still one can't be moved, so that it doesn't get in the way of scrolling. Calls onFail if it can't, such as with no signal. Returns a way to remove it. */
export function drawMap(
  container: HTMLElement,
  lat: number,
  lng: number,
  onFail: () => void,
  isStill = false,
): () => void {
  const map = new Map({
    container,
    style: 'https://tiles.openfreemap.org/styles/liberty',
    center: [lng, lat],
    zoom: 14,
    interactive: !isStill,
    attributionControl: { compact: true },
  });
  const marker = document.createElement('div');
  marker.append(pin());
  new Marker({ element: marker, anchor: 'bottom' }).setLngLat([lng, lat]).addTo(map);

  const folding = foldCredits(container);

  let ready = false;
  map.once('style.load', () => {
    ready = true;
  });
  map.on('error', ({ error }) => {
    console.warn('Map problem', error);
    if (!ready) onFail();
  });
  return () => {
    clearTimeout(folding);
    map.remove();
  };
}
