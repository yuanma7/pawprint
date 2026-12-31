// Deleting the account, and everything in it. The database checks the password, and only deletes the
// account once every photo file is gone.

import { byId, closeOnBackdrop } from './dom';
import { supabase } from './supabase';

type Answer = { status: 'wrong_password' | 'deleted' } | { status: 'files'; files: { bucket: string; path: string }[] };

const FAILED = 'Your account couldn’t be deleted. Check your signal and try again.';

const sheet = byId<HTMLDialogElement>('delete-account-sheet');
const passwordInput = byId<HTMLInputElement>('delete-password');
const errorText = byId('delete-account-error');
const button = byId<HTMLButtonElement>('confirm-delete-account');

let busy = false;

function showError(message: string): void {
  errorText.textContent = message;
  errorText.hidden = message === '';
}

/** Returns false if the password is wrong. Throws if anything is left. */
async function deleteAccount(password: string): Promise<boolean> {
  if (!supabase) throw new Error('No accounts');
  const removed = new Set<string>();
  for (;;) {
    const { data, error } = await supabase.rpc('delete_my_account', { password });
    if (error) throw error;
    const answer = data as Answer;
    if (answer.status !== 'files') return answer.status === 'deleted';
    // A file listed again wasn't removed, so asking again would go on forever.
    if (answer.files.some(({ bucket, path }) => removed.has(`${bucket}/${path}`))) throw new Error('Files are left');
    for (const bucket of new Set(answer.files.map((file) => file.bucket))) {
      const paths = answer.files.filter((file) => file.bucket === bucket).map(({ path }) => path);
      const { error: problem } = await supabase.storage.from(bucket).remove(paths);
      if (problem) throw problem;
      paths.forEach((path) => removed.add(`${bucket}/${path}`));
    }
  }
}

byId('delete-account').addEventListener('click', () => {
  passwordInput.value = '';
  showError('');
  sheet.showModal();
  passwordInput.focus();
});
const cancel = byId<HTMLButtonElement>('cancel-delete-account');
cancel.addEventListener('click', () => sheet.close());
closeOnBackdrop(sheet);
// Once it has started, it can't be called off.
sheet.addEventListener('cancel', (event) => {
  if (busy) event.preventDefault();
});
sheet.addEventListener('close', () => (passwordInput.value = ''));
passwordInput.addEventListener('input', () => showError(''));

/** The listener runs once the account is gone. */
export function startDeleteAccount(onDeleted: () => Promise<void>): void {
  byId('delete-account-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!passwordInput.value) {
      showError('Enter your password.');
      passwordInput.focus();
      return;
    }
    busy = true;
    button.disabled = cancel.disabled = true;
    button.textContent = 'Deleting…';
    showError('');
    try {
      if (await deleteAccount(passwordInput.value)) {
        await onDeleted();
        sheet.close();
      } else {
        showError('That password isn’t right. Try again.');
      }
    } catch (error) {
      console.warn('Could not delete the account', error);
      showError(FAILED);
    } finally {
      busy = false;
      button.disabled = cancel.disabled = false;
      button.textContent = 'Delete my account';
    }
  });
}
