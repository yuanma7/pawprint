import { daysAgo, firstWeekday, fromKey, PHONE, toKey } from './dates';
import { byId, closeOnBackdrop } from './dom';

const YEARS = 28; // enough for the birthday of the oldest dog

const dialog = byId<HTMLDialogElement>('calendar');
const monthName = byId<HTMLButtonElement>('month-name');
const monthDays = byId('month-days');
const nextMonth = byId<HTMLButtonElement>('next-month');
const grid = byId('calendar-grid');

byId('weekdays').replaceChildren(
  ...Array.from({ length: 7 }, (_, i) => {
    const name = document.createElement('span');
    // June 7, 2026 was a Sunday.
    name.textContent = new Date(2026, 5, 7 + firstWeekday() + i).toLocaleDateString(PHONE, { weekday: 'short' });
    return name;
  }),
);

let mode: 'day' | 'month' | 'year' = 'day';
let month = new Date(); // first day of the month on show
let selected: string | null = null;
let onPick: (key: string) => void = () => {};

function renderDays(): void {
  const today = daysAgo(0);
  const year = month.getFullYear();
  const index = month.getMonth();

  const name = month.toLocaleDateString(PHONE, { month: 'long', year: 'numeric' });
  byId('month-text').textContent = name;
  monthName.setAttribute('aria-label', `${name}, change year`);
  nextMonth.disabled = toKey(new Date(year, index + 1, 1)) > today;

  const dayCount = new Date(year, index + 1, 0).getDate();
  monthDays.replaceChildren(
    ...Array.from({ length: dayCount }, (_, i) => {
      const date = new Date(year, index, i + 1);
      const key = toKey(date);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = String(i + 1);
      button.disabled = key > today;
      button.classList.toggle('is-today', key === today);
      button.setAttribute('aria-pressed', String(key === selected));
      button.setAttribute(
        'aria-label',
        date.toLocaleDateString(PHONE, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
      );
      if (i === 0) button.style.gridColumnStart = String(((date.getDay() - firstWeekday() + 7) % 7) + 1);
      button.addEventListener('click', () => {
        dialog.close();
        onPick(key);
      });
      return button;
    }),
  );
}

function choice(text: string, chosen: boolean, disabled: boolean, choose: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.disabled = disabled;
  button.setAttribute('aria-pressed', String(chosen));
  button.addEventListener('click', choose);
  return button;
}

function renderYears(): void {
  byId('calendar-title').textContent = 'Year';
  const thisYear = new Date().getFullYear();
  grid.replaceChildren(
    ...Array.from({ length: YEARS }, (_, i) => {
      const year = thisYear - i;
      return choice(String(year), selected !== null && year === month.getFullYear(), false, () => {
        month = new Date(year, month.getMonth(), 1);
        setMode('month');
      });
    }),
  );
}

function renderMonths(): void {
  const year = month.getFullYear();
  byId('calendar-title').textContent = `Month in ${year}`;
  grid.replaceChildren(
    ...Array.from({ length: 12 }, (_, i) => {
      const first = new Date(year, i, 1);
      const chosen = selected !== null && i === month.getMonth();
      return choice(
        first.toLocaleDateString(PHONE, { month: 'short' }),
        chosen,
        toKey(first) > daysAgo(0),
        () => {
          month = first;
          setMode('day');
        },
      );
    }),
  );
}

function render(): void {
  byId('calendar-days').hidden = mode !== 'day';
  byId('calendar-pick').hidden = mode === 'day';
  if (mode === 'day') renderDays();
  else if (mode === 'month') renderMonths();
  else renderYears();
}

/** Changes what is on show, and keeps the keyboard's place on it. */
function setMode(next: typeof mode): void {
  mode = next;
  render();
  const view = mode === 'day' ? monthDays : grid;
  const target =
    view.querySelector<HTMLButtonElement>('[aria-pressed="true"]:not(:disabled)') ??
    view.querySelector<HTMLButtonElement>('button:not(:disabled)');
  target?.focus();
}

function changeMonth(by: number): void {
  month = new Date(month.getFullYear(), month.getMonth() + by, 1);
  render();
}

byId('prev-month').addEventListener('click', () => changeMonth(-1));
nextMonth.addEventListener('click', () => changeMonth(1));
monthName.addEventListener('click', () => setMode('year'));
byId('cancel-calendar').addEventListener('click', () => dialog.close());
closeOnBackdrop(dialog);

/** With no date yet, it asks for the year first, as a birthday is usually years ago. */
export function openCalendar(date: string | null, pick: (key: string) => void, label: string): void {
  const start = date ? fromKey(date) : new Date();
  month = new Date(start.getFullYear(), start.getMonth(), 1);
  selected = date;
  onPick = pick;
  dialog.setAttribute('aria-label', label);
  dialog.showModal();
  setMode(date ? 'day' : 'year');
}
