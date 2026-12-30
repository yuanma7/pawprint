// The photos on the Log walk screen, and the large view of one.

import { byId, closeOnBackdrop } from './dom';
import { discardDrafts, draftPhoto, photoAddress, showPhoto } from './photos';

const MAX_PHOTOS = 4;

const group = byId('shots');
const adder = byId('add-shots');
const input = byId<HTMLInputElement>('shots-input');
const viewer = byId<HTMLDialogElement>('photo-viewer');
const viewerImage = byId<HTMLImageElement>('viewer-image');

let photos: string[] = [];
let form = 0; // changes when another walk is opened, so that late photos aren't added to it
let adding: Promise<void> = Promise.resolve();
let onError: (message: string) => void = () => {};

async function openPhoto(id: string, name: string): Promise<void> {
  viewerImage.removeAttribute('src');
  viewerImage.alt = name;
  viewer.showModal();
  const address = await photoAddress(id);
  if (address) viewerImage.src = address;
}

function shot(id: string, index: number): HTMLDivElement {
  const name = `Photo ${index + 1}`;
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'shot-open';
  open.setAttribute('aria-label', `Open photo ${index + 1}`);
  open.addEventListener('click', () => void openPhoto(id, name));
  showPhoto(open, id);

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'shot-remove';
  remove.setAttribute('aria-label', `Remove photo ${index + 1}`);
  remove.append(document.createElement('span'));
  remove.addEventListener('click', () => {
    photos = photos.filter((other) => other !== id);
    onError('');
    render();
    (group.querySelector<HTMLElement>('.shot-remove') ?? input).focus();
  });

  const tile = document.createElement('div');
  tile.className = 'shot';
  tile.append(open, remove);
  return tile;
}

function render(): void {
  group.querySelectorAll('.shot').forEach((tile) => tile.remove());
  adder.before(...photos.map(shot));
  group.classList.toggle('is-empty', photos.length === 0);
  adder.hidden = photos.length >= MAX_PHOTOS;
}

async function add(files: File[]): Promise<void> {
  const current = form;
  const room = MAX_PHOTOS - photos.length;
  let message = files.length > room ? `You can add up to ${MAX_PHOTOS} photos.` : '';
  group.setAttribute('aria-busy', 'true');
  for (const file of files.slice(0, room)) {
    try {
      const id = await draftPhoto(file, 'walk');
      if (form !== current) return;
      photos.push(id);
      render();
    } catch {
      message = "That photo couldn't be opened. Try a different one.";
    }
  }
  if (form !== current) return;
  group.removeAttribute('aria-busy');
  onError(message);
}

input.addEventListener('change', () => {
  const files = [...(input.files ?? [])];
  input.value = ''; // so that the same photo can be chosen again
  adding = adding.then(() => add(files));
});
byId('close-viewer').addEventListener('click', () => viewer.close());
closeOnBackdrop(viewer);

export function setPhotos(ids: string[]): void {
  discardDrafts();
  form += 1;
  photos = [...ids];
  group.removeAttribute('aria-busy');
  render();
}

/** The chosen photos, once any that were just added are ready. Null if the form was closed meanwhile. */
export async function chosenPhotos(): Promise<string[] | null> {
  const current = form;
  await adding;
  return form === current ? [...photos] : null;
}

/** Stops waiting for photos that are still being added. */
export function closePhotos(): void {
  form += 1;
}

export function startPhotoField(showError: (message: string) => void): void {
  onError = showError;
}
