import { avatar } from './avatar';
import { openCalendar } from './calendar';
import { confirmDelete } from './confirm-delete';
import { dateLabel, daysAgo, durationLabel, minutesAgo, shortDate, timeLabel, timeNow } from './dates';
import { openNewDog } from './dog-screens';
import { byId, fitText } from './dom';
import { allDogs, loadDogs, type Dog } from './dogs';
import { photoField } from './photo-field';
import { dropPhotos, keepDrafts } from './photos';
import { knownPlace, placeKey } from './place-details';
import { currentPlace, setPlace, startPlaceField } from './place-field';
import type { Place } from './places';
import { currentScreen, goBack, goTo, onScreen, whenSettled } from './screens';
import { openTimeSheet } from './time-sheet';
import { hideToast, showToast } from './toast';
import { addWalk, loadWalks, removeWalk, updateWalk, type Walk } from './walks';

const DEFAULT_MINUTES = 30;
const MAX_MINUTES = 600;

const form = byId<HTMLFormElement>('screen-log');
const todayButton = byId<HTMLButtonElement>('today');
const yesterdayButton = byId<HTMLButtonElement>('yesterday');
const otherDayButton = byId<HTMLButtonElement>('other-day');
const timeButton = byId<HTMLButtonElement>('start-time');
const minutesInput = byId<HTMLInputElement>('minutes');
const noteInput = byId<HTMLTextAreaElement>('note');
const errorText = byId('error');
const map = byId('place-map');

let editing: Walk | null = null; // null while logging a new walk
let date = daysAgo(0);
let time: string | null = null; // walks logged before start times were added have none
let picked = new Set<string>(); // ids of the dogs that came
let removeMap: () => void = () => {};
let mapRequest = 0;
let saving = false;
let openedAt: Place | null = null; // the place whose page this was opened from
let lookingAtPlace = false; // left the form open to look at the place
let askAbout: (place: Place, onSkip: () => void) => void = () => {};
let onChange: () => void = () => {};

function renderDate(): void {
  const isToday = date === daysAgo(0);
  const isYesterday = date === daysAgo(1);
  const isOther = !isToday && !isYesterday;

  todayButton.setAttribute('aria-pressed', String(isToday));
  yesterdayButton.setAttribute('aria-pressed', String(isYesterday));
  otherDayButton.setAttribute('aria-pressed', String(isOther));
  otherDayButton.textContent = isOther ? shortDate(date) : 'Other day';
  otherDayButton.setAttribute(
    'aria-label',
    isOther ? `${shortDate(date)}, change walk date` : 'Other day, choose a date',
  );
}

function renderTime(): void {
  byId('start-time-text').textContent = time ? timeLabel(time) : 'Choose a time';
  timeButton.setAttribute('aria-label', time ? `Start time ${timeLabel(time)}, change` : 'Start time, choose a time');
}

/** Dogs to choose from. A deleted dog is only offered on a walk it was already on. */
function dogsToPick(): Dog[] {
  return allDogs().filter((dog) => !dog.gone || editing?.dogs?.includes(dog.id));
}

function dogButton(dog: Dog): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  const name = document.createElement('span');
  name.className = 'pick-name';
  name.textContent = dog.name;
  button.append(avatar('avatar-pick', dog.photo), name);
  button.setAttribute('aria-pressed', String(picked.has(dog.id)));
  button.addEventListener('click', () => {
    if (!picked.delete(dog.id)) picked.add(dog.id);
    button.setAttribute('aria-pressed', String(picked.has(dog.id)));
    clearError();
  });
  return button;
}

function renderDogPicks(): void {
  const dogs = dogsToPick();
  byId('dog-picks').replaceChildren(...dogs.map(dogButton));
  byId('dog-picks').hidden = dogs.length === 0;
  byId('add-first-dog').hidden = dogs.length > 0;
}

function showError(message: string): void {
  errorText.textContent = message;
  errorText.hidden = message === '';
}

function clearError(): void {
  errorText.hidden = true;
}

const photoRow = photoField('shots', 'walk', showError);

function pickDate(next: string): void {
  date = next;
  clearError();
  renderDate();
}

function changeMinutes(by: number): void {
  const current = parseInt(minutesInput.value, 10) || 0;
  minutesInput.value = String(Math.min(MAX_MINUTES, Math.max(5, current + by)));
  clearError();
}

function hideMap(): void {
  mapRequest += 1; // so that a map still loading isn't shown
  removeMap();
  removeMap = () => {};
  map.hidden = true;
}

/** Shows the chosen place on a map, if it came from the list and so has a position. */
async function showMap(): Promise<void> {
  hideMap();
  const { lat, lng } = currentPlace() ?? {};
  if (lat === undefined || lng === undefined) return;
  const request = mapRequest;
  map.hidden = false;
  try {
    const { drawMap } = await import('./map');
    if (request !== mapRequest) return;
    removeMap = drawMap(map, lat, lng, () => {
      map.hidden = true;
    });
  } catch (error) {
    console.warn('Could not show the map', error);
    if (request === mapRequest) map.hidden = true;
  }
}

/** A saved walk links to its place, as long as they have been there. */
function renderPlaceLink(): void {
  const place = currentPlace();
  byId('see-place').hidden = editing === null || !place || !knownPlace(place);
}

function open(walk: Walk | null, at: Place | null, dogIds: string[] = []): void {
  hideToast();
  clearError();
  editing = walk;
  openedAt = currentScreen() === 'place' ? at : null;
  lookingAtPlace = false;
  // A walk is usually logged just after it ends, so guess that it began half an hour ago.
  const start = minutesAgo(DEFAULT_MINUTES);
  date = walk?.date ?? start.date;
  time = walk ? (walk.time ?? null) : start.time;
  const dogs = loadDogs();
  picked = new Set(walk ? walk.dogs : dogs.length === 1 ? [dogs[0].id] : dogIds);
  minutesInput.value = String(walk?.minutes ?? DEFAULT_MINUTES);
  noteInput.value = walk?.note ?? '';
  photoRow.set(walk?.photos ?? []);
  byId('log-title').textContent = walk ? 'Edit walk' : 'Log walk';
  byId('delete-walk').hidden = walk === null;
  renderDate();
  renderTime();
  renderDogPicks();
  goTo('log');
  byId('log-panel').scrollTop = 0;
  fitText(noteInput); // needs the screen to be visible
  setPlace(walk ? (walk.place ?? null) : at);
}

/** Opens the form for a new walk, at a place if it is opened from that place's page, with these dogs chosen. */
export function openNewWalk(at: Place | null = null, dogIds: string[] = []): void {
  open(null, at, dogIds);
}

export function openWalk(walk: Walk): void {
  open(walk, walk.place ?? null);
}

todayButton.addEventListener('click', () => pickDate(daysAgo(0)));
yesterdayButton.addEventListener('click', () => pickDate(daysAgo(1)));
otherDayButton.addEventListener('click', () => openCalendar(date, pickDate, 'Choose a walk date'));
timeButton.addEventListener('click', () =>
  openTimeSheet({ date, time }, (start) => {
    time = start.time;
    pickDate(start.date);
    renderTime();
  }),
);
byId('add-first-dog').addEventListener('click', () => openNewDog((dog) => picked.add(dog.id)));
byId('less').addEventListener('click', () => changeMinutes(-5));
byId('more').addEventListener('click', () => changeMinutes(5));
minutesInput.addEventListener('input', clearError);
noteInput.addEventListener('input', () => fitText(noteInput));
byId('back').addEventListener('click', goBack);
byId('place').addEventListener('input', renderPlaceLink);
byId('see-place').addEventListener('click', () => {
  const typed = currentPlace();
  const place = typed && knownPlace(typed);
  if (!place) return;
  if (openedAt && placeKey(openedAt) === placeKey(place)) return goBack();
  lookingAtPlace = true;
  goTo('place', place);
});

/** Returns to where the form was opened, and shows a message there. */
function leave(message: string, undo: (() => void) | null = null): void {
  if (openedAt) goBack();
  else goTo('walks');
  const status = openedAt ? 'place-status' : 'walks-status';
  whenSettled(() => {
    onChange();
    showToast(message, undo, status);
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saving) return;

  const dogs = dogsToPick()
    .map((dog) => dog.id)
    .filter((id) => picked.has(id));
  // Older walks have no dogs, and can still be edited without choosing any.
  const needsDog = dogsToPick().length > 0 && (editing === null || (editing.dogs ?? []).length > 0);
  if (needsDog && dogs.length === 0) {
    showError('Choose at least one dog.');
    byId('dog-picks').querySelector('button')?.focus();
    return;
  }

  const minutes = Number(minutesInput.value);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) {
    showError(`Enter a duration from 1 to ${MAX_MINUTES} minutes.`);
    minutesInput.focus();
    return;
  }
  if (date === daysAgo(0) && time !== null && time > timeNow()) {
    showError('Choose a start time that has passed.');
    timeButton.focus();
    return;
  }

  const typed = currentPlace();
  const known = typed && knownPlace(typed);
  const place = known ?? typed;
  const details = { date, time, minutes, note: noteInput.value.trim(), place, dogs };
  const walk = editing;
  let photos: string[];
  let id: string;
  saving = true;
  try {
    const chosen = await photoRow.chosen();
    if (!chosen) return;
    photos = chosen;
    await keepDrafts(photos);
    if (walk) {
      id = walk.id;
      updateWalk({ ...walk, ...details, photos });
      dropPhotos((walk.photos ?? []).filter((photo) => !photos.includes(photo)));
    } else {
      id = addWalk({ ...details, photos }).id;
    }
  } catch {
    showError("This walk couldn't be saved. Check that your browser allows site storage.");
    return;
  } finally {
    saving = false;
  }

  const undo = () => {
    removeWalk(id);
    dropPhotos(photos);
    onChange();
  };
  const message = walk ? 'Walk updated' : 'Walk logged';
  // From a place's own page there is no need to ask, as its details are right there.
  if (!place || known || openedAt) return leave(message, walk ? null : undo);

  // The first walk at a place is the best time to say what it is like.
  goTo('walks');
  whenSettled(() => {
    onChange();
    askAbout(place, () => showToast(message, walk ? null : undo));
  });
});

byId('delete-walk').addEventListener('click', () => {
  const walk = editing;
  if (!walk) return;
  const day = dateLabel(walk.date).replace(/^(Today|Yesterday)$/, (name) => name.toLowerCase());
  const when = walk.time ? `${day} at ${timeLabel(walk.time)}` : day;
  const text = `${walk.place?.name ?? 'Walk'}, ${when}, ${durationLabel(walk.minutes)}. You can’t undo this.`;
  confirmDelete('Delete this walk?', text, 'Delete walk', () => {
    removeWalk(walk.id);
    dropPhotos(walk.photos ?? []);
    leave('Walk deleted');
  });
});

/**
 * Sets up the screen. The listener runs after a walk is added, changed or deleted here, and
 * the question is asked after the first walk at a place.
 */
export function startLogScreen(listener: () => void, question: typeof askAbout): void {
  onChange = listener;
  askAbout = question;
  // Search for places near the last one that has a position.
  startPlaceField(
    () => loadWalks().find((walk) => walk.place?.lat !== undefined)?.place ?? null,
    () => {
      renderPlaceLink();
      void showMap();
    },
  );
  onScreen((screen, previous) => {
    if (previous === 'log') hideMap();
    // Looking at the place, or adding a dog, comes back to this form. Anything else closes it.
    if (screen === 'walks' || (screen === 'place' && !lookingAtPlace)) photoRow.close();
    if (screen === 'log' && (previous === 'dog' || previous === 'place')) {
      renderDogPicks();
      void showMap();
    }
    if (screen === 'log' && previous === 'place') lookingAtPlace = false;
  });
}
