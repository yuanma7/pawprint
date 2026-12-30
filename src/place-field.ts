import { byId } from './dom';
import { canSearchPlaces, searchPlaces, type Place } from './places';

const MIN_LETTERS = 2;
const TYPING_PAUSE_MS = 300;

const input = byId<HTMLInputElement>('place');
const list = byId('place-options');
const address = byId('place-address');
const message = byId('place-message');
const credit = byId('place-credit');

let chosen: Place | null = null;
let options: Place[] = [];
let active = -1;
let typingTimer: number | undefined;
let request: AbortController | null = null;
let findNear: () => Place | null = () => null;
let onChange: () => void = () => {};

function showMessage(text: string): void {
  message.textContent = text;
  message.hidden = text === '';
}

function stopSearch(): void {
  clearTimeout(typingTimer);
  request?.abort();
}

function closeList(): void {
  options = [];
  active = -1;
  list.replaceChildren();
  list.hidden = true;
  credit.hidden = true;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}

function setActive(index: number): void {
  active = index;
  [...list.children].forEach((item, i) => item.setAttribute('aria-selected', String(i === active)));
  input.setAttribute('aria-activedescendant', `place-option-${active}`);
  list.children[active].scrollIntoView({ block: 'nearest' });
}

function choose(place: Place): void {
  stopSearch();
  chosen = place;
  input.value = place.name;
  address.textContent = place.address ?? '';
  address.hidden = !place.address;
  closeList();
  onChange();
}

function openList(places: Place[]): void {
  closeList();
  if (places.length === 0) {
    showMessage('No matches. The name you typed will be saved.');
    return;
  }
  options = places;
  list.replaceChildren(
    ...places.map((place, i) => {
      const item = document.createElement('li');
      item.id = `place-option-${i}`;
      item.role = 'option';
      item.setAttribute('aria-selected', 'false');
      const name = document.createElement('span');
      name.className = 'place-name';
      name.textContent = place.name;
      const where = document.createElement('span');
      where.className = 'place-where';
      where.textContent = place.address ?? '';
      item.append(name, where);
      item.addEventListener('click', () => choose(place));
      return item;
    }),
  );
  list.hidden = false;
  credit.hidden = false;
  input.setAttribute('aria-expanded', 'true');
}

async function search(text: string): Promise<void> {
  const current = new AbortController();
  request = current;
  try {
    const places = await searchPlaces(text, findNear(), current.signal);
    if (!current.signal.aborted) openList(places);
  } catch (error) {
    if (current.signal.aborted) return;
    console.warn('Could not search for places', error);
    closeList();
    showMessage("Couldn't search for places. The name you typed will be saved.");
  }
}

input.addEventListener('input', () => {
  stopSearch();
  if (chosen) {
    chosen = null;
    onChange();
  }
  address.hidden = true;
  showMessage('');
  const text = input.value.trim();
  if (!canSearchPlaces || text.length < MIN_LETTERS) {
    closeList();
    return;
  }
  // Wait for a pause in typing, to avoid a search for every letter.
  typingTimer = window.setTimeout(() => void search(text), TYPING_PAUSE_MS);
});

input.addEventListener('keydown', (event) => {
  // While typing in Chinese or Japanese, for example, these keys belong to the keyboard's own list.
  if (event.isComposing) return;
  if (event.key === 'Enter') {
    event.preventDefault(); // or it would save the walk
    if (options[active]) choose(options[active]);
    else closeList();
  } else if (event.key === 'Escape') {
    closeList();
  } else if (options.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    setActive(active === -1 && step === -1 ? options.length - 1 : (active + step + options.length) % options.length);
  }
});

// Keep the keyboard open and the list in place while an option is being tapped.
list.addEventListener('mousedown', (event) => event.preventDefault());
input.addEventListener('blur', () => {
  stopSearch();
  closeList();
});

/** The listener runs when a place is chosen from the list, or stops being the chosen one. */
export function startPlaceField(near: () => Place | null, listener: () => void): void {
  findNear = near;
  onChange = listener;
}

/** The chosen place, or just a name if the text wasn't picked from the list. */
export function currentPlace(): Place | null {
  const name = input.value.trim();
  return chosen ?? (name ? { name } : null);
}

export function setPlace(place: Place | null): void {
  showMessage('');
  choose(place ?? { name: '' });
  if (!place) chosen = null;
}
