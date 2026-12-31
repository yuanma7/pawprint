import { avatar } from './avatar';
import { openCalendar } from './calendar';
import { confirmDelete } from './confirm-delete';
import { cropPhoto } from './crop-photo';
import { ageLabel, longDate } from './dates';
import { byId, line } from './dom';
import { loadDogs, saveDog, type Dog } from './dogs';
import { closePicture, discardDrafts, draftDogPhoto, dropPhotos, keepDrafts, openPicture, type Crop } from './photos';
import { lastOn } from './place-words';
import { goBack, goTo, onScreen } from './screens';
import { hideToast, showToast } from './toast';
import { loadWalks, type Walk } from './walks';

const form = byId<HTMLFormElement>('screen-dog');
const nameInput = byId<HTMLInputElement>('dog-name');
const breedInput = byId<HTMLInputElement>('dog-breed');
const birthdayButton = byId<HTMLButtonElement>('dog-birthday');
const errorText = byId('dog-error');
const adjustButton = byId<HTMLButtonElement>('adjust-photo');
const removeButton = byId<HTMLButtonElement>('remove-photo');

let editing: Dog | null = null; // null while adding a dog
let birthday: string | null = null;
let photo: string | null = null;
let original: { image: HTMLImageElement; crop: Crop } | null = null; // the whole photo, until the form closes
let opened = 0; // changes each time the form opens, so that a late photo isn't added to another dog
let choosing: Promise<void> = Promise.resolve();
let saving = false;
let settingUp = false; // the first dog of a new account
let onAdded: ((dog: Dog) => void) | null = null; // set when a walk is waiting for the dog
let onChange: () => void = () => {};

/** "Beagle, 4 years old", with only the parts that are known. */
function aboutDog({ breed, birthday }: Dog): string {
  const known = [breed, birthday && ageLabel(birthday)].filter(Boolean);
  return known.join(', ');
}

function lastWalk(dog: Dog, walks: Walk[]): string {
  const last = walks.find((walk) => walk.dogs?.includes(dog.id)); // they are newest first
  return last ? `Last walk: ${lastOn(last.date).replace(/^on /, '')}` : 'No walks yet';
}

function dogCard(dog: Dog, walks: Walk[]): HTMLLIElement {
  const info = document.createElement('span');
  info.className = 'dog-info';
  const about = aboutDog(dog);
  info.append(line('dog-name', dog.name), ...(about ? [line('dog-about', about)] : []), line('dog-last', lastWalk(dog, walks)));
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', `Edit ${dog.name}`);
  button.append(avatar('avatar-card', dog.photo), info);
  button.addEventListener('click', () => open(dog, null));

  const item = document.createElement('li');
  item.append(button);
  return item;
}

export function renderDogs(): void {
  const dogs = loadDogs();
  const walks = loadWalks();
  byId('dogs').replaceChildren(...dogs.map((dog) => dogCard(dog, walks)));
  byId('dogs').hidden = dogs.length === 0;
  byId('no-dogs').hidden = dogs.length > 0;
}

function renderBirthday(): void {
  const text = birthday ? longDate(birthday) : 'Choose a date';
  byId('dog-birthday-text').textContent = text;
  birthdayButton.classList.toggle('is-unset', birthday === null);
  birthdayButton.setAttribute('aria-label', birthday ? `Birthday ${text}, change` : 'Choose a birthday');
}

function renderPhoto(): void {
  byId('dog-photo').replaceChildren(avatar('avatar-form', photo));
  byId('dog-photo-text').textContent = photo ? 'Change photo' : 'Add photo';
  adjustButton.hidden = original === null;
  removeButton.hidden = photo === null;
}

function setOriginal(next: typeof original): void {
  if (original && original.image !== next?.image) closePicture(original.image);
  original = next;
}

/** Shows the photo to be moved and zoomed, then uses the part that was chosen. */
async function adjustPhoto(image: HTMLImageElement, start: Crop | null): Promise<void> {
  const current = opened;
  const crop = await cropPhoto(image, start);
  if (!crop) return;
  const id = await draftDogPhoto(image, crop);
  if (opened !== current) return;
  photo = id;
  setOriginal({ image, crop });
  showError('');
  renderPhoto();
}

async function choosePhoto(file: File): Promise<void> {
  const current = opened;
  let image: HTMLImageElement | null = null;
  try {
    image = await openPicture(file);
    if (opened === current) await adjustPhoto(image, null);
  } catch {
    if (opened === current) showError("That photo couldn't be opened. Try a different one.");
  } finally {
    if (image && original?.image !== image) closePicture(image); // cancelled
  }
}

function showError(message: string): void {
  errorText.textContent = message;
  errorText.hidden = message === '';
}

function open(dog: Dog | null, added: ((dog: Dog) => void) | null, isSetUp = false): void {
  hideToast();
  showError('');
  editing = dog;
  onAdded = added;
  settingUp = isSetUp;
  nameInput.value = dog?.name ?? '';
  breedInput.value = dog?.breed ?? '';
  birthday = dog?.birthday ?? null;
  byId('dog-title').textContent = dog ? `Edit ${dog.name}` : settingUp ? 'Set up your dog' : 'Add a dog';
  byId('dog-back').hidden = settingUp;
  byId('set-up-sign-out').hidden = !settingUp;
  byId('set-up-hint').hidden = !settingUp;
  byId('delete-dog').hidden = dog === null;
  discardDrafts('dog');
  opened += 1;
  setOriginal(null);
  photo = dog?.photo ?? null;
  renderPhoto();
  renderBirthday();
  goTo('dog');
  byId('dog-panel').scrollTop = 0;
}

/** Opens the form for a new dog. With a listener, it returns to the walk being logged. */
export function openNewDog(added: ((dog: Dog) => void) | null = null): void {
  open(null, added);
}

/** The first thing a new account sees. */
export function openSetUpDog(): void {
  open(null, null, true);
}

byId('new-dog').addEventListener('click', () => openNewDog());
byId('dog-back').addEventListener('click', goBack);
nameInput.addEventListener('input', () => showError(''));
const photoInput = byId<HTMLInputElement>('dog-photo-input');
photoInput.addEventListener('change', () => {
  const file = photoInput.files?.[0];
  photoInput.value = '';
  if (file) choosing = choosing.then(() => choosePhoto(file));
});
// The saved photo is only deleted once the form is saved, so going back keeps it.
removeButton.addEventListener('click', () => {
  photo = null;
  setOriginal(null);
  showError('');
  renderPhoto();
  photoInput.focus();
});
adjustButton.addEventListener('click', () => {
  const chosen = original;
  if (chosen) choosing = choosing.then(() => adjustPhoto(chosen.image, chosen.crop)).catch(() => showError("That photo couldn't be changed."));
});
birthdayButton.addEventListener('click', () =>
  openCalendar(
    birthday,
    (date) => {
      birthday = date;
      renderBirthday();
    },
    'Choose a birthday',
  ),
);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saving) return;
  const name = nameInput.value.trim();
  if (!name) {
    showError('Enter your dog’s name.');
    nameInput.focus();
    return;
  }

  const current = opened;
  const oldPhoto = editing?.photo;
  let dog: Dog;
  saving = true;
  try {
    await choosing;
    if (opened !== current) return; // they left while the photo was being prepared
    if (photo) await keepDrafts([photo]);
    dog = saveDog({ ...editing, name, breed: breedInput.value.trim(), birthday, photo });
    if (oldPhoto && oldPhoto !== photo) dropPhotos([oldPhoto]);
  } catch {
    showError("Your dog couldn't be saved. Check that your browser allows site storage.");
    return;
  } finally {
    saving = false;
  }
  onAdded?.(dog);
  goBack();
  onChange();
  if (!onAdded && !settingUp) showToast(`${name} ${editing ? 'updated' : 'added'}`, null, 'dogs-status');
});

byId('delete-dog').addEventListener('click', () => {
  const dog = editing;
  if (!dog) return;
  confirmDelete(
    `Delete ${dog.name}?`,
    'Past walks stay in your list. You can’t undo this.',
    'Delete dog',
    () => {
      saveDog({ ...dog, gone: true });
      goBack();
      onChange();
      showToast(`${dog.name} deleted`, null, 'dogs-status');
    },
  );
});

/** The listener runs after a dog is added, changed or deleted here. */
export function startDogScreens(listener: () => void): void {
  onChange = listener;
  onScreen((_, previous) => {
    if (previous !== 'dog') return;
    opened += 1;
    setOriginal(null);
  });
}
