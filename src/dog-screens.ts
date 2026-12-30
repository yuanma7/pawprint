import { avatar } from './avatar';
import { openCalendar } from './calendar';
import { confirmDelete } from './confirm-delete';
import { ageLabel, longDate } from './dates';
import { byId } from './dom';
import { loadDogs, saveDog, type Dog } from './dogs';
import { goBack, goTo } from './screens';
import { hideToast, showToast } from './toast';

const form = byId<HTMLFormElement>('screen-dog');
const nameInput = byId<HTMLInputElement>('dog-name');
const breedInput = byId<HTMLInputElement>('dog-breed');
const birthdayButton = byId<HTMLButtonElement>('dog-birthday');
const errorText = byId('dog-error');

let editing: Dog | null = null; // null while adding a dog
let birthday: string | null = null;
let onAdded: ((dog: Dog) => void) | null = null; // set when a walk is waiting for the dog
let onChange: () => void = () => {};

function line(className: string, text: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

/** "Beagle, 4 years old", with only the parts that are known. */
function aboutDog({ breed, birthday }: Dog): string {
  const known = [breed, birthday && ageLabel(birthday)].filter(Boolean);
  return known.join(', ') || 'Add breed and birthday';
}

function dogCard(dog: Dog): HTMLLIElement {
  const info = document.createElement('span');
  info.className = 'dog-info';
  info.append(line('dog-name', dog.name), line('dog-about', aboutDog(dog)));
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', `Edit ${dog.name}`);
  button.append(avatar('avatar-card'), info);
  button.addEventListener('click', () => open(dog, null));

  const item = document.createElement('li');
  item.append(button);
  return item;
}

export function renderDogs(): void {
  const dogs = loadDogs();
  byId('dogs').replaceChildren(...dogs.map(dogCard));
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

function open(dog: Dog | null, added: ((dog: Dog) => void) | null): void {
  hideToast();
  showError('');
  editing = dog;
  onAdded = added;
  nameInput.value = dog?.name ?? '';
  breedInput.value = dog?.breed ?? '';
  birthday = dog?.birthday ?? null;
  byId('dog-title').textContent = dog ? `Edit ${dog.name}` : 'Add a dog';
  byId('delete-dog').hidden = dog === null;
  renderBirthday();
  goTo('dog');
  byId('dog-panel').scrollTop = 0;
}

/** Opens the form for a new dog. With a listener, it returns to the walk being logged. */
export function openNewDog(added: ((dog: Dog) => void) | null = null): void {
  open(null, added);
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

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  if (!name) {
    showError('Enter your dog’s name.');
    nameInput.focus();
    return;
  }

  let dog: Dog;
  try {
    dog = saveDog({ ...editing, name, breed: breedInput.value.trim(), birthday });
  } catch {
    showError("Your dog couldn't be saved. Check that your browser allows site storage.");
    return;
  }
  onAdded?.(dog);
  goBack();
  onChange();
  if (!onAdded) showToast(`${name} ${editing ? 'updated' : 'added'}`, null, 'dogs-status');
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
}
