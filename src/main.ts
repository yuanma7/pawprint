import './style.css';
import { startAccount } from './account';
import { openCalendar } from './calendar';
import { dateLabel, daysAgo, shortDate, startOfWeek, timeLabel, timeNow } from './dates';
import { byId, closeOnBackdrop } from './dom';
import { clearPlace, currentPlace, startPlaceField } from './place-field';
import type { Place } from './places';
import { isWaiting, onSync, sync } from './sync';
import { addWalk, loadWalks, removeWalk, type Walk } from './walks';

const DEFAULT_MINUTES = '30';
const MAX_MINUTES = 600;
const UNDO_MS = 3000;

const form = byId<HTMLFormElement>('walk-form');
const todayButton = byId<HTMLButtonElement>('today');
const yesterdayButton = byId<HTMLButtonElement>('yesterday');
const otherDayButton = byId<HTMLButtonElement>('other-day');
const timeInput = byId<HTMLInputElement>('start-time');
const minutesInput = byId<HTMLInputElement>('minutes');
const noteInput = byId<HTMLTextAreaElement>('note');
const errorText = byId('error');
const loggedBar = byId('logged');
const walkSheet = byId<HTMLDialogElement>('walk-sheet');
const walkMap = byId('walk-map');

// null means today, so the form stays right if the app is left open past midnight.
let pickedDate: string | null = null;
// null means now, so the box keeps up with the clock until someone changes it.
let pickedTime: string | null = null;
let lastWalkId: string | null = null;
let openWalkId: string | null = null;
let removeMap: () => void = () => {};
let undoTimer: number | undefined;

function renderDate(): void {
  const date = pickedDate ?? daysAgo(0);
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
  if (pickedTime === null) timeInput.value = timeNow();
}

/** "Today, 6:30 PM", or just "Today" for a walk with no start time. */
function whenLabel(walk: Walk): string {
  return walk.time ? `${dateLabel(walk.date)}, ${timeLabel(walk.time)}` : dateLabel(walk.date);
}

function walkItem(walk: Walk): HTMLLIElement {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.addEventListener('click', () => openWalk(walk));

  const info = document.createElement('span');
  info.className = 'walk-info';

  const date = document.createElement('span');
  date.className = 'walk-date';
  date.textContent = whenLabel(walk);
  info.append(date);

  if (walk.place) {
    const place = document.createElement('span');
    place.className = 'walk-place';
    place.textContent = walk.place.name;
    info.append(place);
  }

  if (walk.note) {
    const note = document.createElement('span');
    note.className = 'walk-note';
    note.textContent = walk.note;
    info.append(note);
  }

  const minutes = document.createElement('span');
  minutes.className = 'walk-minutes';
  minutes.textContent = `${walk.minutes} min`;

  button.append(info, minutes);
  item.append(button);
  return item;
}

async function showMap(id: string, { lat, lng }: Place): Promise<void> {
  if (lat === undefined || lng === undefined) return;
  walkMap.hidden = false;
  try {
    const { drawMap } = await import('./map');
    // The sheet may have been closed, or another walk opened, while the map was loading.
    if (!walkSheet.open || openWalkId !== id) return;
    removeMap();
    removeMap = drawMap(walkMap, lat, lng, () => {
      walkMap.hidden = true;
    });
  } catch (error) {
    console.warn('Could not show the map', error);
    if (openWalkId === id) walkMap.hidden = true;
  }
}

function openWalk(walk: Walk): void {
  openWalkId = walk.id;
  byId('walk-title').textContent = whenLabel(walk);
  byId('walk-minutes').textContent = `${walk.minutes} ${walk.minutes === 1 ? 'minute' : 'minutes'}`;
  byId('walk-place').textContent = walk.place?.name ?? '';
  byId('walk-place').hidden = !walk.place;
  byId('walk-address').textContent = walk.place?.address ?? '';
  byId('walk-address').hidden = !walk.place?.address;
  byId('walk-note').textContent = walk.note;
  byId('walk-note').hidden = !walk.note;
  walkMap.hidden = true;
  walkSheet.showModal();
  if (walk.place) void showMap(walk.id, walk.place);
}

function renderWeekTotal(walks: Walk[]): void {
  const sunday = startOfWeek();
  const thisWeek = walks.filter((walk) => walk.date >= sunday);
  const minutes = thisWeek.reduce((sum, walk) => sum + walk.minutes, 0);
  const count = thisWeek.length === 1 ? '1 walk' : `${thisWeek.length} walks`;

  const total = byId('week-total');
  total.textContent = `This week: ${count}, ${minutes} min`;
  total.hidden = thisWeek.length === 0;
}

function renderWalks(): void {
  const walks = loadWalks();
  const list = byId('walks');
  list.replaceChildren(...walks.map(walkItem));
  list.hidden = walks.length === 0;
  byId('empty').hidden = walks.length > 0;
  byId('waiting').hidden = !isWaiting();
  renderWeekTotal(walks);
}

function pickDate(date: string): void {
  pickedDate = date === daysAgo(0) ? null : date;
  clearError();
  renderDate();
}

function showError(message: string): void {
  hideUndo();
  errorText.textContent = message;
  errorText.hidden = false;
}

function clearError(): void {
  errorText.hidden = true;
}

function hideUndo(): void {
  clearTimeout(undoTimer);
  lastWalkId = null;
  loggedBar.hidden = true;
}

function showUndo(id: string): void {
  hideUndo();
  lastWalkId = id;
  loggedBar.hidden = false;
  undoTimer = window.setTimeout(hideUndo, UNDO_MS);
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

todayButton.addEventListener('click', () => pickDate(daysAgo(0)));
yesterdayButton.addEventListener('click', () => pickDate(daysAgo(1)));
otherDayButton.addEventListener('click', () => openCalendar(pickedDate ?? daysAgo(0), pickDate));
byId('less').addEventListener('click', () => changeMinutes(-5));
byId('more').addEventListener('click', () => changeMinutes(5));
minutesInput.addEventListener('input', clearError);
timeInput.addEventListener('input', () => {
  pickedTime = timeInput.value;
  clearError();
});
noteInput.addEventListener('input', fitNote);

byId('undo').addEventListener('click', () => {
  if (lastWalkId !== null) removeWalk(lastWalkId);
  hideUndo();
  renderWalks();
  void sync();
});

byId('keep-walk').addEventListener('click', () => walkSheet.close());
closeOnBackdrop(walkSheet);
walkSheet.addEventListener('close', () => {
  removeMap();
  removeMap = () => {};
});
byId('delete-walk').addEventListener('click', () => {
  if (openWalkId === null) return;
  removeWalk(openWalkId);
  if (openWalkId === lastWalkId) hideUndo();
  walkSheet.close();
  renderWalks();
  byId('past-title').focus();
  void sync();
});

form.addEventListener('submit', (event) => {
  event.preventDefault();

  const minutes = Number(minutesInput.value);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) {
    showError(`Enter a duration from 1 to ${MAX_MINUTES} minutes.`);
    minutesInput.focus();
    return;
  }

  const date = pickedDate ?? daysAgo(0);
  const time = pickedTime ?? timeNow();
  if (date === daysAgo(0) && time > timeNow()) {
    showError("That time hasn't happened yet. Change the time or the date.");
    timeInput.focus();
    return;
  }

  let walk: Walk;
  try {
    walk = addWalk({ date, time: time || null, minutes, note: noteInput.value.trim(), place: currentPlace() });
  } catch {
    showError("This walk couldn't be saved. Check that your browser allows site storage.");
    return;
  }

  clearError();
  minutesInput.value = DEFAULT_MINUTES;
  noteInput.value = '';
  clearPlace();
  noteInput.style.height = '';
  pickedTime = null;
  renderTime();
  pickDate(daysAgo(0));
  renderWalks();
  showUndo(walk.id);
  void sync();
});

// Keep the list current when another tab changes it or the day rolls over.
window.addEventListener('storage', renderWalks);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    renderDate();
    renderTime();
    renderWalks();
    void sync();
  }
});

// Search for places near the last one that has a position.
startPlaceField(() => loadWalks().find((walk) => walk.place?.lat !== undefined)?.place ?? null);
renderDate();
renderTime();
setInterval(renderTime, 15_000);
onSync(renderWalks);
startAccount(() => {
  hideUndo();
  if (walkSheet.open) walkSheet.close();
  renderWalks();
});
renderWalks();
void sync();
