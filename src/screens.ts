import { byId } from './dom';

// Walks, Dogs and Account are tabs. The log and dog forms cover the tabs until saved or closed.
export type Screen = 'walks' | 'dogs' | 'account' | 'log' | 'dog';

const TABS: Screen[] = ['walks', 'dogs', 'account'];
const SCREENS: Screen[] = [...TABS, 'log', 'dog'];

type Listener = (screen: Screen, previous: Screen) => void;

let current: Screen = 'walks';
let depth = 0; // how many screens the phone's back button can still go back through
let returning = false; // the browser is going back, which takes a moment
const listeners: Listener[] = [];

function show(screen: Screen): void {
  const previous = current;
  current = screen;
  document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((dialog) => dialog.close());
  for (const name of SCREENS) byId(`screen-${name}`).hidden = name !== screen;

  byId('tabs').hidden = !TABS.includes(screen);
  for (const name of TABS) {
    byId(`tab-${name}`).setAttribute('aria-current', name === screen ? 'page' : 'false');
  }
  if (previous !== screen) listeners.forEach((listener) => listener(screen, previous));
}

export function currentScreen(): Screen {
  return current;
}

/**
 * Moves to a screen. Walks is always at the bottom of the browser's history, so the phone's
 * back button returns to it from anywhere, instead of leaving the app. A form goes on top of
 * the screen that opened it, so that going back returns there.
 */
export function goTo(screen: Screen): void {
  if (screen === current || returning) return;
  if (screen === 'walks') {
    returning = true;
    history.go(-depth); // shows Walks through the popstate listener below
    return;
  }
  const switchingTabs = TABS.includes(screen) && current !== 'walks';
  if (switchingTabs) {
    history.replaceState({ screen, depth }, '');
  } else {
    depth += 1;
    history.pushState({ screen, depth }, '');
  }
  show(screen);
  byId(`screen-${screen}`).querySelector<HTMLElement>('h1')?.focus();
}

/** Closes a form, and returns to the screen it was opened from. */
export function goBack(): void {
  if (returning) return; // going back twice could leave the app
  returning = true;
  history.back();
}

/** Runs after each move between screens, including with the phone's back button. */
export function onScreen(listener: Listener): void {
  listeners.push(listener);
}

// After a reload the app starts on Walks, whatever was open before.
history.replaceState(null, '');

window.addEventListener('popstate', (event: PopStateEvent) => {
  returning = false;
  const state = event.state as { screen: Screen; depth: number } | null;
  const next = state?.depth ?? 0;
  if (state && next > depth && !TABS.includes(state.screen)) {
    history.go(depth - next); // going forward would open a finished form, so stay here
    return;
  }
  depth = next;
  show(state?.screen ?? 'walks');
});

for (const name of TABS) byId(`tab-${name}`).addEventListener('click', () => goTo(name));
