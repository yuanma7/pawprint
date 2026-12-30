// A row of up to 4 photos on a form, and the large view of one.

import { byId, closeOnBackdrop } from './dom';
import { discardDrafts, draftPhoto, photoAddress, showPhoto, type Album } from './photos';

const MAX_PHOTOS = 4;

const viewer = byId<HTMLDialogElement>('photo-viewer');
const viewerImage = byId<HTMLImageElement>('viewer-image');

export async function openPhoto(id: string, name: string, album: Album): Promise<void> {
  viewerImage.removeAttribute('src');
  viewerImage.alt = name;
  viewer.showModal();
  const address = await photoAddress(id, album);
  if (address) viewerImage.src = address;
}

byId('close-viewer').addEventListener('click', () => viewer.close());
closeOnBackdrop(viewer);

export interface PhotoField {
  /** Shows the photos of the walk or place that was opened. */
  set(ids: string[]): void;
  /** The chosen photos, once any that were just added are ready. Null if the form was closed meanwhile. */
  chosen(): Promise<string[] | null>;
  /** Stops waiting for photos that are still being added. */
  close(): void;
}

/** Sets up the photos of one form. The group with this id holds the button that adds them. */
export function photoField(id: string, album: Album, onError: (message: string) => void): PhotoField {
  const group = byId(id);
  const adder = group.querySelector<HTMLElement>('.add-shots')!;
  const input = adder.querySelector('input')!;

  let photos: string[] = [];
  let form = 0; // changes when the form is opened again, so that late photos aren't added to it
  let adding: Promise<void> = Promise.resolve();

  function shot(photo: string, index: number): HTMLDivElement {
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'shot-open';
    open.setAttribute('aria-label', `Open photo ${index + 1}`);
    open.addEventListener('click', () => void openPhoto(photo, `Photo ${index + 1}`, album));
    showPhoto(open, photo, album);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'shot-remove';
    remove.setAttribute('aria-label', `Remove photo ${index + 1}`);
    remove.append(document.createElement('span'));
    remove.addEventListener('click', () => {
      photos = photos.filter((other) => other !== photo);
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
        const photo = await draftPhoto(file, album);
        if (form !== current) return;
        photos.push(photo);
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

  return {
    set(ids) {
      discardDrafts(album);
      form += 1;
      photos = [...ids];
      group.removeAttribute('aria-busy');
      render();
    },
    async chosen() {
      const current = form;
      await adding;
      return form === current ? [...photos] : null;
    },
    close() {
      form += 1;
    },
  };
}
