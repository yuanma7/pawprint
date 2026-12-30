// The sheet for moving and zooming a dog's photo. What is inside the circle is what gets shown.

import { byId } from './dom';
import type { Crop } from './photos';

const MAX_ZOOM = 4;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const sheet = byId<HTMLDialogElement>('crop-sheet');
const stage = byId('crop-stage');
const slider = byId<HTMLInputElement>('crop-zoom');

let picture = new Image();
let shortest = 1; // the picture's shorter side, which fills the square at the smallest zoom
let crop: Crop = { x: 0, y: 0, size: 1 }; // the square being kept, in the picture's own pixels
let finish: (crop: Crop | null) => void = () => {};
const fingers = new Map<number, { x: number; y: number }>();

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/** Changes the kept square, without letting it leave the picture. */
function setCrop(x: number, y: number, size: number): void {
  size = clamp(size, shortest / MAX_ZOOM, shortest);
  crop = {
    size,
    x: clamp(x, 0, picture.naturalWidth - size),
    y: clamp(y, 0, picture.naturalHeight - size),
  };
  picture.style.width = `${(picture.naturalWidth / size) * 100}%`;
  picture.style.left = `${(-crop.x / size) * 100}%`;
  picture.style.top = `${(-crop.y / size) * 100}%`;
  const zoom = String(Math.round((shortest / size) * 100));
  slider.value = zoom;
  slider.setAttribute('aria-valuetext', `${zoom}%`);
}

/** Zooms while keeping one point still. The point is a share of the square, from 0 to 1. */
function zoomTo(size: number, atX = 0.5, atY = 0.5): void {
  size = clamp(size, shortest / MAX_ZOOM, shortest);
  setCrop(crop.x + (crop.size - size) * atX, crop.y + (crop.size - size) * atY, size);
}

/** The middle of the fingers, and how far apart they are. */
function grip(): { x: number; y: number; apart: number } {
  const [a, b = a] = [...fingers.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) };
}

stage.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || fingers.size === 2) return;
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  try {
    stage.setPointerCapture(event.pointerId); // so that dragging outside the square still works
  } catch {
    // The finger has already been lifted.
  }
});

stage.addEventListener('pointermove', (event) => {
  if (!fingers.has(event.pointerId)) return;
  const before = grip();
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const after = grip();
  const { left, top, width } = stage.getBoundingClientRect();
  const perPixel = crop.size / width;
  setCrop(crop.x - (after.x - before.x) * perPixel, crop.y - (after.y - before.y) * perPixel, crop.size);
  if (before.apart > 0 && after.apart > 0) {
    zoomTo((crop.size * before.apart) / after.apart, (after.x - left) / width, (after.y - top) / width);
  }
});

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  stage.addEventListener(type, (event) => fingers.delete(event.pointerId));
}

stage.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    const { left, top, width } = stage.getBoundingClientRect();
    zoomTo(crop.size * Math.exp(event.deltaY / 500), (event.clientX - left) / width, (event.clientY - top) / width);
  },
  { passive: false },
);

stage.addEventListener('keydown', (event) => {
  const arrow = ARROWS[event.key];
  if (!arrow) return;
  event.preventDefault();
  const step = crop.size / 20;
  setCrop(crop.x + arrow[0] * step, crop.y + arrow[1] * step, crop.size);
});

slider.addEventListener('input', () => zoomTo((shortest * 100) / Number(slider.value)));

byId('crop-done').addEventListener('click', () => {
  finish(crop);
  sheet.close();
});
byId('crop-cancel').addEventListener('click', () => sheet.close());
// Also runs for Escape and the phone's back button. After Done, it changes nothing.
sheet.addEventListener('close', () => {
  finish(null);
  fingers.clear();
  stage.querySelector('img')?.remove();
});

/** Lets someone choose the part of a picture to keep. Resolves to null if they cancel. */
export function cropPhoto(image: HTMLImageElement, start: Crop | null): Promise<Crop | null> {
  picture = image;
  picture.alt = '';
  picture.draggable = false;
  stage.prepend(picture);
  shortest = Math.min(image.naturalWidth, image.naturalHeight);
  const { x, y, size } = start ?? {
    x: (image.naturalWidth - shortest) / 2,
    y: (image.naturalHeight - shortest) / 2,
    size: shortest,
  };
  setCrop(x, y, size);
  return new Promise((resolve) => {
    finish = resolve;
    sheet.showModal();
    stage.focus();
  });
}
