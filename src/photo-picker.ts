// The round photo at the top of a form, for a dog or for the person: choose, adjust or remove it.

import { cropPhoto } from './crop-photo';
import { byId } from './dom';
import { closePicture, discardDrafts, draftCropped, openPicture, type Album, type Crop } from './photos';

export interface PhotoPicker {
  /** Starts again with a saved photo, or none. */
  open(photo: string | null): void;
  /** The chosen photo, once one that was just added is ready. */
  chosen(): Promise<string | null>;
  close(): void;
}

interface Options {
  id: string; // the page's ids start with this
  album: Album;
  of?: string; // added to the name of the button, such as "of you"
  draw: (photo: string | null) => HTMLElement;
  onError: (message: string) => void; // an empty message clears the last one
}

export function photoPicker({ id, album, of = '', draw, onError }: Options): PhotoPicker {
  const input = byId<HTMLInputElement>(`${id}-input`);
  const adjustButton = byId<HTMLButtonElement>(`${id}-adjust`);
  const removeButton = byId<HTMLButtonElement>(`${id}-remove`);
  let photo: string | null = null;
  let original: { image: HTMLImageElement; crop: Crop } | null = null; // the whole photo, until the form closes
  let opened = 0; // changes each time the form opens, so that a late photo isn't added to another one
  let choosing: Promise<void> = Promise.resolve();

  function render(): void {
    const text = photo ? 'Change photo' : 'Add photo';
    byId(id).replaceChildren(draw(photo));
    byId(`${id}-text`).textContent = text;
    if (of) input.setAttribute('aria-label', `${text} ${of}`);
    adjustButton.hidden = original === null;
    removeButton.hidden = photo === null;
  }

  function setOriginal(next: typeof original): void {
    if (original && original.image !== next?.image) closePicture(original.image);
    original = next;
  }

  /** Shows the photo to be moved and zoomed, then uses the part that was chosen. */
  async function adjust(image: HTMLImageElement, start: Crop | null): Promise<void> {
    const current = opened;
    const crop = await cropPhoto(image, start);
    if (!crop) return;
    const draft = await draftCropped(image, crop, album);
    if (opened !== current) return;
    photo = draft;
    setOriginal({ image, crop });
    onError('');
    render();
  }

  async function choose(file: File): Promise<void> {
    const current = opened;
    let image: HTMLImageElement | null = null;
    try {
      image = await openPicture(file);
      if (opened === current) await adjust(image, null);
    } catch {
      if (opened === current) onError("That photo couldn't be opened. Try a different one.");
    } finally {
      if (image && original?.image !== image) closePicture(image); // cancelled
    }
  }

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) choosing = choosing.then(() => choose(file));
  });
  adjustButton.addEventListener('click', () => {
    const whole = original;
    if (whole) choosing = choosing.then(() => adjust(whole.image, whole.crop)).catch(() => onError("That photo couldn't be changed."));
  });
  // The saved photo is only deleted once the form is saved, so going back keeps it.
  removeButton.addEventListener('click', () => {
    photo = null;
    setOriginal(null);
    onError('');
    render();
    input.focus();
  });

  return {
    open(saved) {
      discardDrafts(album);
      opened += 1;
      setOriginal(null);
      photo = saved;
      render();
    },
    async chosen() {
      await choosing;
      return photo;
    },
    close() {
      opened += 1;
      setOriginal(null);
    },
  };
}
