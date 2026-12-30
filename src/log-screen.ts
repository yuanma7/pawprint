import { openCalendar } from './calendar';
import { dateLabel, daysAgo, minutesAgo, shortDate, timeNow } from './dates';
import { byId, closeOnBackdrop } from './dom';
import { currentPlace, setPlace, startPlaceField } from './place-field';
import { goTo, onLeaveScreen } from './screens';
import { hideToast, showToast } from './toast';
import { addWalk, loadWalks, removeWalk, updateWalk, type Walk } from './walks';

const DEFAULT_MINUTES = 30;
const MAX_MINUTES = 600;

const form = byId<HTMLFormElement>('screen-log');
const todayButton = byId<HTMLButtonElement>('today');
const yesterdayButton = byId<HTMLButtonElement>('yesterday');
const otherDayButton = byId<HTMLButtonElement>('other-day');
const timeInput = byId<HTMLInputElement>('start-time');
const minutesInput = byId<HTMLInputElement>('minutes');
const noteInput = byId<HTMLTextAreaElement>('note');
const errorText = byId('error');
const deleteSheet = byId<HTMLDialogElement>('delete-sheet');
const map = byId('place-map');

let editing: Walk | null = null; // null while logging a new walk
let date = daysAgo(0);
let removeMap: () => void = () => {};
let mapRequest = 0;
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

function showError(message: string): void {
  errorText.textContent = message;
  errorText.hidden = false;
}

function clearError(): void {
  errorText.hidden = true;
}

function pickDate(next: string): void {
  date = next;
  clearError();
  renderDate();
}

/** Makes the note box as tall as its text. */
function fitNote(): void {
  noteInput.style.height = 'auto';
  noteInput.style.height = `${noteInput.scrollHeight}px`;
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

function open(walk: Walk | null): void {
  hideToast();
  clearError();
  editing = walk;
  // A walk is usually logged just after it ends, so guess that it began half an hour ago.
  const start = minutesAgo(DEFAULT_MINUTES);
  date = walk?.date ?? start.date;
  timeInput.value = walk ? (walk.time ?? '') : start.time;
  minutesInput.value = String(walk?.minutes ?? DEFAULT_MINUTES);
  noteInput.value = walk?.note ?? '';
  byId('log-title').textContent = walk ? 'Edit walk' : 'Log walk';
  byId('delete-walk').hidden = walk === null;
  renderDate();
  goTo('log');
  byId('log-panel').scrollTop = 0;
  fitNote(); // needs the screen to be visible
  setPlace(walk?.place ?? null);
}

export function openNewWalk(): void {
  open(null);
}

export function openWalk(walk: Walk): void {
  open(walk);
}

todayButton.addEventListener('click', () => pickDate(daysAgo(0)));
yesterdayButton.addEventListener('click', () => pickDate(daysAgo(1)));
otherDayButton.addEventListener('click', () => openCalendar(date, pickDate));
byId('less').addEventListener('click', () => changeMinutes(-5));
byId('more').addEventListener('click', () => changeMinutes(5));
minutesInput.addEventListener('input', clearError);
timeInput.addEventListener('input', clearError);
noteInput.addEventListener('input', fitNote);
byId('back').addEventListener('click', () => goTo('walks'));

form.addEventListener('submit', (event) => {
  event.preventDefault();

  const minutes = Number(minutesInput.value);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) {
    showError(`Enter a duration from 1 to ${MAX_MINUTES} minutes.`);
    minutesInput.focus();
    return;
  }
  const time = timeInput.value || null;
  if (date === daysAgo(0) && time !== null && time > timeNow()) {
    showError('Choose a start time that has passed.');
    timeInput.focus();
    return;
  }

  const details = { date, time, minutes, note: noteInput.value.trim(), place: currentPlace() };
  const isNew = editing === null;
  let id: string;
  try {
    if (editing) {
      id = editing.id;
      updateWalk({ ...editing, ...details });
    } else {
      id = addWalk(details).id;
    }
  } catch {
    showError("This walk couldn't be saved. Check that your browser allows site storage.");
    return;
  }

  goTo('walks');
  onChange();
  const undo = () => {
    removeWalk(id);
    onChange();
  };
  showToast(isNew ? 'Walk logged' : 'Walk updated', isNew ? undo : null);
});

byId('delete-walk').addEventListener('click', () => {
  if (!editing) return;
  const name = editing.place?.name ?? 'Walk';
  byId('delete-text').textContent =
    `${name}, ${dateLabel(editing.date)}, ${editing.minutes} min. You can’t undo this.`;
  deleteSheet.showModal();
  byId('cancel-delete').focus();
});
byId('cancel-delete').addEventListener('click', () => deleteSheet.close());
closeOnBackdrop(deleteSheet);
byId('confirm-delete').addEventListener('click', () => {
  if (!editing) return;
  removeWalk(editing.id);
  goTo('walks');
  onChange();
  showToast('Walk deleted');
});

/** Sets up the screen. The listener runs after a walk is added, changed or deleted here. */
export function startLogScreen(listener: () => void): void {
  onChange = listener;
  // Search for places near the last one that has a position.
  startPlaceField(
    () => loadWalks().find((walk) => walk.place?.lat !== undefined)?.place ?? null,
    () => void showMap(),
  );
  onLeaveScreen(hideMap);
}
