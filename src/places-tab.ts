import { byId, closeOnBackdrop, line } from './dom';
import { openNewWalk } from './log-screen';
import { showNearbyCount } from './nearby';
import { myPlaces, type Details, type MyPlace } from './place-details';
import { FILTERS, summary, visitsLabel, type Filter } from './place-words';
import type { PlacesMap } from './places-map';
import { currentScreen, goTo, onScreen } from './screens';
import { supabase } from './supabase';
import { findMe, kmBetween, type Position } from './whereabouts';

const PER_PAGE = 10;
const DISTANCES = [1, 3, 5]; // km
const SORTS = { last: 'Last visit', most: 'Most walks', near: 'Nearest', name: 'Name, A to Z' };
type Sort = keyof typeof SORTS;
const NO_POSITION = 'Pawprint can’t see where you are. Allow your location for this site in your browser’s settings, then try again.';

const search = byId<HTMLInputElement>('place-search');
const filterSheet = byId<HTMLDialogElement>('filter-sheet');
const sortSheet = byId<HTMLDialogElement>('sort-sheet');
const mapBox = byId('places-map');

let filters: Filter[] = [];
let distance = 0; // km, or 0 for any
let sort: Sort = 'last';
let group: string[] | null = null; // keys of the places close together that were tapped on the map
let shown = PER_PAGE;
let me: Position | null = null;
let nearby = false; // looking at Nearby, not My places

// ---------- Which places ----------

const passes = (details: Details | null) => filters.every((filter) => details !== null && filter.fits(details));

/** The places that fit the search and filters, in order. */
function matches(): MyPlace[] {
  const text = search.value.trim().toLowerCase();
  const found = myPlaces().filter(
    ({ place, details }) =>
      `${place.name} ${place.address ?? ''}`.toLowerCase().includes(text) &&
      passes(details) &&
      (!distance || (me !== null && kmBetween(me, place) <= distance)),
  );
  const from = me;
  if (sort === 'most') found.sort((a, b) => b.visits.length - a.visits.length);
  if (sort === 'name') found.sort((a, b) => a.place.name.localeCompare(b.place.name));
  if (sort === 'near' && from) {
    // Not a plain subtraction, as two places without a position are both infinitely far.
    const km = (mine: MyPlace) => Math.min(kmBetween(from, mine.place), 1e6);
    found.sort((a, b) => km(a) - km(b));
  }
  return found;
}

const filterCount = () => filters.length + (distance ? 1 : 0);

/** Starts the list again from the top, as other places are in it now. */
function restart(keepGroup = false): void {
  shown = PER_PAGE;
  if (!keepGroup) group = null;
  byId('places-panel').scrollTop = 0;
  renderPlaces();
}

// ---------- The list ----------

function item({ place, visits, details }: MyPlace): HTMLLIElement {
  const km = me ? kmBetween(me, place) : Infinity;
  const been = visitsLabel(visits);
  const away = sort === 'near' && km < Infinity ? `${km.toFixed(1)} km away, ${been}` : been;
  const info = document.createElement('span');
  info.className = 'walk-info';
  info.append(
    line('place-title', place.name),
    line('place-summary', summary(details, filters)),
    line('place-visits', away),
  );
  const button = document.createElement('button');
  button.type = 'button';
  button.append(info);
  button.addEventListener('click', () => goTo('place', place));
  const row = document.createElement('li');
  row.append(button);
  return row;
}

export function renderPlaces(): void {
  if (currentScreen() !== 'places') return;
  byId('places-switch').hidden = supabase === null;
  byId('show-nearby').setAttribute('aria-pressed', String(nearby));
  byId('show-mine').setAttribute('aria-pressed', String(!nearby));
  byId('nearby').hidden = !nearby;
  const total = nearby ? 0 : myPlaces().length;
  const found = matches();
  const inList = group ? found.filter(({ key }) => group!.includes(key)) : found;
  const count = filterCount();

  byId('no-places').hidden = nearby || total > 0;
  byId('first-walk').hidden = nearby || total > 0;
  byId('place-tools').hidden = total === 0;
  byId('places-found').hidden = total === 0;
  if (total === 0) return;
  const isNarrowed = count > 0 || group !== null || search.value.trim() !== '';
  byId('places-count').textContent = isNarrowed
    ? `${inList.length} of ${total} places`
    : `${total} ${total === 1 ? 'place' : 'places'} you’ve been to`;
  byId('places').replaceChildren(...inList.slice(0, shown).map(item));
  byId('places').hidden = inList.length === 0;

  const left = inList.length - shown;
  byId('more-places').hidden = left <= 0;
  byId('more-places').textContent = `Show ${Math.min(PER_PAGE, left)} more`;

  const isSearching = search.value.trim() !== '';
  byId('no-match').hidden = inList.length > 0;
  byId('no-match-text').textContent =
    isSearching && !count
      ? 'Check the spelling, or try part of the name, street or suburb.'
      : `${distance ? 'Try fewer filters or a longer distance.' : 'Try fewer filters.'} Places with “Not sure yet” answers don’t show up here.`;
  byId('clear-search').textContent = !isSearching ? 'Clear filters' : count ? 'Clear search and filters' : 'Clear search';

  byId('open-filters').setAttribute('aria-label', count ? `Filters, ${count} on` : 'Filters');
  byId('open-filters').classList.toggle('is-on', count > 0);
  byId('filters-text').textContent = count ? `Filters (${count})` : 'Filters';
  byId('sort-text').textContent = SORTS[sort];
  byId('open-sort').setAttribute('aria-label', `Sort by, now ${SORTS[sort]}`);
  void showMap(found);
}

// ---------- The map ----------

let map: Promise<PlacesMap> | null = null;
let mapFailed = false;
let mapRequest = 0;

async function showMap(found: MyPlace[]): Promise<void> {
  const request = ++mapRequest;
  const onMap = found.filter(({ place }) => place.lat !== undefined && place.lng !== undefined);
  const hasAny = myPlaces().some(({ place }) => place.lat !== undefined);
  mapBox.hidden = !hasAny || mapFailed;
  if (mapBox.hidden) return;
  const fail = () => {
    mapFailed = true;
    mapBox.hidden = true;
  };
  map ??= import('./places-map').then(({ placesMap }) =>
    placesMap(
      mapBox,
      ({ place }) => goTo('place', place),
      (keys) => {
        group = group?.join() === keys.join() ? null : keys;
        restart(true);
      },
      fail,
    ),
  );
  try {
    const drawn = await map;
    // Fitting places into view needs the map to be visible.
    if (request === mapRequest && currentScreen() === 'places') drawn.show(onMap, group);
  } catch (error) {
    console.warn('Could not show the map', error);
    fail();
  }
}

// It may only have failed because there was no signal.
window.addEventListener('online', () => {
  if (!mapFailed) return;
  mapFailed = false;
  map = null;
  mapBox.replaceChildren();
  renderPlaces();
});

// ---------- Filters and sorting ----------

function option(text: string, isOn: boolean, tap: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.setAttribute('aria-pressed', String(isOn));
  button.addEventListener('click', tap);
  return button;
}

/** Finds out where the person is, or explains why distances don't work. */
async function locate(message: HTMLElement): Promise<boolean> {
  message.textContent = 'Finding where you are…';
  message.hidden = false;
  me = (await findMe()) ?? me;
  message.textContent = me ? '' : NO_POSITION;
  message.hidden = me !== null;
  return me !== null;
}

const filterButtons: { button: HTMLButtonElement; isOn: () => boolean }[] = [];

function renderFilters(): void {
  for (const { button, isOn } of filterButtons) button.setAttribute('aria-pressed', String(isOn()));
  const { length } = matches();
  byId('show-places').textContent = length === 0 ? 'No places match' : length === 1 ? 'Show 1 place' : `Show ${length} places`;
  byId<HTMLButtonElement>('clear-filters').disabled = filterCount() === 0;
}

function addFilters(title: string, options: { text: string; isOn: () => boolean; tap: () => void | Promise<void> }[]): void {
  const holder = document.createElement('div');
  holder.setAttribute('role', 'group');
  holder.setAttribute('aria-label', title);
  const chips = document.createElement('div');
  chips.className = 'chips';
  for (const { text, isOn, tap } of options) {
    const button = option(text, false, async () => {
      await tap();
      restart();
      renderFilters();
    });
    filterButtons.push({ button, isOn });
    chips.append(button);
  }
  holder.append(line('label', title), chips);
  byId('filter-groups').append(holder);
}

addFilters('Distance', [
  ...DISTANCES.map((km) => ({
    text: `${km} km`,
    isOn: () => distance === km,
    tap: async () => {
      if (await locate(byId('filter-message'))) distance = distance === km ? 0 : km;
    },
  })),
  { text: 'Any', isOn: () => distance === 0, tap: () => void (distance = 0) },
]);
for (const { title, choices } of FILTERS) {
  addFilters(
    title,
    choices.map((filter) => ({
      text: filter.text,
      isOn: () => filters.includes(filter),
      tap: () => {
        filters = filters.includes(filter) ? filters.filter((other) => other !== filter) : [...filters, filter];
      },
    })),
  );
}

function clearFilters(): void {
  filters = [];
  distance = 0;
}

byId('open-filters').addEventListener('click', () => {
  byId('filter-message').hidden = true;
  renderFilters();
  filterSheet.showModal();
});
byId('show-places').addEventListener('click', () => filterSheet.close());
byId('clear-filters').addEventListener('click', () => {
  clearFilters();
  restart();
  renderFilters();
  byId('show-places').focus();
});
closeOnBackdrop(filterSheet);

function renderSorts(): void {
  byId('sorts').replaceChildren(
    ...Object.entries(SORTS).map(([value, text]) =>
      option(text, sort === value, async () => {
        if (value === 'near' && !(await locate(byId('sort-message')))) return;
        sort = value as Sort;
        sortSheet.close();
        restart(true);
      }),
    ),
  );
}

byId('open-sort').addEventListener('click', () => {
  byId('sort-message').hidden = true;
  renderSorts();
  sortSheet.showModal();
});
byId('cancel-sort').addEventListener('click', () => sortSheet.close());
closeOnBackdrop(sortSheet);

search.addEventListener('input', () => restart());
search.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') search.blur(); // closes the phone's keyboard
});
byId('clear-search').addEventListener('click', () => {
  search.value = '';
  clearFilters();
  restart();
});
byId('more-places').addEventListener('click', () => {
  shown += PER_PAGE;
  renderPlaces();
});
byId('first-walk').addEventListener('click', () => openNewWalk());

function switchTo(isNearby: boolean): void {
  nearby = isNearby;
  byId('places-panel').scrollTop = 0;
  renderPlaces();
  if (nearby) void showNearbyCount();
}
byId('show-nearby').addEventListener('click', () => switchTo(true));
byId('show-mine').addEventListener('click', () => switchTo(false));
byId('go-to-mine').addEventListener('click', () => switchTo(false));

/** Forgets the search and filters, for the next person to sign in. */
export function resetPlaces(): void {
  search.value = '';
  clearFilters();
  group = null;
  sort = 'last';
  me = null;
  nearby = false;
}

onScreen((screen) => {
  if (screen !== 'places') return;
  renderPlaces();
  if (nearby) void showNearbyCount(); // it may have gone up
});
