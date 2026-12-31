import { avatar } from './avatar';
import { councilPlaceFor } from './council-places';
import { fromKey, PHONE } from './dates';
import { byId, closeOnBackdrop, fitText, line } from './dom';
import { allDogs, dogNames, type Dog } from './dogs';
import { openNewWalk, openWalk } from './log-screen';
import { photoField, openPhoto } from './photo-field';
import { dropPhotos, keepDrafts, showPhoto } from './photos';
import {
  detailsOf,
  hasDetails,
  myPlaces,
  placeKey,
  saveDetails,
  type Answers,
  type Details,
  type Exception,
  type Kind,
} from './place-details';
import { EXCEPTIONS, KINDS, lowerFirst, QUESTIONS, reads, visitsLabel, type Topic } from './place-words';
import type { Place } from './places';
import { offerShare, renderShareRow, startShareSheet, whoSees } from './share-sheet';
import { shareOf } from './shares';
import { currentScreen, goBack, goTo, onScreen, replaceWith, whenSettled } from './screens';
import { hideToast, showToast } from './toast';
import { whenLabel } from './walk-words';
import type { Walk } from './walks';

let place: Place = { name: '' }; // the one on show, or whose details are being edited
let onChange: () => void = () => {};

// ---------- The place ----------

const map = byId('spot-map');
let removeMap: () => void = () => {};
let mapRequest = 0;

function hideMap(): void {
  mapRequest += 1; // so that a map still loading isn't shown
  removeMap();
  removeMap = () => {};
  map.hidden = true;
}

async function showMap(): Promise<void> {
  hideMap();
  const { lat, lng, name } = place;
  if (lat === undefined || lng === undefined) return;
  const request = mapRequest;
  map.hidden = false;
  map.setAttribute('aria-label', `Map showing ${name}`);
  const fail = () => {
    if (request === mapRequest) map.hidden = true;
  };
  try {
    const { drawMap } = await import('./map');
    if (request === mapRequest) removeMap = drawMap(map, lat, lng, fail, true);
  } catch (error) {
    console.warn('Could not show the map', error);
    fail();
  }
}

/** Apple's own maps on its phones, and Google's elsewhere. */
function directionsTo({ lat, lng }: Place): string {
  const to = `${lat},${lng}`;
  if (/iPhone|iPad/.test(navigator.userAgent)) return `https://maps.apple.com/?${new URLSearchParams({ daddr: to })}`;
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination: to })}`;
}

function fact(topic: Topic, text: string, tips: string[]): HTMLLIElement {
  const words = line('fact-text', text);
  if (tips.length > 0) {
    const more = line('fact-tips', '');
    more.append(...tips.map((tip) => line('', tip)));
    words.append(more);
  }
  const item = document.createElement('li');
  item.className = `fact fact-${topic}`;
  // The ones that matter most get a line of their own.
  item.classList.toggle('is-wide', topic === 'offLeash' || topic === 'dogs');
  item.append(words);
  return item;
}

/** The person's own details, or else the council's. Never a mix, so it is clear who said what. */
function shownDetails(): Details | null {
  const own = detailsOf(place);
  return hasDetails(own) ? own : (councilPlaceFor(place)?.details ?? own);
}

function renderSource(): void {
  const council = councilPlaceFor(place);
  byId('source').hidden = council === null;
  if (!council) return;
  const { name, url, checkedOn } = council.source;
  const checked = checkedOn
    ? `, checked ${fromKey(checkedOn).toLocaleDateString(PHONE, { day: 'numeric', month: 'short', year: 'numeric' })}`
    : '';
  byId('source-text').textContent = hasDetails(detailsOf(place))
    ? `These are your own details. ${name} also has a page about this place.`
    : `From ${name}${checked}. Follow the signs there, as rules can change.`;
  byId<HTMLAnchorElement>('source-link').href = url;
}

function renderFacts(): void {
  const details = shownDetails();
  const questions = details?.kind ? QUESTIONS[details.kind] : [];
  const facts: HTMLLIElement[] = [];
  const unknown: string[] = [];
  for (const question of questions) {
    const text = reads(details!, question);
    if (!text) unknown.push(lowerFirst(question.text));
    else {
      const isSometimes = question.topic === 'offLeash' && details!.answers.offLeash === 'sometimes';
      facts.push(fact(question.topic, text, isSometimes ? [details!.times, 'Check the sign when you arrive'].filter(Boolean) : []));
    }
  }
  byId('facts').replaceChildren(...facts);
  byId('facts').hidden = facts.length === 0;
  const unsure = questions.length === 0 ? 'Not sure yet' : unknown.length ? `Not sure yet: ${unknown.join(', ')}` : '';
  byId('unsure').textContent = unsure;
  byId('unsure').hidden = unsure === '';
}

function renderNote(): void {
  const details = shownDetails();
  const photos = details?.photos ?? [];
  byId('good-to-know').hidden = !details?.note && photos.length === 0;
  byId('spot-note').textContent = details?.note ?? '';
  byId('spot-note').hidden = !details?.note;
  byId('spot-photos').hidden = photos.length === 0;
  byId('spot-photos').replaceChildren(
    ...photos.map((id, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', `Open photo ${i + 1} of ${photos.length}`);
      button.addEventListener('click', () => void openPhoto(id, `Photo of ${place.name}`, 'place'));
      showPhoto(button, id, 'place');
      return button;
    }),
  );
}

function visit(walk: Walk, everyDog: Dog[]): HTMLLIElement {
  const info = document.createElement('span');
  info.className = 'walk-info';
  info.append(line('walk-title', whenLabel(walk)));
  const dogs = everyDog.filter((dog) => walk.dogs?.includes(dog.id));
  if (dogs.length > 0) {
    const pack = document.createElement('span');
    pack.className = 'walk-dogs';
    pack.append(...dogs.map((dog) => avatar('avatar-walk', dog.photo)), line('walk-dog-names', dogNames(dogs)));
    info.append(pack);
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.append(
    info,
    ...(walk.photos ?? []).slice(0, 2).map((id) => {
      const shot = line('walk-shot', '');
      shot.setAttribute('role', 'img');
      shot.setAttribute('aria-label', 'Walk photo');
      showPhoto(shot, id);
      return shot;
    }),
  );
  button.addEventListener('click', () => openWalk(walk));
  const item = document.createElement('li');
  item.append(button);
  return item;
}

/** Shows the place again after something changed. */
export function renderPlace(): void {
  if (currentScreen() !== 'place') return;
  byId('spot-name').textContent = place.name;
  byId('spot-address').textContent = place.address || 'No address yet';
  const link = byId<HTMLAnchorElement>('directions');
  link.hidden = place.lat === undefined || place.lng === undefined;
  if (!link.hidden) link.href = directionsTo(place);
  renderFacts();
  renderNote();
  renderSource();
  renderShareRow(place);
  const visits = myPlaces().find((mine) => mine.key === placeKey(place))?.visits ?? [];
  const everyDog = allDogs();
  byId('visit-count').textContent = visitsLabel(visits);
  byId('visits').replaceChildren(...visits.map((walk) => visit(walk, everyDog)));
}

byId('place-back').addEventListener('click', goBack);
byId('log-here').addEventListener('click', () => openNewWalk(place));
byId('edit-details').addEventListener('click', () => openDetails(place));

// ---------- Its details ----------

const form = byId<HTMLFormElement>('screen-details');
const timesInput = byId<HTMLTextAreaElement>('off-leash-times');
const noteInput = byId<HTMLTextAreaElement>('place-note');
const errorText = byId('details-error');

let kind: Kind | null = null;
let answers: Answers = {};
let except: Exception[] = [];
let openedFromPlace = false;
let saving = false;

function showError(message: string): void {
  errorText.textContent = message;
  errorText.hidden = message === '';
}

const photos = photoField('place-shots', 'place', showError);

// Every button is made once, so that tapping one never moves the keyboard's place on the screen.
const buttons: { button: HTMLButtonElement; isOn: () => boolean }[] = [];

function choice(text: string, isOn: () => boolean, tap: () => void, examples = ''): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  if (examples) button.append(line('', examples));
  button.addEventListener('click', () => {
    tap();
    showError('');
    renderAnswers();
  });
  buttons.push({ button, isOn });
  return button;
}

function askGroup(text: string, choices: HTMLButtonElement[]): HTMLDivElement {
  const group = document.createElement('div');
  group.className = 'question';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', text);
  const row = document.createElement('div');
  row.className = `answers answers-${choices.length}`;
  row.append(...choices);
  group.append(line('label', text), row);
  return group;
}

byId('kind-question').append(
  askGroup(
    'What kind of place is it?',
    KINDS.map(({ value, text, examples }) =>
      choice(text, () => kind === value, () => (kind = kind === value ? null : value), examples),
    ),
  ),
);
byId('except-choices').append(
  ...EXCEPTIONS.map(({ value, text }) =>
    choice(
      text,
      () => except.includes(value),
      () => (except = except.includes(value) ? except.filter((other) => other !== value) : [...except, value]),
    ),
  ),
);
for (const { value: which } of KINDS) {
  const holder = byId(`questions-${which}`);
  for (const { topic, text, choices } of QUESTIONS[which]) {
    holder.append(
      askGroup(
        text,
        choices.map(({ value, text: label }) =>
          choice(
            label,
            () => answers[topic] === value,
            () => {
              const { [topic]: before, ...others } = answers;
              answers = before === value ? others : { ...others, [topic]: value };
            },
          ),
        ),
      ),
    );
    if (topic === 'offLeash') holder.append(byId('except-question'));
  }
}

function renderAnswers(): void {
  for (const { button, isOn } of buttons) button.setAttribute('aria-pressed', String(isOn()));
  for (const { value } of KINDS) byId(`questions-${value}`).hidden = kind !== value;
  byId('except-question').hidden = answers.offLeash !== 'sometimes';
  byId('details-more').hidden = kind === null;
  fitText(timesInput);
  fitText(noteInput);
}

function openDetails(which: Place): void {
  hideToast();
  showError('');
  place = which;
  openedFromPlace = currentScreen() === 'place';
  const details = detailsOf(which);
  kind = details?.kind ?? null;
  answers = { ...details?.answers };
  except = [...(details?.except ?? [])];
  timesInput.value = details?.times ?? '';
  noteInput.value = details?.note ?? '';
  photos.set(details?.photos ?? []);
  byId('details-place').textContent = which.name;
  byId('who-sees').textContent = whoSees(which);
  goTo('details');
  byId('details-panel').scrollTop = 0;
  renderAnswers(); // needs the screen to be visible, to fit the text
}

for (const input of [timesInput, noteInput]) {
  input.addEventListener('input', () => {
    if (/\n/.test(input.value)) input.value = input.value.replace(/\s*\n\s*/g, ' ');
    fitText(input);
  });
}
byId('details-back').addEventListener('click', goBack);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saving) return;
  saving = true;
  const before = detailsOf(place)?.photos ?? [];
  try {
    const chosen = await photos.chosen();
    if (!chosen) return; // they left while a photo was being prepared
    await keepDrafts(chosen);
    // Only keep answers to the questions on show.
    const asked = kind ? QUESTIONS[kind].map(({ topic }) => topic) : [];
    const kept = Object.fromEntries(Object.entries(answers).filter(([topic]) => asked.includes(topic as Topic)));
    const isSometimes = (kept as Answers).offLeash === 'sometimes';
    saveDetails(place, {
      kind,
      answers: kept,
      except: isSometimes ? except : [],
      times: isSometimes ? timesInput.value.trim() : '',
      note: noteInput.value.trim(),
      photos: chosen,
    });
    dropPhotos(before.filter((id) => !chosen.includes(id)), 'place');
  } catch {
    showError("These details couldn't be saved. Check that your browser allows site storage.");
    return;
  } finally {
    saving = false;
  }
  if (openedFromPlace) goBack();
  else replaceWith('place', place);
  whenSettled(() => {
    onChange();
    if (offerShare(place)) return;
    const isShared = shareOf(place) !== null && hasDetails(detailsOf(place));
    showToast(isShared ? 'Saved and shared' : 'Details saved', null, 'place-status');
  });
});

// ---------- After a walk at a new place ----------

const sheet = byId<HTMLDialogElement>('new-place-sheet');
let skipped: () => void = () => {};

/** Asks about a place after the first walk there. Runs the listener if they would rather not say. */
export function askAbout(newPlace: Place, onSkip: () => void): void {
  if (hasDetails(detailsOf(newPlace))) return onSkip();
  place = newPlace;
  skipped = onSkip;
  byId('new-place-text').textContent =
    `You walked at ${newPlace.name} for the first time. Add what you know for next time.`;
  sheet.showModal();
}

sheet.addEventListener('close', () => {
  const run = skipped;
  skipped = () => {};
  run();
});
byId('skip-details').addEventListener('click', () => sheet.close());
closeOnBackdrop(sheet);
byId('add-details').addEventListener('click', () => {
  skipped = () => {};
  sheet.close();
  openDetails(place);
});

/** The listener runs after details are saved here. */
export function startPlaceScreens(listener: () => void): void {
  onChange = listener;
  startShareSheet(() => place, listener);
  onScreen((screen, previous, shown) => {
    if (previous === 'place') hideMap();
    if (previous === 'details') photos.close();
    if (screen !== 'place' || !shown) return;
    place = shown;
    renderPlace();
    if (previous !== 'log' && previous !== 'details') byId('place-panel').scrollTop = 0;
    void showMap();
  });
}
