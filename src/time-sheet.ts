import { daysAgo, minutesAgo, timeLabel, timeNow } from './dates';
import { byId, closeOnBackdrop } from './dom';

export interface Start {
  date: string; // YYYY-MM-DD
  time: string | null; // HH:MM on a 24-hour clock
}

const pad = (value: number) => String(value).padStart(2, '0');

const FACES = {
  hour: { name: 'Choose the hour', labels: ['12', ...Array.from({ length: 11 }, (_, i) => String(i + 1))] },
  minute: { name: 'Choose the minutes', labels: Array.from({ length: 12 }, (_, i) => pad(i * 5)) },
};
const NUMBER_DISTANCE = 39.7; // from the middle of the clock, as a percentage of its width

const sheet = byId<HTMLDialogElement>('time-sheet');
const dial = byId('dial');
const hourButton = byId<HTMLButtonElement>('time-hour');
const minuteButton = byId<HTMLButtonElement>('time-minute');
const doneButton = byId<HTMLButtonElement>('time-done');

let face: keyof typeof FACES = 'hour';
let hours = 12; // 0 to 23
let minutes = 0;
let date = '';
let length = 0; // minutes walked, to say when the walk ends
let turning = false;
let onPick: (start: Start) => void = () => {};

const time = () => `${pad(hours)}:${pad(minutes)}`;

// The same 12 buttons show the hours and then the minutes.
const numbers = FACES.hour.labels.map((_, i) => {
  const angle = (i * Math.PI) / 6;
  const button = document.createElement('button');
  button.type = 'button';
  button.style.left = `${50 + NUMBER_DISTANCE * Math.sin(angle)}%`;
  button.style.top = `${50 - NUMBER_DISTANCE * Math.cos(angle)}%`;
  button.addEventListener('click', (event) => {
    if (event.detail > 0) return; // a finger or mouse, which the clock itself handles
    choose(i);
    showFace('minute');
  });
  return button;
});
dial.append(...numbers);

function render(): void {
  const { name, labels } = FACES[face];
  const chosen = face === 'hour' ? hours % 12 : minutes / 5; // no number is chosen at 7:12
  dial.setAttribute('aria-label', name);
  numbers.forEach((button, i) => {
    button.textContent = labels[i];
    button.setAttribute('aria-pressed', String(i === chosen));
  });
  byId('dial-hand').style.rotate = `${chosen * 30}deg`;

  const hourText = String(hours % 12 || 12);
  hourButton.textContent = hourText;
  hourButton.setAttribute('aria-label', `Hour ${hourText}`);
  hourButton.setAttribute('aria-pressed', String(face === 'hour'));
  minuteButton.textContent = pad(minutes);
  minuteButton.setAttribute('aria-label', `Minutes ${pad(minutes)}`);
  minuteButton.setAttribute('aria-pressed', String(face === 'minute'));
  byId('time-am').setAttribute('aria-pressed', String(hours < 12));
  byId('time-pm').setAttribute('aria-pressed', String(hours >= 12));

  const isFuture = date === daysAgo(0) && time() > timeNow();
  const end = hours * 60 + minutes + length;
  const endLabel = timeLabel(`${pad(Math.floor(end / 60) % 24)}:${pad(end % 60)}`);
  byId('time-hint').textContent = isFuture
    ? 'This time hasn’t happened yet.'
    : length > 0
      ? `${length} min walk, ends ${endLabel}`
      : '';
  doneButton.disabled = isFuture;
}

function choose(index: number): void {
  if (face === 'hour') hours = index + (hours < 12 ? 0 : 12);
  else minutes = index * 5;
  render();
}

function showFace(next: typeof face): void {
  face = next;
  render();
}

/** Points the hand at the finger, unless it is too near the middle to tell the direction. */
function aim(event: PointerEvent): void {
  const box = dial.getBoundingClientRect();
  const x = event.clientX - box.left - box.width / 2;
  const y = event.clientY - box.top - box.height / 2;
  if (Math.hypot(x, y) < box.width * 0.1) return;
  choose((Math.round((Math.atan2(x, -y) / Math.PI) * 6) + 12) % 12);
}

dial.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  turning = true;
  dial.setPointerCapture(event.pointerId); // so that the finger can leave the clock while turning
  aim(event);
});
dial.addEventListener('pointermove', (event) => {
  if (turning) aim(event);
});
dial.addEventListener('pointerup', (event) => {
  if (!turning) return;
  turning = false;
  aim(event);
  showFace('minute');
});
dial.addEventListener('pointercancel', () => {
  turning = false;
});

hourButton.addEventListener('click', () => showFace('hour'));
minuteButton.addEventListener('click', () => showFace('minute'));
byId('time-am').addEventListener('click', () => {
  hours %= 12;
  render();
});
byId('time-pm').addEventListener('click', () => {
  hours = (hours % 12) + 12;
  render();
});

for (const button of byId('time-agos').querySelectorAll('button')) {
  button.addEventListener('click', () => {
    sheet.close();
    onPick(minutesAgo(Number(button.dataset.minutes))); // may be yesterday, just after midnight
  });
}
doneButton.addEventListener('click', () => {
  sheet.close();
  onPick({ date, time: time() });
});
byId('time-cancel').addEventListener('click', () => sheet.close());
closeOnBackdrop(sheet);

/** Opens the clock. Nothing changes until Done or one of the shortcuts is tapped. */
export function openTimeSheet(start: Start, minutesWalked: number, pick: (start: Start) => void): void {
  // An older walk may have no time, so the clock then begins at noon.
  [hours, minutes] = (start.time ?? '12:00').split(':').map(Number);
  date = start.date;
  length = Number.isInteger(minutesWalked) && minutesWalked > 0 ? minutesWalked : 0;
  onPick = pick;
  turning = false;
  byId('time-today').hidden = date !== daysAgo(0);
  showFace('hour');
  sheet.showModal();
  hourButton.focus();
}
