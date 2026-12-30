import { byId } from './dom';

// Walks and Account are tabs. Log walk covers the tabs until it is saved or closed.
export type Screen = 'walks' | 'account' | 'log';

const SCREENS: Screen[] = ['walks', 'account', 'log'];

let current: Screen = 'walks';
let hasTabs = false;
let onLeave: () => void = () => {};

function show(screen: Screen): void {
  if (screen !== current) onLeave();
  current = screen;
  document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((dialog) => dialog.close());
  for (const name of SCREENS) byId(`screen-${name}`).hidden = name !== screen;

  byId('tabs').hidden = !hasTabs || screen === 'log';
  for (const name of ['walks', 'account']) {
    byId(`tab-${name}`).setAttribute('aria-current', name === screen ? 'page' : 'false');
  }
}

/**
 * Moves to a screen. Walks is always at the bottom of the browser's history, so the phone's
 * back button returns to it from anywhere, instead of leaving the app.
 */
export function goTo(screen: Screen): void {
  if (screen === current) return;
  if (screen === 'walks') {
    history.back(); // shows Walks through the popstate listener below
    return;
  }
  if (current === 'walks') history.pushState({ screen }, '');
  else history.replaceState({ screen }, '');
  show(screen);
  byId(`screen-${screen}`).querySelector<HTMLElement>('h1')?.focus();
}

export function setTabs(visible: boolean): void {
  hasTabs = visible;
  show(current);
}

/** Runs when the person leaves a screen, including with the phone's back button. */
export function onLeaveScreen(listener: () => void): void {
  onLeave = listener;
}

// After a reload the app starts on Walks, whatever was open before.
history.replaceState(null, '');

window.addEventListener('popstate', (event: PopStateEvent) => {
  const screen = (event.state as { screen?: Screen } | null)?.screen;
  // Going forward to a finished form would show it empty, so only the tab can be returned to.
  show(screen === 'account' ? 'account' : 'walks');
});

byId('tab-walks').addEventListener('click', () => goTo('walks'));
byId('tab-account').addEventListener('click', () => goTo('account'));
