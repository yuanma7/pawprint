import { avatar } from './avatar';
import { dateLabel, daysAgo, daysSinceMonday, durationLabel, timeLabel } from './dates';
import { byId } from './dom';
import { allDogs, dogNames, loadDogs, type Dog } from './dogs';
import { openWalk, openNewWalk } from './log-screen';
import { showPhoto } from './photos';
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

function walkItem(walk: Walk, everyDog: Dog[]): HTMLLIElement {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.addEventListener('click', () => openWalk(walk));

  const info = document.createElement('span');
  info.className = 'walk-info';
  info.append(line('walk-title', walk.place?.name ?? 'Walk'), line('walk-when', whenLabel(walk)));
  const dogs = everyDog.filter((dog) => walk.dogs?.includes(dog.id));
  if (dogs.length > 0) {
    const pack = document.createElement('span');
    pack.className = 'walk-dogs';
    pack.append(...dogs.map((dog) => avatar('avatar-walk', dog.photo)), line('walk-dog-names', dogNames(dogs)));
    info.append(pack);
  }
  if (walk.note) info.append(line('walk-note', walk.note));

  const side = document.createElement('span');
  side.className = 'walk-side';
  if (walk.photos?.length) {
    const shot = line('walk-shot', '');
    shot.setAttribute('role', 'img');
    shot.setAttribute('aria-label', walk.photos.length === 1 ? '1 photo' : `${walk.photos.length} photos`);
    showPhoto(shot, walk.photos[0]);
    side.append(shot);
  }
  side.append(line('walk-minutes', durationLabel(walk.minutes)));

  button.append(info, side);
  item.append(button);
  return item;
}

function dogWeek(dog: Dog, minutes: number, most: number): HTMLLIElement {
  const track = line('dog-track', '');
  track.setAttribute('aria-hidden', 'true');
  const bar = document.createElement('span');
  bar.style.width = minutes ? `max(12px, ${Math.round((minutes / most) * 100)}%)` : '0';
  track.append(bar);
  const item = document.createElement('li');
  item.append(avatar('avatar-week', dog.photo), line('dog-week-name', dog.name), track, line('dog-week-total', durationLabel(minutes)));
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
  byId('week').hidden = walks.length === 0;
  byId('week-count').textContent =
    thisWeek.length === 0 ? 'No walks yet' : thisWeek.length === 1 ? '1 walk' : `${thisWeek.length} walks`;

  // With several dogs, show how long each one walked instead of each day.
  const dogs = loadDogs();
  byId('week-days').hidden = dogs.length > 1;
  byId('week-dogs').hidden = dogs.length < 2;
  byId('week-dogs-count').textContent = byId('week-count').textContent;
  const perDog = dogs.map((dog) =>
    thisWeek.filter((walk) => walk.dogs?.includes(dog.id)).reduce((sum, walk) => sum + walk.minutes, 0),
  );
  byId('week-dog-list').replaceChildren(
    ...dogs.map((dog, i) => dogWeek(dog, perDog[i], Math.max(60, ...perDog))),
  );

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
  const everyDog = allDogs();
  list.replaceChildren(...walks.map((walk) => walkItem(walk, everyDog)));
  list.hidden = walks.length === 0;
  byId('empty').hidden = walks.length > 0;
  byId('waiting').hidden = !isWaiting();
  renderWeek(walks);
}

byId('new-walk').addEventListener('click', openNewWalk);
