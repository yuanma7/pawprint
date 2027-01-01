import { avatar } from './avatar';
import { openCalendar } from './calendar';
import { confirmDelete } from './confirm-delete';
import { ageLabel, longDate } from './dates';
import { byId, line } from './dom';
import { loadDogs, saveDog, type Dog } from './dogs';
import { photoPicker } from './photo-picker';
import { dropPhotos, keepDrafts } from './photos';
import { lastOn } from './place-words';
import { goBack, goTo, onScreen } from './screens';
import { hideToast, showToast } from './toast';
import { loadWalks, type Walk } from './walks';

const form = byId<HTMLFormElement>('screen-dog');
const nameInput = byId<HTMLInputElement>('dog-name');
const breedInput = byId<HTMLInputElement>('dog-breed');
const birthdayButton = byId<HTMLButtonElement>('dog-birthday');
const errorText = byId('dog-error');

let editing: Dog | null = null; // null while adding a dog
let birthday: string | null = null;
let opened = 0; // changes each time the form opens, so that a late save isn't used for another dog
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

function showError(message: string): void {
  errorText.textContent = message;
  errorText.hidden = message === '';
}

const picker = photoPicker({ id: 'dog-photo', album: 'dog', draw: (photo) => avatar('avatar-form', photo), onError: showError });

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
  opened += 1;
  picker.open(dog?.photo ?? null);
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
    const photo = await picker.chosen();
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
    picker.close();
  });
}
