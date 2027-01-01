import { byId } from './dom';
import type { Place } from './places';

// Walks, Places, Dogs and Account are tabs. The other screens cover the tabs until saved or closed.
export type Screen = 'walks' | 'places' | 'dogs' | 'account' | 'log' | 'dog' | 'place' | 'details' | 'profile';

const TABS: Screen[] = ['walks', 'places', 'dogs', 'account'];
const FORMS: Screen[] = ['log', 'dog', 'details', 'profile'];
const SCREENS: Screen[] = [...TABS, ...FORMS, 'place'];

type Listener = (screen: Screen, previous: Screen, place: Place | null) => void;

/** What the browser's history keeps for each screen. */
interface Entry {
  screen: Screen;
  depth: number;
  place: Place | null; // the one on show, on the place screen
  form: number; // tells a form apart from the next one opened on the same screen
}

let current: Screen = 'walks';
let depth = 0; // how many screens the phone's back button can still go back through
let returning = false; // the browser is going back, which takes a moment
let afterReturn: (() => void)[] = [];
const latestForm = new Map<Screen, number>();
const listeners: Listener[] = [];

function show(screen: Screen, place: Place | null): void {
  const previous = current;
  current = screen;
  document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((dialog) => dialog.close());
  for (const name of SCREENS) byId(`screen-${name}`).hidden = name !== screen;

  byId('tabs').hidden = !TABS.includes(screen);
  for (const name of TABS) {
    byId(`tab-${name}`).setAttribute('aria-current', name === screen ? 'page' : 'false');
  }
  if (previous !== screen) listeners.forEach((listener) => listener(screen, previous, place));
}

function goBackBy(steps: number): void {
  returning = true;
  history.go(-steps); // shows the screen there through the popstate listener below
}

function newEntry(screen: Screen, place: Place | null): Entry {
  const form = (latestForm.get(screen) ?? 0) + 1;
  latestForm.set(screen, form);
  return { screen, depth, place, form };
}

function focusTitle(screen: Screen): void {
  byId(`screen-${screen}`).querySelector<HTMLElement>('h1')?.focus();
}

export function currentScreen(): Screen {
  return current;
}

/**
 * Moves to a screen. Walks is always at the bottom of the browser's history, so the phone's
 * back button returns to it from anywhere, instead of leaving the app. Other screens go on top
 * of the one that opened them, so that going back returns there.
 */
export function goTo(screen: Screen, place: Place | null = null): void {
  if (screen === current || returning) return;
  if (screen === 'walks') {
    goBackBy(depth);
    return;
  }
  const switchingTabs = TABS.includes(screen) && current !== 'walks';
  if (switchingTabs) {
    history.replaceState(newEntry(screen, place), '');
  } else {
    depth += 1;
    history.pushState(newEntry(screen, place), '');
  }
  show(screen, place);
  focusTitle(screen);
}

/** Closes a form, and returns to the screen it was opened from. */
export function goBack(): void {
  if (returning) return; // going back twice could leave the app
  goBackBy(1);
}

/** Moves to a screen in place of this one, so that going back skips this one. */
export function replaceWith(screen: Screen, place: Place | null = null): void {
  if (returning) return;
  history.replaceState(newEntry(screen, place), '');
  show(screen, place);
  focusTitle(screen);
}

/** Runs once the app has finished going back, or right away if it isn't. */
export function whenSettled(run: () => void): void {
  if (returning) afterReturn.push(run);
  else run();
}

/** Runs after each move between screens, including with the phone's back button. */
export function onScreen(listener: Listener): void {
  listeners.push(listener);
}

// After a reload the app starts on Walks, whatever was open before.
history.replaceState(null, '');

window.addEventListener('popstate', (event: PopStateEvent) => {
  const state = event.state as Entry | null;
  const next = state?.depth ?? 0;
  if (state && next > depth && !TABS.includes(state.screen)) {
    history.go(depth - next); // going forward would open a finished form, so stay here
    return;
  }
  depth = next;
  if (state && FORMS.includes(state.screen) && state.form !== latestForm.get(state.screen)) {
    goBackBy(1); // another form was opened since, so what was typed in this one is gone
    return;
  }
  returning = false;
  show(state?.screen ?? 'walks', state?.place ?? null);
  const waiting = afterReturn;
  afterReturn = [];
  waiting.forEach((run) => run());
});

for (const name of TABS) byId(`tab-${name}`).addEventListener('click', () => goTo(name));
