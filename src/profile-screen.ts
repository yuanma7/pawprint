// The form for the person's own photo and first name.

import { firstName, profilePhoto, saveProfile } from './account';
import { face } from './avatar';
import { byId } from './dom';
import { photoPicker } from './photo-picker';
import { goBack, goTo, onScreen } from './screens';

const nameInput = byId<HTMLInputElement>('profile-name');
const errorText = byId('profile-error');
let opened = 0;
let saving = false;

function showError(message: string): void {
  errorText.textContent = message;
  errorText.hidden = message === '';
}

const picker = photoPicker({
  id: 'profile-photo',
  album: 'profile',
  of: 'of you',
  draw: (photo) => face('avatar-form', firstName(), photo),
  onError: showError,
});

byId('edit-profile').addEventListener('click', () => {
  opened += 1;
  showError('');
  nameInput.value = firstName();
  picker.open(profilePhoto());
  goTo('profile');
  byId('profile-panel').scrollTop = 0;
});
byId('profile-back').addEventListener('click', goBack);
nameInput.addEventListener('input', () => showError(''));

byId('screen-profile').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saving) return;
  const name = nameInput.value.trim();
  if (!name) {
    showError('Enter your first name.');
    nameInput.focus();
    return;
  }
  const current = opened;
  const button = byId<HTMLButtonElement>('save-profile');
  saving = button.disabled = true;
  showError('');
  try {
    const photo = await picker.chosen();
    if (opened !== current) return; // they left while the photo was being prepared
    const problem = await saveProfile(name, photo);
    if (opened !== current) return;
    if (problem) showError(problem);
    else goBack();
  } finally {
    saving = button.disabled = false;
  }
});

onScreen((_, previous) => {
  if (previous !== 'profile') return;
  opened += 1;
  picker.close();
});
