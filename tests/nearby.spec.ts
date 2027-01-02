import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { continueAsGuest, fakeSupabase } from './fake-supabase';
import { answer } from './helpers';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const names = (page: Page) => page.locator('#places .place-title');

const park = (name: string, lat: number, more: object = {}) => ({
  geo_id: name, name, address: 'Carnegie VIC', lat, lng: 145, off_leash: null, off_leash_except: [], off_leash_times: '', fenced: null,
  swimming: null, water: null, shade: null, lights: null, note: '', source_name: 'Glen Eira City Council',
  source_url: 'https://www.gleneira.vic.gov.au/park', checked_on: '2026-12-31', ...more,
});
const PARKS = [
  park('Booran Reserve', -37.9, { off_leash: 'no' }),
  park('Lord Reserve', -37.85, { off_leash: 'sometimes', off_leash_except: ['sport'], note: 'On leash near the barbecues' }),
  park('Pawfield Park', -37.8, { off_leash: 'yes', fenced: 'yes', checked_on: null }),
];

async function openNearby(page: Page, context: BrowserContext) {
  await context.route('https://tiles.openfreemap.org/**', (route) =>
    route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { version: 8, sources: {}, layers: [] } }),
  );
  const server = await fakeSupabase(context);
  server.councilPlaces = PARKS;
  await continueAsGuest(page);
  await button(page, 'Places').click();
  await button(page, 'Nearby').click();
  return server;
}

test('shows places from councils, even to a guest', async ({ page, context }) => {
  await openNearby(page, context);
  // By name, as the phone won't say where it is.
  await expect(names(page)).toHaveText(['Booran Reserve', 'Lord Reserve', 'Pawfield Park']);
  await expect(page.getByRole('heading', { name: '3 places to walk' })).toBeVisible();
  await expect(page.locator('#places li').nth(1)).toContainText('Off-leash, except when sport is on');
  await expect(page.locator('#places li').nth(1)).toContainText('Not been yet');
  await expect(page.getByRole('group', { name: 'Map of places' })).toBeVisible();
  await expect(page.getByText('coming soon')).toHaveCount(0);

  await button(page, 'My places').click();
  await expect(page.getByRole('heading', { name: 'No places yet' })).toBeVisible();
});

test('starts with the nearest place, and can be filtered', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -37.8, longitude: 145 });
  await openNearby(page, context);
  await expect(names(page)).toHaveText(['Pawfield Park', 'Lord Reserve', 'Booran Reserve']);
  await expect(page.locator('#places li').nth(1)).toContainText('5.6 km away');
  await button(page, 'Filters').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Fenced', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Show 1 place' }).click();
  await expect(names(page)).toHaveText(['Pawfield Park']);
  await expect(page.getByRole('heading', { name: '1 of 3 places' })).toBeVisible();
  // Sorting by my own visits makes no sense here.
  await page.getByRole('button', { name: /^Sort by/ }).click();
  await expect(page.locator('#sorts button')).toHaveText(['Nearest', 'Name, A to Z']);
});

test("a council's place says where its details are from, until I add my own", async ({ page, context }) => {
  await openNearby(page, context);
  await page.locator('#places').getByRole('button', { name: /Lord Reserve/ }).click();
  await expect(page.locator('#facts')).toContainText('Off-leash, except when sport is on');
  await expect(page.locator('#notes li')).toHaveText(['On leash near the barbecues']);
  await expect(page.locator('#source-text')).toHaveText('From Glen Eira City Council, checked Dec 31, 2026. Follow the signs there, as rules can change.');
  await expect(page.getByRole('link', { name: 'See the council’s page' })).toHaveAttribute('href', 'https://www.gleneira.vic.gov.au/park');
  await expect(page.locator('#share-row')).toBeHidden(); // not mine to share

  await button(page, 'Add details').click();
  await page.getByRole('button', { name: /^Outdoors/ }).click();
  await page.getByRole('textbox', { name: 'Good to know' }).fill('Big puddles');
  await button(page, 'Save').click();
  await expect(page.locator('#notes li')).toHaveText([/^Big puddles\s*You$/, /^On leash near the barbecues\s*Glen Eira City Council$/]);
  await expect(page.locator('#facts')).toContainText('Off-leash, except when sport is on'); // I didn't answer that
  await expect(page.locator('#source-text')).toHaveText('Some of this is from Glen Eira City Council, checked Dec 31, 2026. Follow the signs there, as rules can change.');

  // A walk logged from here belongs to the same place.
  await button(page, 'Log a walk here').click();
  await button(page, 'Save').click();
  await expect(page.locator('#visit-count')).toHaveText('1 walk, today');
});

test('keeps the council’s off-leash rule in sight when I answer differently', async ({ page, context }) => {
  await openNearby(page, context);
  const place = page.locator('#places').getByRole('button', { name: /Booran Reserve/ }); // on leash only
  const facts = page.locator('#facts li');
  await place.click();
  await button(page, 'Add details').click();
  await page.getByRole('button', { name: /^Outdoors/ }).click();
  await answer(page, 'Off-leash', 'Yes');
  await button(page, 'Save').click();
  await expect(facts).toHaveText([/^Off-leash\s*Glen Eira City Council says on leash only$/]);
  await button(page, 'Log a walk here').click();
  await button(page, 'Save').click();
  await button(page, 'Back').click();

  // In both lists, and for the filter, the council's rule counts.
  for (const tab of ['Nearby', 'My places']) {
    await button(page, tab).click();
    await expect(place).toContainText('On leash only');
    await page.getByRole('button', { name: /^Filters/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Off-leash', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^(Show \d+ places?|No places match)$/ }).click();
    await expect(names(page)).toHaveText(tab === 'Nearby' ? ['Lord Reserve', 'Pawfield Park'] : []);
    await button(page, 'My places').click();
    await page.getByRole('button', { name: /^Filters/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Clear filters' }).click();
    await page.keyboard.press('Escape');
  }

  // Nothing extra once we agree.
  await place.click();
  await button(page, 'Edit details').click();
  await answer(page, 'Off-leash', 'No');
  await button(page, 'Save').click();
  await expect(facts).toHaveText([/^On leash only$/]);
});

test('says nothing about a check that nobody made', async ({ page, context }) => {
  await openNearby(page, context);
  await page.locator('#places').getByRole('button', { name: /Pawfield Park/ }).click();
  await expect(page.locator('#source-text')).toHaveText('From Glen Eira City Council. Follow the signs there, as rules can change.');
});

test('keeps the last list without a signal, and can try again', async ({ page, context }) => {
  const server = await openNearby(page, context);
  await expect(names(page)).toHaveCount(3);
  server.down = true;
  await button(page, 'My places').click();
  await button(page, 'Nearby').click();
  await expect(names(page)).toHaveCount(3);

  // Never loaded on this phone.
  await page.evaluate(() => localStorage.removeItem('pawprint.council-places'));
  await page.reload();
  await button(page, 'Places').click();
  await button(page, 'Nearby').click();
  await expect(page.getByText("Places couldn't load. Check your signal and try again.")).toBeVisible();
  server.down = false;
  await button(page, 'Try again').click();
  await expect(names(page)).toHaveCount(3);
});

test('a café says where it is from, in words that fit a café', async ({ page, context }) => {
  const server = await openNearby(page, context);
  server.councilPlaces = [
    park('Good Dog Café', -37.9, {
      kind: 'venue', dogs_allowed: 'outside', note: 'Dogs are welcome on the deck', source_name: 'Good Dog Café', source_url: 'https://cafe.test/dogs',
    }),
  ];
  await button(page, 'My places').click();
  await button(page, 'Nearby').click();
  await expect(page.locator('#places li')).toContainText('Dogs allowed outside only');
  await page.locator('#places').getByRole('button', { name: /Good Dog Café/ }).click();
  await expect(page.locator('#facts li')).toHaveText(['Dogs allowed outside only']);
  await expect(page.locator('#source-text')).toHaveText('From Good Dog Café, checked Dec 31, 2026. Ask when you arrive, as rules can change.');
  await expect(page.getByRole('link', { name: 'See where this is from' })).toHaveAttribute('href', 'https://cafe.test/dogs');
});

test('asks for the first place where there are few', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -37.5, longitude: 145 }); // over 30 km from the nearest
  await openNearby(page, context);
  await expect(page.getByRole('heading', { name: 'No places near you yet' })).toBeVisible();
  await expect(page.locator('#places-count')).toHaveText('All 3 places'); // not "near you"
  // Not while they are looking for something else.
  await page.getByRole('searchbox').fill('Lord');
  await expect(page.locator('#few-places')).toBeHidden();
  await page.getByRole('searchbox').fill('');
  await button(page, 'My places').click();
  await expect(page.locator('#few-places')).toBeHidden();
  await button(page, 'Nearby').click();
  await button(page, 'Add the first place').click();
  await expect(page.locator('#place')).toBeVisible(); // the walk form
});

test('counts the few places that are close, and says nothing where there are enough', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -37.8, longitude: 145 });
  const server = await openNearby(page, context); // one park here, and the next is 5.6 km away
  await expect(page.getByRole('heading', { name: 'Only 1 place near you so far' })).toBeVisible();
  await expect(button(page, 'Add a place')).toBeVisible();
  server.councilPlaces = [...PARKS, park('Creek Park', -37.81), park('Hill Park', -37.82)];
  await button(page, 'My places').click();
  await button(page, 'Nearby').click();
  await expect(names(page)).toHaveCount(5);
  await expect(page.locator('#few-places')).toBeHidden();
});
