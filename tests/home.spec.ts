import { test, expect, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.clock.setFixedTime(new Date(2026, 5, 17, 12));
  await page.goto('/');
});

test('shows the empty walk log', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Pawprint' })).toBeVisible();
  await expect(page.getByText('No walks logged yet')).toBeVisible();
});

test('logs a walk and keeps it after a reload', async ({ page }) => {
  await page.getByRole('button', { name: 'Yesterday' }).click();
  await page.getByRole('button', { name: '5 minutes more' }).click();
  await page.getByLabel('Note (optional)').fill('River path');
  await page.getByRole('button', { name: 'Log walk' }).click();

  await expect(page.getByText('Walk logged')).toBeVisible();
  await page.reload();

  const walk = page.getByRole('listitem');
  await expect(walk).toHaveCount(1);
  await expect(walk).toContainText('Yesterday');
  await expect(walk).toContainText('River path');
  await expect(walk).toContainText('35 min');
  await expect(page.getByText('No walks logged yet')).toBeHidden();
});

test('picks an earlier day in the calendar and sorts newest first', async ({ page }) => {
  await page.getByRole('button', { name: 'Other day' }).click();
  await expect(page.getByRole('button', { name: 'Thursday, June 18, 2026' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await page.getByRole('button', { name: 'Wednesday, May 20, 2026' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByRole('button', { name: 'Log walk' }).click();

  await expect(page.getByRole('listitem')).toContainText(['Today', 'Wed, May 20']);
});

test('undoes the walk just logged', async ({ page }) => {
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();

  await expect(page.getByText('No walks logged yet')).toBeVisible();
});

test('rejects a duration that is out of range', async ({ page }) => {
  await page.getByLabel('Duration in minutes').fill('0');
  await page.getByRole('button', { name: 'Log walk' }).click();

  await expect(page.getByText('Enter a duration from 1 to 600 minutes.')).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(0);
});

test('deletes a walk', async ({ page }) => {
  await page.getByLabel('Note (optional)').fill('River path');
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByRole('listitem').getByRole('button').click();
  await expect(page.getByRole('dialog')).toContainText('River path');
  await page.getByRole('button', { name: 'Delete walk' }).click();

  await expect(page.getByText('No walks logged yet')).toBeVisible();
});

test('keeps walks saved by the first version', async ({ page }) => {
  await page.evaluate(() => {
    const walk = { id: 1781000000000, date: '2026-06-16', minutes: 45, note: 'Old walk' };
    localStorage.setItem('pawprint.walks', JSON.stringify([walk]));
  });
  await page.reload();

  await expect(page.getByRole('listitem')).toContainText('Old walk');
  await page.getByRole('listitem').getByRole('button').click();
  await page.getByRole('button', { name: 'Delete walk' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(0);
});

test('Enter in the note adds a line instead of saving', async ({ page }) => {
  const note = page.getByLabel('Note (optional)');
  await note.click();
  await page.keyboard.type('River path');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Met a beagle');
  await expect(page.getByRole('listitem')).toHaveCount(0);

  await page.getByRole('button', { name: 'Log walk' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(1);
  // innerText only has the line break if it is also shown on screen.
  expect(await page.locator('.walk-note').innerText()).toBe('River path\nMet a beagle');
  await expect(note).toHaveValue('');
});

test('adds up the walks since Sunday', async ({ page }) => {
  // The tests pretend that today is Wednesday, June 17, so this week began on Sunday, June 14.
  await page.evaluate(() => {
    const walks = [
      { id: 'a', createdAt: 1, date: '2026-06-13', minutes: 60, note: 'Saturday, last week' },
      { id: 'b', createdAt: 2, date: '2026-06-14', minutes: 45, note: 'Sunday, this week' },
    ];
    localStorage.setItem('pawprint.walks', JSON.stringify(walks));
  });
  await page.reload();
  await expect(page.getByText('This week: 1 walk, 45 min')).toBeVisible();

  await page.getByRole('button', { name: 'Log walk' }).click();
  await expect(page.getByText('This week: 2 walks, 75 min')).toBeVisible();
});

test('records the start time and sorts a day by it', async ({ page }) => {
  // The tests pretend that it is 12:00, so that is what the box starts with.
  const time = page.getByLabel('Start time');
  await expect(time).toHaveValue('12:00');

  await page.getByRole('button', { name: 'Log walk' }).click();
  await time.fill('07:15');
  await page.getByRole('button', { name: 'Log walk' }).click();

  await expect(page.getByRole('listitem')).toContainText(['Today, 12:00 PM', 'Today, 7:15 AM']);
  await expect(time).toHaveValue('12:00');
});

test('rejects a start time later today', async ({ page }) => {
  await page.getByLabel('Start time').fill('18:30');
  await page.getByRole('button', { name: 'Log walk' }).click();
  await expect(page.getByText("That time hasn't happened yet.")).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(0);

  await page.getByRole('button', { name: 'Yesterday' }).click();
  await page.getByRole('button', { name: 'Log walk' }).click();
  await expect(page.getByRole('listitem')).toContainText('Yesterday, 6:30 PM');
});

test('shows walks that have no start time', async ({ page }) => {
  await page.evaluate(() => {
    const walk = { id: 'a', createdAt: 1, date: '2026-06-17', minutes: 20, note: '' };
    localStorage.setItem('pawprint.walks', JSON.stringify([walk]));
  });
  await page.reload();
  await expect(page.locator('.walk-date')).toHaveText('Today');
});

/** Stands in for Geoapify and OpenFreeMap, and returns the searches it was sent. */
async function fakePlaces(page: Page) {
  const searches: URL[] = [];
  await page.route('https://api.geoapify.com/**', (route) => {
    searches.push(new URL(route.request().url()));
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        results: [
          { name: 'Creek Park', address_line2: '1 River Road, Springfield', place_id: 'p1', lat: 10.5, lon: 20.5 },
          { address_line1: 'Creek Street', address_line2: 'Springfield', place_id: 'p2', lat: 11, lon: 21 },
        ],
      },
    });
  });
  await page.route('https://tiles.openfreemap.org/**', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { version: 8, sources: {}, layers: [] },
    }),
  );
  return searches;
}

test('finds a place, saves it and shows it on a map', async ({ page }) => {
  const searches = await fakePlaces(page);
  const where = page.getByLabel('Where?');
  await where.fill('creek');
  await page.getByRole('option', { name: 'Creek Park' }).click();
  await expect(where).toHaveValue('Creek Park');
  await expect(page.getByText('1 River Road, Springfield')).toBeVisible();
  await expect(page.getByRole('listbox')).toBeHidden();
  await page.getByRole('button', { name: 'Log walk' }).click();
  await expect(where).toHaveValue('');

  await page.reload();
  await expect(page.getByRole('listitem')).toContainText('Creek Park');
  await page.getByRole('listitem').getByRole('button').click();
  await expect(page.getByRole('dialog')).toContainText('1 River Road, Springfield');
  await expect(page.locator('#walk-map canvas')).toBeVisible();
  await expect(page.locator('#walk-map .maplibregl-marker')).toBeVisible();
  await page.getByRole('button', { name: 'Keep it' }).click();

  // The next search looks near the last place first.
  await where.fill('cafe');
  await expect.poll(() => searches.at(-1)?.searchParams.get('bias')).toContain('proximity:20.5,10.5');
});

test('chooses a place with the keyboard, without saving the walk', async ({ page }) => {
  await fakePlaces(page);
  await page.getByLabel('Where?').fill('creek');
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Where?')).toHaveValue('Creek Street');
  await expect(page.getByRole('listitem')).toHaveCount(0);
});

test('keeps a typed place when the search fails', async ({ page }) => {
  await page.route('https://api.geoapify.com/**', (route) => route.abort());
  await page.getByLabel('Where?').fill("Grandma's garden");
  await expect(page.getByText("Couldn't search for places.")).toBeVisible();
  await page.getByRole('button', { name: 'Log walk' }).click();

  await page.getByRole('listitem').getByRole('button').click();
  await expect(page.getByRole('dialog')).toContainText("Grandma's garden");
  await expect(page.locator('#walk-map')).toBeHidden();
});
