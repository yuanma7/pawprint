import { openSignIn } from './account';
import { byId, closeOnBackdrop } from './dom';
import { reportNote, type Reason, type SharedNote } from './shared-places';
import { showToast } from './toast';
import { currentAccount } from './walks';

const REASONS: { value: Reason; text: string }[] = [
  { value: 'wrong', text: 'It’s wrong or out of date' },
  { value: 'rude', text: 'Rude or upsetting' },
  { value: 'private', text: 'Shows private information' },
  { value: 'spam', text: 'Spam or an ad' },
];

const sheet = byId<HTMLDialogElement>('report-sheet');
const errorText = byId('report-error');
const sendButton = byId<HTMLButtonElement>('send-report');

let note: SharedNote | null = null;
let why: Reason | null = null;
let onReported: (note: SharedNote) => void = () => {};

const buttons = REASONS.map(({ value, text }) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.addEventListener('click', () => {
    why = value;
    render();
  });
  byId('report-reasons').append(button);
  return { value, button };
});

function render(problem = ''): void {
  for (const { value, button } of buttons) button.setAttribute('aria-pressed', String(value === why));
  errorText.textContent = problem;
  errorText.hidden = problem === '';
}

export function openReport(reported: SharedNote, listener: (note: SharedNote) => void): void {
  note = reported;
  onReported = listener;
  why = null;
  const isGuest = currentAccount() === null;
  byId('report-text').textContent = isGuest
    ? 'You need an account to report a note. Your walks, dogs and places will be added to it.'
    : 'We’ll check it. The person who wrote it won’t know it was you.';
  byId('report-form').hidden = isGuest;
  byId('report-guest').hidden = !isGuest;
  render();
  sheet.showModal();
}

sendButton.addEventListener('click', async () => {
  const reported = note;
  if (!reported || sendButton.disabled) return;
  if (!why) return render('Choose what’s wrong.');
  sendButton.disabled = true;
  render();
  try {
    await reportNote(reported.id, why);
  } catch (error) {
    console.warn('Could not send the report', error);
    render('Your report couldn’t be sent. Check your signal and try again.');
    return;
  } finally {
    sendButton.disabled = false;
  }
  sheet.close();
  onReported(reported);
  showToast('Report sent. Thank you.', null, 'place-status');
});
byId('cancel-report').addEventListener('click', () => sheet.close());
closeOnBackdrop(sheet);
for (const [id, mode] of [['report-create', 'create'], ['report-sign-in', 'sign-in']] as const) {
  byId(id).addEventListener('click', () => {
    sheet.close();
    openSignIn(mode);
  });
}
