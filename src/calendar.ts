import { daysAgo, fromKey, toKey } from './dates';
import { byId, closeOnBackdrop } from './dom';

const dialog = byId<HTMLDialogElement>('calendar');
const monthName = byId('month-name');
const monthDays = byId('month-days');
const nextMonth = byId<HTMLButtonElement>('next-month');

let month = new Date(); // first day of the month on show
let selected = '';
let onPick: (key: string) => void = () => {};

function render(): void {
  const today = daysAgo(0);
  const year = month.getFullYear();
  const index = month.getMonth();

  monthName.textContent = month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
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
        date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
      );
      if (i === 0) button.style.gridColumnStart = String(date.getDay() + 1);
      button.addEventListener('click', () => {
        dialog.close();
        onPick(key);
      });
      return button;
    }),
  );
}

function changeMonth(by: number): void {
  month = new Date(month.getFullYear(), month.getMonth() + by, 1);
  render();
}

byId('prev-month').addEventListener('click', () => changeMonth(-1));
nextMonth.addEventListener('click', () => changeMonth(1));
byId('cancel-calendar').addEventListener('click', () => dialog.close());
closeOnBackdrop(dialog);

export function openCalendar(date: string, pick: (key: string) => void): void {
  const start = fromKey(date);
  month = new Date(start.getFullYear(), start.getMonth(), 1);
  selected = date;
  onPick = pick;
  render();
  dialog.showModal();
  monthDays.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
}
