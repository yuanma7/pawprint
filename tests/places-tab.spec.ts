import { test, expect, type Page } from '@playwright/test';
import { fakePlaces } from './helpers';

// The tests pretend to be here, on Wednesday, June 17.
const HERE = { latitude: -37.8, longitude: 144.96 };

type Seed = { name: string; lat?: number; lng?: number; address?: string; dates: string[]; kind?: string; answers?: object; except?: string[] };

const SIX: Seed[] = [
  { name: 'River Path', lat: -37.801, lng: 144.961, address: 'Bridge Road, Riverside', dates: ['2026-06-17'], kind: 'outdoors', answers: { offLeash: 'no', swimming: 'yes' } },
  { name: 'Station Green', lat: -37.82, lng: 144.96, address: 'Station Street', dates: ['2026-06-16'], kind: 'outdoors', answers: { offLeash: 'yes', fenced: 'yes' } },
  { name: 'Elm Park Oval', lat: -37.84, lng: 145.0, address: '48 Elm Street', dates: ['2026-06-14', '2026-05-01', '2026-04-01'], kind: 'outdoors', answers: { offLeash: 'sometimes', fenced: 'partly', shade: 'some' }, except: ['sport'] },
  { name: 'Mill Lane Café', lat: -37.9, lng: 144.9, dates: ['2026-06-10'], kind: 'venue', answers: { dogs: 'inside' } },
  { name: 'Banksia Reserve', lat: -37.7, lng: 144.8, dates: ['2026-06-02'] },
  { name: "Grandma's garden", dates: ['2026-06-01'], kind: 'outdoors', answers: { fenced: 'no' } },
];

async function open(page: Page, seeds: Seed[]) {
  await page.evaluate((all) => {
    const place = ({ name, lat, lng, address }: (typeof all)[0]) => ({ name, lat, lng, address, id: lat ? name : undefined });
    const walks = all.flatMap((seed) =>
      seed.dates.map((date) => ({ id: seed.name + date, createdAt: 1, date, minutes: 30, note: '', place: place(seed) })),
    );
    const places = all
      .filter((seed) => seed.kind)
      .map((seed) => ({
        key: seed.lat ? `id:${seed.name}` : `name:${seed.name.toLowerCase()}`,
        place: place(seed), kind: seed.kind, answers: seed.answers, except: seed.except ?? [], times: '', note: '', photos: [], updatedAt: 1,
      }));
    localStorage.setItem('pawprint.walks', JSON.stringify(walks));
    localStorage.setItem('pawprint.places', JSON.stringify(places));
  }, seeds);
  await page.reload();
  await page.getByRole('button', { name: 'Places', exact: true }).click();
}

const list = (page: Page) => page.locator('#places');
const names = (page: Page) => page.locator('#places .place-title');
const filter = async (page: Page, ...choices: string[]) => {
  await page.getByRole('button', { name: /^Filters/ }).click();
  for (const name of choices) await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^(Show \d+ places?|No places match)$/ }).click();
};
const sortBy = async (page: Page, name: string) => {
  await page.getByRole('button', { name: /^Sort by/ }).click();
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
};

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.clock.setFixedTime(new Date(2026, 5, 17, 12));
  await fakePlaces(page);
  await page.goto('/');
});

test('starts empty, and offers to log a walk', async ({ page }) => {
  await page.getByRole('button', { name: 'Places', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No places yet' })).toBeVisible();
  await expect(page.getByRole('searchbox')).toBeHidden();
  await page.getByRole('button', { name: 'Log walk' }).click();
  await expect(page.getByRole('heading', { name: 'Log walk' })).toBeVisible();
});

test('lists the places I have been to, and opens one', async ({ page }) => {
  await open(page, SIX);
  await expect(page.getByRole('heading', { name: '6 places you’ve been to' })).toBeVisible();
  await expect(list(page).getByRole('listitem')).toHaveText([
    /River Path.*On leash only, swimming.*1 walk, today/s,
    /Station Green.*Off-leash, fully fenced.*1 walk, yesterday/s,
    /Elm Park Oval.*Off-leash, except when sport is on.*3 walks, last on Sunday/s,
    /Mill Lane Café.*Dogs allowed inside.*1 walk, on Jun 10/s,
    /Banksia Reserve.*Not sure yet/s,
    /Grandma's garden.*Not fenced/s, // answered, so it isn't "Not sure yet"
  ]);
  await list(page).getByRole('button', { name: /Elm Park Oval/ }).click();
  await expect(page.getByRole('heading', { name: 'Elm Park Oval' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Places', exact: true })).toBeVisible();
});

test('filters places, and leaves out the ones I am not sure about', async ({ page }) => {
  await open(page, SIX);
  await filter(page, 'Off-leash');
  // Places that are only sometimes off-leash count, and say when they aren't.
  await expect(names(page)).toHaveText(['Station Green', 'Elm Park Oval']);
  await expect(list(page)).toContainText('except when sport is on');
  await expect(page.getByRole('heading', { name: '2 of 6 places' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filters, 1 on' })).toBeVisible();

  await filter(page, 'Fenced');
  await expect(names(page)).toHaveText(['Station Green']);
  await filter(page, 'Swimming');
  await expect(page.locator('#no-match')).toContainText('No places match');
  await expect(page.getByText('Places with “Not sure yet” answers don’t show up here.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(names(page)).toHaveCount(6);

  // Tapping a filter again takes it off, and the button says how many are left.
  await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Dogs allowed inside' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Show 1 place' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Dogs allowed inside' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Show 6 places' })).toBeVisible();
});

test('finds a place by its name or suburb', async ({ page }) => {
  await open(page, SIX);
  await page.getByRole('searchbox').fill('riverside');
  await expect(names(page)).toHaveText(['River Path']);
  await page.getByRole('searchbox').fill('nowhere');
  await expect(page.getByText('Check the spelling, or try part of the name, street or suburb.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(names(page)).toHaveCount(6);
});

test('sorts places', async ({ page }) => {
  await open(page, SIX);
  await sortBy(page, 'Most walks');
  await expect(names(page).first()).toHaveText('Elm Park Oval');
  await sortBy(page, 'Name, A to Z');
  await expect(names(page)).toHaveText(['Banksia Reserve', 'Elm Park Oval', "Grandma's garden", 'Mill Lane Café', 'River Path', 'Station Green']);
});

test('sorts and filters by distance, once allowed to know where I am', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(HERE);
  await open(page, SIX);
  await sortBy(page, 'Nearest');
  await expect(names(page)).toHaveText(['River Path', 'Station Green', 'Elm Park Oval', 'Mill Lane Café', 'Banksia Reserve', "Grandma's garden"]);
  await expect(list(page).getByRole('listitem').nth(1)).toContainText('2.2 km away, 1 walk, yesterday');
  await filter(page, '3 km');
  await expect(names(page)).toHaveText(['River Path', 'Station Green']);
  // Where I am must not be kept anywhere.
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(String(HERE.longitude) + '}');
});

test('explains when it cannot know where I am', async ({ page }) => {
  await open(page, SIX);
  await page.getByRole('button', { name: /^Sort by/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Nearest' }).click();
  await expect(page.getByText('Pawprint can’t see where you are.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Sort by, now Last visit' })).toBeVisible();
  await expect(names(page)).toHaveCount(6);
});

test('shows places on a map, and groups the ones close together', async ({ page }) => {
  const near = (name: string, by: number) => ({ name, lat: -37.8 + by, lng: 144.96, dates: ['2026-06-17'] });
  await open(page, [near('Creek', 0), near('Bridge', 0.0001), { ...near('Hill', 0.3), kind: 'outdoors', answers: { offLeash: 'yes' } }]);
  const map = page.getByRole('group', { name: 'Map of places' });
  await expect(map.locator('canvas')).toBeVisible();
  const group = map.getByRole('button', { name: '2 places here, show them in the list' });
  await group.click();
  await expect(names(page)).toHaveText(['Creek', 'Bridge']);
  await expect(page.getByRole('heading', { name: '2 of 3 places' })).toBeVisible();
  await map.getByRole('button', { name: '2 places here, show them in the list' }).click();
  await expect(names(page)).toHaveCount(3);

  // The map follows the filters.
  await filter(page, 'Off-leash');
  await expect(group).toBeHidden();
  await map.getByRole('button', { name: 'Hill' }).click();
  await expect(page.getByRole('heading', { name: 'Hill' })).toBeVisible();
});

test('shows a long list in parts', async ({ page }) => {
  const many = Array.from({ length: 13 }, (_, i) => ({ name: `Place ${i + 10}`, dates: ['2026-06-17'] }));
  await open(page, many);
  await expect(names(page)).toHaveCount(10);
  await page.getByRole('button', { name: 'Show 3 more' }).click();
  await expect(names(page)).toHaveCount(13);
  await expect(page.getByRole('button', { name: /^Show \d+ more/ })).toBeHidden();
});

test('fits on the smallest phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, SIX);
  await filter(page, 'Off-leash');
  await page.addStyleTag({ content: "#screen-places *, .tabs * { font-family: Verdana, 'DejaVu Sans', sans-serif !important }" });
  const wide = await page.evaluate(() =>
    [...document.querySelectorAll('#screen-places *, .tabs *')].filter((el) => el.getBoundingClientRect().right > 321 && !el.closest('#places-map')).map((el) => el.outerHTML.slice(0, 80)),
  );
  expect(wide).toEqual([]);
});
