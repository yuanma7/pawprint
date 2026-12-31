import { byId } from './dom';

const SHOW_MS = 3000;

let timer: number | undefined;
let undo: (() => void) | null = null;

export function hideToast(): void {
  clearTimeout(timer);
  undo = null;
  byId('toast').hidden = true;
}

/** Shows a short message above a screen's main button, with Undo if there is a way to. */
export function showToast(
  message: string,
  onUndo: (() => void) | null = null,
  place: 'walks-status' | 'dogs-status' | 'place-status' | 'auth-status' = 'walks-status',
): void {
  hideToast();
  byId(place).append(byId('toast'));
  undo = onUndo;
  byId('toast-text').textContent = message;
  byId('undo').hidden = onUndo === null;
  byId('toast').hidden = false;
  timer = window.setTimeout(hideToast, SHOW_MS);
}

byId('undo').addEventListener('click', () => {
  const run = undo;
  hideToast();
  run?.();
});
