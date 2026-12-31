// The walk reminder: from a chosen hour, Walks names the dogs that haven't been out today. It is only
// shown in the app. The setting is kept on this device, and in the account for other devices.

import { daysAgo } from './dates';
import { byId } from './dom';
import { dogNames, loadDogs, type Dog } from './dogs';
import { supabase } from './supabase';
import { currentAccount, loadWalks } from './walks';

interface Reminder {
  on: boolean;
  hour: number;
  unsent?: boolean; // changed here, and the account doesn't know yet
}

const HOURS = [
  { hour: 12, text: '12 PM' },
  { hour: 18, text: '6 PM' },
  { hour: 20, text: '8 PM' },
];
const USUAL: Reminder = { on: true, hour: 18 };
const LOCAL_KEY = 'pawprint.reminder';
const SKIPPED_KEY = 'pawprint.reminder-skipped'; // the day "Not today" was tapped

const keyFor = (key: string, account: string | null) => (account ? `${key}.${account}` : key);
const isHour = (value: unknown): value is number => HOURS.some(({ hour }) => hour === value);

let onChange: () => void = () => {};
let sending = false;

function readReminder(account: string | null): Reminder {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(LOCAL_KEY, account)) ?? 'null');
    if (typeof saved?.on === 'boolean' && isHour(saved.hour)) return saved;
  } catch {
    // Use the usual one.
  }
  return USUAL;
}

function writeReminder(account: string | null, reminder: Reminder): void {
  try {
    localStorage.setItem(keyFor(LOCAL_KEY, account), JSON.stringify(reminder));
  } catch (error) {
    console.warn('Could not keep the walk reminder', error);
  }
}

// ---------- On Walks ----------

/** Dogs that have been on a walk before, but not today, once it is time to say so. */
export function dogsNotOut(): Dog[] {
  const account = currentAccount();
  const { on, hour } = readReminder(account);
  const today = daysAgo(0);
  if (!on || new Date().getHours() < hour) return [];
  if (localStorage.getItem(keyFor(SKIPPED_KEY, account)) === today) return [];
  const walks = loadWalks();
  const outOn = (dog: Dog, date?: string) =>
    walks.some((walk) => walk.dogs?.includes(dog.id) && (date === undefined || walk.date === date));
  return loadDogs().filter((dog) => outOn(dog) && !outOn(dog, today));
}

export function renderReminder(): void {
  const dogs = dogsNotOut();
  byId('reminder').hidden = dogs.length === 0;
  byId('reminder-text').textContent = `${dogNames(dogs)} ${dogs.length > 1 ? 'haven’t' : 'hasn’t'} been out today`;
}

byId('not-today').addEventListener('click', () => {
  localStorage.setItem(keyFor(SKIPPED_KEY, currentAccount()), daysAgo(0));
  onChange();
  byId('new-walk').focus(); // the button that was tapped has gone
});

// ---------- On Account ----------

function change(next: Partial<Reminder>): void {
  const account = currentAccount();
  writeReminder(account, { ...readReminder(account), ...next, unsent: account !== null });
  localStorage.removeItem(keyFor(SKIPPED_KEY, account));
  onChange();
  void send();
}

const hourButtons = HOURS.map(({ hour, text }) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.addEventListener('click', () => change({ hour }));
  byId('reminder-hours').append(button);
  return { hour, button };
});
byId('reminder-switch').addEventListener('click', () => change({ on: !readReminder(currentAccount()).on }));

export function renderReminderSetting(): void {
  const { on, hour } = readReminder(currentAccount());
  byId('reminder-switch').setAttribute('aria-checked', String(on));
  byId('reminder-hours').hidden = !on;
  for (const choice of hourButtons) choice.button.setAttribute('aria-pressed', String(choice.hour === hour));
}

// ---------- In the account ----------

async function send(): Promise<void> {
  const account = currentAccount();
  if (!supabase || !account || sending) return;
  sending = true;
  try {
    for (;;) {
      const { on, hour, unsent } = readReminder(account);
      if (!unsent || currentAccount() !== account) return;
      const { error } = await supabase.auth.updateUser({ data: { remind: on, remind_at: hour } });
      if (error) throw error;
      const now = readReminder(account);
      // It may have been changed again while this was being sent.
      if (now.on === on && now.hour === hour) writeReminder(account, { on, hour });
    }
  } catch (error) {
    console.warn('Could not save the walk reminder to the account, will try again', error);
  } finally {
    sending = false;
  }
}

/** Uses the setting in the account, unless it was changed here since. */
export function receiveReminder(account: string, saved: Record<string, unknown> | undefined): void {
  if (sending) return;
  if (readReminder(account).unsent) return void send();
  const { remind, remind_at: hour } = saved ?? {};
  if (typeof remind !== 'boolean' || !isHour(hour)) return;
  writeReminder(account, { on: remind, hour });
  onChange();
}

/** Clears an account's setting from this device, unless the account doesn't have it yet. */
export function forgetReminder(account: string): void {
  if (!readReminder(account).unsent) localStorage.removeItem(keyFor(LOCAL_KEY, account));
  localStorage.removeItem(keyFor(SKIPPED_KEY, account));
}

/** The listener runs after the setting changes, or the reminder is put off. */
export function startReminder(listener: () => void): void {
  onChange = listener;
}

window.addEventListener('online', () => void send());
