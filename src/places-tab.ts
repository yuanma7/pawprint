import { loadCouncilPlaces } from './council-places';
import { byId, closeOnBackdrop, line } from './dom';
import { nearbyPlaces, visitedPlaces } from './known';
import { openNewWalk } from './log-screen';
import { type Details, type MyPlace } from './place-details';
import { beenLabel, FILTERS, summary, visitsLabel, type Filter } from './place-words';
import { canSearchPlaces, findArea } from './places';
import type { PlacesMap } from './places-map';
import { currentScreen, goTo, onScreen } from './screens';
import { loadSharedPlaces } from './shared-places';
import { supabase } from './supabase';
import { findMe, kmBetween, type Position } from './whereabouts';

const PER_PAGE = 10;
const DISTANCES = [1, 3, 5]; // km
// With fewer places than this close by, Nearby asks people to add one.
const ENOUGH = 3;
const CLOSE_KM = 5;
const SORTS = { last: 'Last visit', most: 'Most walks', near: 'Nearest', name: 'Name, A to Z' };
type Sort = keyof typeof SORTS;
const NO_POSITION = 'Pawprint can’t see where you are. Allow your location for this site in your browser’s settings, then try again.';

const search = byId<HTMLInputElement>('place-search');
const filterSheet = byId<HTMLDialogElement>('filter-sheet');
const sortSheet = byId<HTMLDialogElement>('sort-sheet');
const mapBox = byId('places-map');

let filters: Filter[] = [];
let distance = 0; // km, or 0 for any
let mineSort: Sort = 'last';
let nearbySort: Sort = 'near';
let group: string[] | null = null; // keys of the places close together that were tapped on the map
let shown = PER_PAGE;
let me: Position | null = null;
let nearby = false; // looking at Nearby, not My places
let loading = false;
let unseen = false; // only places they haven't been to
let around: (Position & { name: string }) | null = null; // the suburb they searched for
let searching = false; // for a suburb
let areaProblem = '';


/** The places in this list: only my own, or everyone's. */
const everyPlace = (): MyPlace[] => (nearby ? nearbyPlaces() : visitedPlaces());

/** Where distances are measured from. */
const middle = (): Position | null => (nearby && around) || me;

/** How the list is sorted. Nearest needs to know where the phone is, so it falls back to names. */
function currentSort(): Sort {
  if (!nearby) return mineSort;
  return nearbySort === 'near' && !middle() ? 'name' : nearbySort;
}

// ---------- Which places ----------

const passes = (details: Details | null) => filters.every((filter) => details !== null && filter.fits(details));

/** The places that fit the search and filters, in order. */
function matches(every = everyPlace()): MyPlace[] {
  const sort = currentSort();
  const text = search.value.trim().toLowerCase();
  const from = middle();
  const found = every.filter(
    ({ place, details, visits }) =>
      `${place.name} ${place.address ?? ''}`.toLowerCase().includes(text) &&
      passes(details) &&
      (!distance || (from !== null && kmBetween(from, place) <= distance)) &&
      (!nearby || !unseen || visits.length === 0),
  );
  if (sort === 'most') found.sort((a, b) => b.visits.length - a.visits.length);
  if (sort === 'name') found.sort((a, b) => a.place.name.localeCompare(b.place.name));
  if (sort === 'near' && from) {
    // Not a plain subtraction, as two places without a position are both infinitely far.
    const km = (mine: MyPlace) => Math.min(kmBetween(from, mine.place), 1e6);
    found.sort((a, b) => km(a) - km(b));
  }
  return found;
}

const filterCount = () => filters.length + (distance ? 1 : 0) + (nearby && unseen ? 1 : 0);

/** Starts the list again from the top, as other places are in it now. */
function restart(keepGroup = false): void {
  shown = PER_PAGE;
  if (!keepGroup) group = null;
  byId('places-panel').scrollTop = 0;
  renderPlaces();
}

// ---------- The list ----------

function item({ place, visits, details }: MyPlace): HTMLLIElement {
  const from = middle();
  const km = from ? kmBetween(from, place) : Infinity;
  const been = beenLabel(visits);
  const about = nearby ? been.charAt(0).toUpperCase() + been.slice(1) : visitsLabel(visits);
  const away =
    (nearby || currentSort() === 'near') && km < Infinity
      ? `${km.toFixed(1)} km away, ${about.charAt(0).toLowerCase()}${about.slice(1)}`
      : about;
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
  const every = everyPlace();
  const total = every.length;
  byId('nearby-problem').hidden = !nearby || total > 0;
  byId('nearby-problem-text').textContent = loading
    ? 'Finding places…'
    : "Places couldn't load. Check your signal and try again.";
  byId('try-again').hidden = loading;
  const found = matches(every);
  const inList = group ? found.filter(({ key }) => group!.includes(key)) : found;
  const count = filterCount();

  byId('no-places').hidden = nearby || total > 0;
  byId('first-walk').hidden = nearby || total > 0;
  byId('place-tools').hidden = total === 0;
  byId('places-found').hidden = total === 0;
  renderAround(found.length, total);
  if (total === 0) return;
  const isNarrowed = count > 0 || group !== null || search.value.trim() !== '';
  const isFew = renderFew(every, isNarrowed);
  byId('places-count').textContent = isNarrowed
    ? `${inList.length} of ${total} places`
    : isFew ? `All ${total} places` : `${total} ${total === 1 ? 'place' : 'places'} ${!nearby ? 'you’ve been to' : around ? `near ${around.name}` : me ? 'near you' : 'to walk'}`;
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
  byId('sort-text').textContent = SORTS[currentSort()];
  byId('open-sort').setAttribute('aria-label', `Sort by, now ${SORTS[currentSort()]}`);
  void showMap(found, every);
}

/** Asks for the first places where there are few. Not during a search, which is about finding something else. */
function renderFew(every: MyPlace[], isNarrowed: boolean): boolean {
  const from = middle();
  const close = from ? every.filter(({ place }) => kmBetween(from, place) <= CLOSE_KM).length : ENOUGH;
  const isFew = nearby && !loading && !isNarrowed && close < ENOUGH;
  byId('few-places').hidden = !isFew;
  const where = around ? `near ${around.name}` : 'near you';
  byId('few-places-title').textContent = close === 0 ? `No places ${where} yet` : `Only ${close} ${close === 1 ? 'place' : 'places'} ${where} so far`;
  byId('add-first-place').textContent = close === 0 ? 'Add the first place' : 'Add a place';
  return isFew;
}

// ---------- The map ----------

let map: Promise<PlacesMap> | null = null;
let mapFailed = false;
let mapRequest = 0;

async function showMap(found: MyPlace[], every: MyPlace[]): Promise<void> {
  const request = ++mapRequest;
  const onMap = found.filter(({ place }) => place.lat !== undefined && place.lng !== undefined);
  const hasAny = every.some(({ place }) => place.lat !== undefined);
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
    if (request === mapRequest && currentScreen() === 'places') drawn.show(onMap, group, nearby ? { me, around: middle() } : null);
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
  byId('filter-unseen').hidden = !nearby;
  const { length } = matches();
  byId('show-places').textContent = length === 0 ? 'No places match' : length === 1 ? 'Show 1 place' : `Show ${length} places`;
  byId<HTMLButtonElement>('clear-filters').disabled = filterCount() === 0;
}

function addFilters(title: string, options: { text: string; isOn: () => boolean; tap: () => void | Promise<void> }[], id = ''): void {
  const holder = document.createElement('div');
  holder.id = id;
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
      if (middle() || (await locate(byId('filter-message')))) distance = distance === km ? 0 : km;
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
addFilters('Somewhere new', [{ text: 'Not been yet', isOn: () => unseen, tap: () => void (unseen = !unseen) }], 'filter-unseen');

function clearFilters(): void {
  filters = [];
  distance = 0;
  unseen = false;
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
    ...Object.entries(SORTS)
      // How often I've been doesn't sort places I may never have been to.
      .filter(([value]) => !nearby || value === 'near' || value === 'name')
      .map(([value, text]) =>
        option(text, currentSort() === value, async () => {
          if (value === 'near' && !middle() && !(await locate(byId('sort-message')))) return;
          if (nearby) nearbySort = value as Sort;
          else mineSort = value as Sort;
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

// ---------- A suburb, for those who don't share where they are ----------

function renderAround(found: number, total: number): void {
  const text = search.value.trim();
  const canFind = nearby && canSearchPlaces && text.length > 2 && total > 0;
  const findButton = byId<HTMLButtonElement>('find-area');
  findButton.hidden = !canFind;
  findButton.disabled = searching;
  findButton.textContent = searching ? 'Finding it…' : `Show places near “${text}”`;
  const message =
    areaProblem ||
    (around ? `Near ${around.name}` : nearby && !me && !text && canSearchPlaces ? 'Search for a suburb to see what’s close to it.' : '');
  byId('around').hidden = message === '' || (found === 0 && total === 0);
  byId('around-text').textContent = message;
  byId('clear-around').hidden = around === null || areaProblem !== '';
}

/** Moves Nearby to the suburb that was typed. */
async function goToArea(): Promise<void> {
  const text = search.value.trim();
  if (searching || !text) return;
  searching = true;
  areaProblem = '';
  renderPlaces();
  try {
    // Many suburbs share a name, so look for one around the places on the map.
    const { lat, lng } = everyPlace()[0]?.place ?? {};
    const area = await findArea(text, me ?? (lat !== undefined && lng !== undefined ? { lat, lng } : null));
    if (area?.lat !== undefined && area.lng !== undefined) {
      around = { name: area.name, lat: area.lat, lng: area.lng };
      nearbySort = 'near';
      search.value = '';
    } else areaProblem = `We couldn’t find “${text}”. Check the spelling.`;
  } catch (error) {
    console.warn('Could not find the suburb', error);
    areaProblem = 'The suburb search didn’t work. Check your signal and try again.';
  }
  searching = false;
  search.blur();
  restart();
}

byId('find-area').addEventListener('click', () => void goToArea());
byId('clear-around').addEventListener('click', () => {
  around = null;
  restart();
  search.focus();
});

search.addEventListener('input', () => {
  areaProblem = '';
  restart();
});
search.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  if (!byId('find-area').hidden && matches().length === 0) void goToArea();
  else search.blur(); // closes the phone's keyboard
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
byId('add-first-place').addEventListener('click', () => openNewWalk());

async function loadNearby(): Promise<void> {
  if (!supabase || loading) return;
  loading = true;
  renderPlaces();
  await Promise.all([loadCouncilPlaces(), loadSharedPlaces()]);
  loading = false;
  renderPlaces();
}

function switchTo(isNearby: boolean): void {
  nearby = isNearby;
  areaProblem = '';
  restart();
  if (!nearby) return;
  void loadNearby();
  // Nearby means near them, so this is a good time to ask. Without it, the list is in order of name.
  if (!me) {
    void findMe().then((position) => {
      me = position ?? me;
      if (position) renderPlaces();
    });
  }
}
byId('show-nearby').addEventListener('click', () => switchTo(true));
byId('show-mine').addEventListener('click', () => switchTo(false));
byId('try-again').addEventListener('click', () => void loadNearby());

/** Forgets the search and filters, for the next person to sign in. */
export function resetPlaces(): void {
  search.value = '';
  clearFilters();
  group = null;
  mineSort = 'last';
  nearbySort = 'near';
  me = null;
  around = null;
  areaProblem = '';
  nearby = false;
}

onScreen((screen) => {
  if (screen === 'places') renderPlaces();
});
