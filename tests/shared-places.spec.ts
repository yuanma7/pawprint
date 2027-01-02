import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { continueAsGuest, fakeSupabase, openLink } from './fake-supabase';
import { answer } from './helpers';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const names = (page: Page) => page.locator('#places .place-title');
const facts = (page: Page) => page.locator('#facts li');

const shared = (name: string, lat: number, answers: object = {}, more: object = {}) => ({
  geo_id: name, name, address: 'High Street, Preston VIC', lat, lng: 145, kind: 'outdoors', people: 1, except: {},
  answers: { offLeash: {}, fenced: {}, swimming: {}, water: {}, shade: {}, lights: {}, dogs: {}, ...answers }, ...more,
});
const note = (id: string, text: string, more: object = {}) => ({ id, text, name: null, day: '2026-06-03', photos: [], reported: false, ...more });
const CREEK = shared('Creek Park', -37.8, {
  offLeash: { yes: 7, sometimes: 3 }, fenced: { partly: 5, yes: 4 }, water: { yes: 6 }, lights: { yes: 5, no: 4 }, shade: { some: 1 },
});

const COUNCIL = {
  geo_id: 'c', name: 'Lord Reserve', address: 'Carnegie VIC', lat: -37.88, lng: 145.05, off_leash: 'yes', off_leash_except: [], off_leash_times: '', fenced: null,
  swimming: null, water: null, shade: null, lights: null, note: '', source_name: 'Glen Eira City Council', source_url: 'https://www.gleneira.vic.gov.au/park', checked_on: null,
};

async function open(page: Page, context: BrowserContext, { asGuest = false } = {}) {
  await page.clock.setFixedTime(new Date(2026, 5, 17, 12));
  await context.route('https://tiles.openfreemap.org/**', (route) =>
    route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { version: 8, sources: {}, layers: [] } }),
  );
  const server = await fakeSupabase(context);
  server.othersPlaces = [CREEK, shared('Hill Park', -37.9, { offLeash: { no: 1 } })];
  server.notes = [
    note('n1', 'The gate doesn’t close', { name: 'Priya' }),
    note('n2', 'Magpies swoop', { day: '2026-02-01' }),
    note('n3', 'Tap is often off', { day: '2026-01-05', name: 'Tom' }),
  ];
  if (asGuest) await continueAsGuest(page);
  else await openLink(page);
  await button(page, 'Places').click();
  await button(page, 'Nearby').click();
  return server;
}
const openCreek = (page: Page) => page.locator('#places').getByRole('button', { name: /Creek Park/ }).click();

test('shows what others share next to council places, to guests too', async ({ page, context }) => {
  const server = await open(page, context, { asGuest: true });
  server.councilPlaces = [COUNCIL];
  server.othersPlaces = [shared('Lord Reserve', -37.88, { offLeash: { no: 2 }, shade: { lots: 1 } }, { lng: 145.05 })];
  await page.reload();
  await button(page, 'Places').click();
  await button(page, 'Nearby').click();
  await expect(names(page)).toHaveText(['Lord Reserve']); // one place, not two
  await page.locator('#places').getByRole('button', { name: /Lord Reserve/ }).click();
  // The council sets the rules, and people fill in the rest.
  await expect(facts(page)).toHaveText([/^Off-leash\s*2 people say no$/, /^Lots of shade$/]);
  await expect(page.locator('#source-text')).toContainText('Some of this is from Glen Eira City Council');
  await expect(page.getByText('Priya, 2 weeks ago')).toBeVisible();
});

test('shows how many people gave each answer, only when they differ', async ({ page, context }) => {
  await open(page, context);
  await openCreek(page);
  await expect(facts(page)).toHaveText([
    /^Off-leash sometimes\s*7 people say yes, 3 say sometimes\s*Check the sign when you arrive$/,
    /^Partly fenced\s*5 people say partly, 4 say yes$/,
    /^Lights at night: mixed answers\s*5 people say yes, 4 say no$/,
    /^Drinking water$/,
    /^Some shade$/,
  ]);
  await expect(page.locator('#unsure')).toHaveText('Not sure yet: swimming');
  await expect(page.getByRole('heading', { name: 'What people say about this place' })).toBeVisible();
  await expect(page.locator('#notes li')).toHaveText([
    /^The gate doesn’t close\s*Priya, 2 weeks ago\s*$/,
    /^Magpies swoop\s*Anonymous, February 2026\s*$/,
    /^Tap is often off\s*Tom, January 2026\s*$/,
  ]);
  await expect(page.locator('#share-row')).toBeHidden(); // none of this is mine to share
});

test('starts an empty form for a place others shared, and puts my answers first', async ({ page, context }) => {
  const server = await open(page, context);
  await openCreek(page);
  await button(page, 'Add details').click();
  await expect(page.locator('#screen-details [aria-pressed=true]')).toHaveCount(0);
  await answer(page, 'What kind of place is it?', 'Outdoors Park, beach, trail');
  await expect(page.locator('#screen-details [aria-pressed=true]')).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: 'Good to know' })).toHaveValue('');
  await answer(page, 'Off-leash', 'No');
  await page.getByRole('textbox', { name: 'Good to know' }).fill('Muddy');
  await button(page, 'Save').click();

  // Only what I added can be shared.
  const preview = page.locator('#share-preview');
  await expect(preview).toContainText('On leash only');
  await expect(preview).not.toContainText('Drinking water');
  await expect(preview).not.toContainText('gate');
  await button(page, 'Share anonymously').click();
  await expect.poll(() => server.shares.size).toBe(1);
  expect(server.places.get('id:Creek Park')).toMatchObject({ off_leash: 'no', water: null, note: 'Muddy' });

  await expect(facts(page).first()).toHaveText('On leash only');
  await expect(facts(page).nth(1)).toContainText('5 people say partly');
  await expect(page.locator('#notes li')).toHaveCount(3);
  await expect(page.locator('#notes li').first()).toHaveText(/^Muddy\s*You$/);
  await expect(page.locator('#notes li').first().getByRole('button')).toHaveCount(0); // can't report my own
  await button(page, 'See all 4').click();
  await expect(page.locator('#notes li')).toHaveCount(4);
  await expect(button(page, 'Edit details')).toBeVisible();
});

test("shows photos others shared, without keeping them", async ({ page, context }) => {
  const server = await open(page, context, { asGuest: true });
  server.notes = [note('n1', '', { photos: ['p1'] })];
  server.placePhotos.set('p1.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  const asked = page.waitForRequest(/place-photos\/p1\.jpg/);
  await openCreek(page);
  await expect(button(page, 'Open photo 1 of 1')).toBeVisible();
  await asked;
  await expect(button(page, 'Report these photos')).toBeVisible();
});

test('reports a note', async ({ page, context }) => {
  const server = await open(page, context);
  await openCreek(page);
  await button(page, 'Report the note “Magpies swoop”').click();
  const sheet = page.getByRole('dialog', { name: 'What’s wrong with this note?' });
  await expect(sheet).toContainText('won’t know it was you');
  await sheet.getByRole('button', { name: 'Send report' }).click();
  await expect(sheet.getByText('Choose what’s wrong.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Rude or upsetting' }).click();
  server.down = true;
  await sheet.getByRole('button', { name: 'Send report' }).click();
  await expect(sheet.getByText('Your report couldn’t be sent.')).toBeVisible();
  server.down = false;
  await sheet.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('Report sent. Thank you.')).toBeVisible();
  expect(server.reports).toEqual([{ note_id: 'n2', why: 'rude' }]);
  await expect(page.locator('#notes li').nth(1)).toHaveText('You reported this note. We’ll check it.');
  await expect(page.locator('#notes')).not.toContainText('Magpies');
});

test('a guest needs an account to report a note', async ({ page, context }) => {
  await open(page, context, { asGuest: true });
  await openCreek(page);
  await button(page, 'Report the note “Magpies swoop”').click();
  await expect(page.getByRole('dialog')).toContainText('You need an account to report a note.');
  await expect(button(page, 'Send report')).toBeHidden();
  await button(page, 'I have an account').click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('marks where I am and have been, and lists what is tapped on the map', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -37.85, longitude: 145 });
  const server = await open(page, context);
  await expect(page.getByRole('heading', { name: 'All 2 places' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'You are here' })).toBeVisible();
  const pin = (name: string) => page.getByRole('group', { name: 'Map of places' }).getByRole('button', { name, exact: true });
  await expect(pin('Creek Park')).toHaveClass(/is-new/);
  await expect(pin('Creek Park')).toHaveText('');
  await pin('Creek Park').click();
  await expect(names(page)).toHaveText(['Creek Park']);
  await expect(pin('Creek Park')).toHaveText('Creek Park');
  await pin('Creek Park').click();
  await expect(names(page)).toHaveCount(2);

  // You are in the middle.
  const map = (await page.locator('#places-map').boundingBox())!;
  const you = (await page.getByRole('img', { name: 'You are here' }).boundingBox())!;
  expect(Math.abs(you.x + 10 - (map.x + map.width / 2))).toBeLessThan(3);
  expect(Math.abs(you.y + 10 - (map.y + map.height / 2))).toBeLessThan(3);

  await openCreek(page);
  await button(page, 'Log a walk here').click();
  await button(page, 'Save').click();
  await expect.poll(() => server.rows.size).toBe(1);
  await button(page, 'Back').click();
  await expect(page.locator('#places li').filter({ hasText: 'Creek Park' })).toContainText('5.6 km away, been once');
  await expect(pin('Creek Park')).not.toHaveClass(/is-new/);

  await button(page, 'Filters').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Not been yet' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Show 1 place' }).click();
  await expect(names(page)).toHaveText(['Hill Park']);
  await button(page, 'My places').click();
  await expect(names(page)).toHaveText(['Creek Park']);
});

test('groups places that are close together, and splits them when zoomed in', async ({ page, context }) => {
  const server = await open(page, context);
  server.othersPlaces = [shared('One', -37.8), shared('Two', -37.803), shared('Far', -37.83)];
  await button(page, 'My places').click();
  await button(page, 'Nearby').click();
  const map = page.getByRole('group', { name: 'Map of places' });
  await map.getByRole('button', { name: '2 places here, show them in the list' }).click();
  await expect(names(page)).toHaveText(['One', 'Two']);
  await expect(map.getByRole('button', { name: 'Two', exact: true })).toHaveCount(0);
  await map.getByRole('button', { name: '2 places here, show them in the list' }).click();
  // Zooming in keeps the spot under the pointer still.
  const both = map.getByRole('button', { name: /2 places here/ });
  const at = (await both.boundingBox())!;
  await expect(async () => {
    await page.mouse.dblclick(at.x + 50, at.y + 22);
    await expect(both).toHaveCount(0, { timeout: 700 });
  }).toPass({ timeout: 15_000 });
  await expect(map.getByRole('button', { name: 'One', exact: true })).toBeVisible();
});

test('finds a suburb for someone who does not share where they are', async ({ page, context }) => {
  await open(page, context, { asGuest: true });
  const searches: URL[] = [];
  await context.route('https://api.geoapify.com/**', (route) => {
    searches.push(new URL(route.request().url()));
    const found = searches.at(-1)!.searchParams.get('text') === 'Northcote';
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { results: found ? [{ name: 'Northcote', lat: -37.81, lon: 145 }] : [] },
    });
  });
  await expect(page.getByText('Search for a suburb to see what’s close to it.')).toBeVisible();
  const search = page.getByRole('searchbox');
  await search.fill('Nowhere');
  await button(page, 'Show places near “Nowhere”').click();
  await expect(page.getByText('We couldn’t find “Nowhere”.')).toBeVisible();
  await search.fill('Northcote');
  await search.press('Enter'); // no place has this in its name or address
  await expect(page.getByRole('heading', { name: 'Only 1 place near Northcote so far' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'All 2 places' })).toBeVisible();
  expect(searches.at(-1)!.searchParams.get('filter')).toContain('circle:'); // near the places, not on the other side of the world
  await expect(page.locator('#places li').first()).toContainText(/Creek Park.*1.1 km away, not been yet/s);
  await button(page, 'Clear').click();
  await expect(page.getByRole('heading', { name: '2 places to walk' })).toBeVisible();
});

test('never sends where I am when searching for a suburb', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -37.81234, longitude: 145.06789 });
  const sent: string[] = [];
  page.on('request', (request) => sent.push(decodeURIComponent(request.url())));
  await open(page, context);
  await expect(page.getByRole('heading', { name: 'All 2 places' })).toBeVisible();
  await page.getByRole('searchbox').fill('Northcote');
  await button(page, 'Show places near “Northcote”').click();
  await expect.poll(() => sent.some((url) => url.includes('circle:145.1,-37.8,'))).toBe(true); // only roughly
  expect(sent.filter((url) => /37\.812|145\.067/.test(url))).toEqual([]);
});

test('the admin page is only for admins', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await page.goto('/admin.html');
  await expect(page.getByText('Sign in to Pawprint first')).toBeVisible();
  await openLink(page);
  await page.goto('/admin.html');
  await expect(page.getByText('This page is only for Pawprint’s admins.')).toBeVisible();

  server.isAdmin = true;
  const reported = (id: string, text: string) => ({ id, place: 'Creek Park', text, reported_text: 'Rude words', photos: [], reasons: { rude: 2, spam: 1 }, removed: false });
  server.toReview = [reported('r1', 'Rude words'), reported('r2', 'Now nice')];
  await page.reload();
  await expect(page.getByText('2 notes to review')).toBeVisible();
  const cards = page.getByRole('listitem');
  await expect(cards.first()).toContainText('Reported as rude or upsetting (2), spam or an ad (1)');
  await expect(cards.nth(1)).toContainText('When it was reported: “Rude words”');
  await cards.first().getByRole('button', { name: 'Remove note' }).click();
  await expect(page.getByText('1 note to review')).toBeVisible();
  await cards.nth(1).getByRole('button', { name: 'Keep note' }).click();
  await expect(page.getByText('Nothing to review.')).toBeVisible();
  await cards.getByRole('button', { name: 'Put it back' }).click();
  await expect(cards).toHaveCount(0);
});
