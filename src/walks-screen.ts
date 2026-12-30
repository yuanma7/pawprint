import { dateLabel, daysAgo, daysSinceMonday, durationLabel, timeLabel } from './dates';
import { byId } from './dom';
import { openWalk, openNewWalk } from './log-screen';
import { isWaiting } from './sync';
import { loadWalks, type Walk } from './walks';

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const BAR_MAX = 60; // px, for the day with the most minutes
const BAR_MIN = 12;

/** "Today, 6:30 PM", or just "Today" for a walk with no start time. */
export function whenLabel(walk: Walk): string {
  return walk.time ? `${dateLabel(walk.date)}, ${timeLabel(walk.time)}` : dateLabel(walk.date);
}

function line(className: string, text: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

function walkItem(walk: Walk): HTMLLIElement {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.addEventListener('click', () => openWalk(walk));

  const info = document.createElement('span');
  info.className = 'walk-info';
  info.append(line('walk-title', walk.place?.name ?? 'Walk'), line('walk-when', whenLabel(walk)));
  if (walk.note) info.append(line('walk-note', walk.note));

  button.append(info, line('walk-minutes', `${walk.minutes} min`));
  item.append(button);
  return item;
}

function renderWeek(walks: Walk[]): void {
  const today = daysSinceMonday();
  const thisWeek = walks.filter((walk) => walk.date >= daysAgo(today));
  const perDay = DAY_LETTERS.map((_, day) => {
    if (day > today) return 0;
    const date = daysAgo(today - day);
    return thisWeek.filter((walk) => walk.date === date).reduce((sum, walk) => sum + walk.minutes, 0);
  });
  const total = perDay.reduce((sum, minutes) => sum + minutes, 0);
  const most = Math.max(60, ...perDay);

  byId('week-total').textContent = durationLabel(total);
  byId('week-count').textContent = thisWeek.length === 1 ? '1 walk' : `${thisWeek.length} walks`;

  const chart = byId('week-chart');
  chart.setAttribute('aria-label', `Minutes walked each day, Monday to Sunday: ${perDay.join(', ')}`);
  chart.replaceChildren(
    ...perDay.map((minutes, day) => {
      const column = document.createElement('div');
      column.classList.toggle('is-today', day === today);
      const bar = document.createElement('div');
      bar.className = minutes ? 'bar' : 'bar is-empty';
      if (minutes) bar.style.height = `${Math.round(BAR_MIN + (minutes / most) * (BAR_MAX - BAR_MIN))}px`;
      column.append(bar, line('bar-day', DAY_LETTERS[day]));
      return column;
    }),
  );
}

export function renderWalks(): void {
  const walks = loadWalks();
  const list = byId('walks');
  list.replaceChildren(...walks.map(walkItem));
  list.hidden = walks.length === 0;
  byId('empty').hidden = walks.length > 0;
  byId('waiting').hidden = !isWaiting();
  renderWeek(walks);
}

byId('new-walk').addEventListener('click', openNewWalk);
