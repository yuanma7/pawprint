import { test, expect, type Page } from '@playwright/test';
import { pickTime } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.clock.setFixedTime(new Date(2026, 5, 17, 12));
  await page.goto('/');
});

async function openLog(page: Page) {
  await page.getByRole('button', { name: 'Log walk' }).click();
  await expect(page.getByRole('heading', { name: 'Log walk' })).toBeVisible();
}

test('shows the empty walk log', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Pawprint' })).toBeVisible();
  await expect(page.getByText('No walks logged yet')).toBeVisible();
});

test('logs a walk and keeps it after a reload', async ({ page }) => {
  await openLog(page);
  await page.getByRole('button', { name: 'Yesterday' }).click();
  await page.getByRole('button', { name: '5 minutes more' }).click();
  await page.getByLabel('Note (optional)').fill('River path');
  await page.getByRole('button', { name: 'Save' }).click();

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
  await openLog(page);
  await page.getByRole('button', { name: 'Other day' }).click();
  await expect(page.getByRole('button', { name: 'Thursday, June 18, 2026' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await page.getByRole('button', { name: 'Wednesday, May 20, 2026' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: 'Save' }).click();
  await openLog(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('listitem')).toContainText(['Today', 'Wed, May 20']);
});

test('undoes the walk just logged', async ({ page }) => {
  await openLog(page);
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();

  await expect(page.getByText('No walks logged yet')).toBeVisible();
});

test('rejects a duration that is out of range', async ({ page }) => {
  await openLog(page);
  await page.getByLabel('Duration in minutes').fill('0');
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByText('Enter a duration from 1 to 600 minutes.')).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(0);
});

test('deletes a walk', async ({ page }) => {
  await openLog(page);
  await page.getByLabel('Note (optional)').fill('River path');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('listitem').getByRole('button').click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Note (optional)')).toHaveValue('River path');

  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete walk' }).click();
  await expect(page.getByText('Walk deleted')).toBeVisible();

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
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete walk' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(0);
});

test('Enter in the note adds a line instead of saving', async ({ page }) => {
  await openLog(page);
  const note = page.getByLabel('Note (optional)');
  await note.click();
  await page.keyboard.type('River path');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Met a beagle');
  await expect(page.getByRole('heading', { name: 'Log walk' })).toBeVisible();

  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(1);
  // innerText only has the line break if it is also shown on screen.
  expect(await page.locator('.walk-note').innerText()).toBe('River path\nMet a beagle');
  await openLog(page);
  await expect(note).toHaveValue('');
});

test('adds up the walks of the last 7 days', async ({ page }) => {
  // The tests pretend that today is Wednesday, June 17, so the first of the 7 days is June 11.
  await page.evaluate(() => {
    const walks = [
      { id: 'a', createdAt: 1, date: '2026-06-10', minutes: 60, note: 'Too long ago' },
      { id: 'b', createdAt: 2, date: '2026-06-11', minutes: 45, note: 'Just in time' },
    ];
    localStorage.setItem('pawprint.walks', JSON.stringify(walks));
  });
  await page.reload();
  const week = page.getByRole('region', { name: 'Last 7 days' });
  await expect(week).toContainText('45 min');
  await expect(week).toContainText('1 walk');

  await openLog(page);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(week).toContainText('1 h 15 min');
  await expect(week).toContainText('2 walks');
  await expect(week.getByRole('img')).toHaveAccessibleName(/last 7 days, ending today: 45, 0, 0, 0, 0, 0, 30/);
  await expect(week.locator('.bar-day')).toHaveText(['T', 'F', 'S', 'S', 'M', 'T', 'W']);
});

test('records the start time and sorts a day by it', async ({ page }) => {
  // The tests pretend that it is 12:00, so the guess is that the walk began at 11:30.
  const time = page.getByRole('button', { name: /^Start time/ });
  await openLog(page);
  await expect(time).toHaveText('11:30 AM');
  await page.getByRole('button', { name: 'Save' }).click();

  await openLog(page);
  await pickTime(page, '7:15 AM');
  await expect(time).toHaveText('7:15 AM');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('listitem')).toContainText(['Today, 11:30 AM', 'Today, 7:15 AM']);
});

test('rejects a start time later today', async ({ page }) => {
  await openLog(page);
  // The clock doesn't accept it for today, but it is fine for yesterday until the date changes.
  await page.getByRole('button', { name: 'Yesterday' }).click();
  await pickTime(page, '6:30 PM');
  await page.getByRole('button', { name: 'Today' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText("Choose a start time that has passed.")).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(0);

  await page.getByRole('button', { name: 'Yesterday' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('listitem')).toContainText('Yesterday, 6:30 PM');
});

test('shows walks that have no start time', async ({ page }) => {
  await page.evaluate(() => {
    const walk = { id: 'a', createdAt: 1, date: '2026-06-17', minutes: 20, note: '' };
    localStorage.setItem('pawprint.walks', JSON.stringify([walk]));
  });
  await page.reload();
  await expect(page.locator('.walk-when')).toHaveText('Today');

  // Saving it again must not make up a time.
  await page.getByRole('listitem').getByRole('button').click();
  await expect(page.getByRole('button', { name: /^Start time/ })).toHaveText('Choose a time');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.walk-when')).toHaveText('Today');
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
  const place = page.getByLabel('Place (optional)');
  await openLog(page);
  await place.fill('creek');
  await page.getByRole('option', { name: 'Creek Park' }).click();
  await expect(place).toHaveValue('Creek Park');
  await expect(page.getByText('1 River Road, Springfield')).toBeVisible();
  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(page.locator('#place-map canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();

  await page.reload();
  await expect(page.getByRole('listitem')).toContainText('Creek Park');
  await page.getByRole('listitem').getByRole('button').click();
  await expect(place).toHaveValue('Creek Park');
  await expect(page.getByText('1 River Road, Springfield')).toBeVisible();
  await expect(page.locator('#place-map canvas')).toBeVisible();
  await expect(page.locator('#place-map .maplibregl-marker')).toBeVisible();

  // Typing something else removes the map, and the search looks near the last place first.
  await place.fill('cafe');
  await expect(page.locator('#place-map')).toBeHidden();
  await expect.poll(() => searches.at(-1)?.searchParams.get('bias')).toContain('proximity:20.5,10.5');
});

test('chooses a place with the keyboard, without saving the walk', async ({ page }) => {
  await fakePlaces(page);
  await openLog(page);
  await page.getByLabel('Place (optional)').fill('creek');
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Place (optional)')).toHaveValue('Creek Street');
  await expect(page.getByRole('heading', { name: 'Log walk' })).toBeVisible();
});

test('keeps a typed place when the search fails', async ({ page }) => {
  await page.route('https://api.geoapify.com/**', (route) => route.abort());
  await openLog(page);
  await page.getByLabel('Place (optional)').fill("Grandma's garden");
  await expect(page.getByText("Couldn't search for places.")).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();

  await page.getByRole('listitem').getByRole('button').click();
  await expect(page.getByLabel('Place (optional)')).toHaveValue("Grandma's garden");
  await expect(page.locator('#place-map')).toBeHidden();
});

test('edits a walk', async ({ page }) => {
  await openLog(page);
  await page.getByLabel('Note (optional)').fill('River path');
  await page.getByRole('button', { name: 'Save' }).click();

  await page.getByRole('listitem').getByRole('button').click();
  await expect(page.getByRole('heading', { name: 'Edit walk' })).toBeVisible();
  await page.getByRole('button', { name: 'Yesterday' }).click();
  await page.getByRole('button', { name: '5 minutes more' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Walk updated')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('listitem')).toContainText(/Yesterday, 11:30 AM.*River path.*35 min/);
});

test("the phone's back button returns to the walks", async ({ page }) => {
  await openLog(page);
  await page.getByLabel('Note (optional)').fill('Changed my mind');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Past walks' })).toBeVisible();
  await expect(page.getByText('No walks logged yet')).toBeVisible();

  await openLog(page);
  await expect(page.getByLabel('Note (optional)')).toHaveValue('');
});

test('keeps the exact minutes of an older walk until they are changed', async ({ page }) => {
  await page.evaluate(() => {
    const walk = { id: 'a', createdAt: 1, date: '2026-06-17', time: '07:12', minutes: 20, note: '' };
    localStorage.setItem('pawprint.walks', JSON.stringify([walk]));
  });
  await page.reload();
  await page.getByRole('listitem').getByRole('button').click();
  await page.getByRole('button', { name: /^Start time/ }).click();
  await page.getByRole('group', { name: 'Choose the hour' }).getByRole('button', { name: '8', exact: true }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.walk-when')).toHaveText('Today, 8:12 AM');
});

test('sets the start time by dragging the hand of the clock', async ({ page }) => {
  await openLog(page);
  const time = page.getByRole('button', { name: /^Start time/ });
  await time.click();
  const sheet = page.getByRole('dialog', { name: 'Start time' });

  const box = (await sheet.getByRole('group', { name: 'Choose the hour' }).boundingBox())!;
  const [x, y, reach] = [box.x + box.width / 2, box.y + box.height / 2, box.width * 0.4];
  await page.mouse.move(x, y - reach); // 12
  await page.mouse.down();
  await page.mouse.move(x + reach, y, { steps: 5 }); // 3
  await page.mouse.move(x, y + reach, { steps: 5 }); // 6
  await page.mouse.up();
  await expect(sheet.getByRole('button', { name: 'Hour 6' })).toBeVisible();

  // Letting go moves on to the minutes.
  await expect(sheet.getByRole('group', { name: 'Choose the minutes' })).toBeVisible();
  await page.mouse.click(x + reach, y); // 15
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(time).toHaveText('6:15 AM');
});

test('does not accept a time that has not happened, and Cancel changes nothing', async ({ page }) => {
  await openLog(page);
  const time = page.getByRole('button', { name: /^Start time/ });
  await time.click();
  const sheet = page.getByRole('dialog', { name: 'Start time' });
  await sheet.getByRole('button', { name: 'PM', exact: true }).click(); // 11:30 PM
  await expect(sheet.getByText('This time hasn’t happened yet.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Done' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(time).toHaveText('11:30 AM');
});

test('sets the start time from how long ago the walk began', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 17, 0, 20)); // just after midnight
  await openLog(page);
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await page.getByRole('button', { name: /^Start time/ }).click();
  await page.getByRole('button', { name: '1 hour ago' }).click();
  await expect(page.getByRole('button', { name: /^Start time/ })).toHaveText('11:20 PM');
  // An hour ago was yesterday, so the date has to follow.
  await expect(page.getByRole('button', { name: 'Yesterday' })).toHaveAttribute('aria-pressed', 'true');

  // The shortcuts only make sense for today.
  await page.getByRole('button', { name: /^Start time/ }).click();
  await expect(page.getByRole('button', { name: '1 hour ago' })).toBeHidden();
});

test('the clock works with a keyboard', async ({ page }) => {
  await openLog(page);
  await page.getByRole('button', { name: /^Start time/ }).click();
  await page.getByRole('group', { name: 'Choose the hour' }).getByRole('button', { name: '9', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('group', { name: 'Choose the minutes' }).getByRole('button', { name: '45', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: /^Start time/ })).toHaveText('9:45 AM');
});

test('leaves out the last 7 days until there is a walk, and shows long walks in hours', async ({ page }) => {
  const week = page.getByRole('region', { name: 'Last 7 days' });
  await expect(page.getByText('No walks logged yet')).toBeVisible();
  await expect(week).toBeHidden();

  await page.evaluate(() => {
    const walk = { id: 'a', createdAt: 1, date: '2026-06-01', time: '08:00', minutes: 95, note: '' };
    localStorage.setItem('pawprint.walks', JSON.stringify([walk]));
  });
  await page.reload();
  await expect(page.getByRole('listitem')).toContainText('1 h 35 min');
  await expect(week).toContainText('No walks yet'); // that walk was weeks ago
});

test('marks the tab that is open, from the start', async ({ page }) => {
  const walks = page.getByRole('button', { name: 'Walks', exact: true });
  const dogs = page.getByRole('button', { name: 'Dogs', exact: true });
  await expect(walks).toHaveAttribute('aria-current', 'page');
  await dogs.click();
  await expect(dogs).toHaveAttribute('aria-current', 'page');
  await expect(walks).toHaveAttribute('aria-current', 'false');
});

test("compares the dogs' walks on a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    const dog = (id: string, name: string) => ({ id, name, breed: '', birthday: null, createdAt: 1 });
    const walk = (id: string, minutes: number) => ({ id, createdAt: 1, date: '2026-06-17', minutes, note: '', dogs: [id] });
    localStorage.setItem('pawprint.dogs', JSON.stringify([dog('a', 'Biscuit'), dog('b', 'Juno')]));
    localStorage.setItem('pawprint.walks', JSON.stringify([walk('a', 130), walk('b', 65)]));
  });
  await page.reload();
  // Letters are wider on some devices, such as GitHub's computers, and must not squeeze the bars.
  await page.addStyleTag({ content: '.dog-week-name, .dog-week-total { letter-spacing: 2px }' });
  const widths = await page.locator('.dog-track span').evaluateAll((bars) => bars.map((bar) => bar.clientWidth));
  expect(widths[0]).toBeGreaterThan(widths[1] * 1.5);
});

test('stays in the app when Back is tapped twice', async ({ page }) => {
  await openLog(page);
  await page.getByRole('button', { name: 'Back' }).evaluate((button: HTMLElement) => {
    button.click();
    button.click();
  });
  await page.waitForTimeout(500);
  await expect(page.getByRole('heading', { name: 'Past walks' })).toBeVisible();
});

test.describe('on a phone set to Australian English', () => {
  test.use({ locale: 'en-AU' });

  test('shows dates and times the way the phone does', async ({ page }) => {
    await page.evaluate(() => {
      const walk = { id: 'a', createdAt: 1, date: '2026-06-02', time: '18:30', minutes: 20, note: '' };
      localStorage.setItem('pawprint.walks', JSON.stringify([walk]));
    });
    await page.reload();
    await expect(page.locator('.walk-when')).toHaveText(/^Tue,? 2 June?, 6:30\spm$/);

    // Weeks start on Monday there.
    await openLog(page);
    await page.getByRole('button', { name: 'Other day' }).click();
    await expect(page.locator('.weekdays span')).toHaveText(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    const first = page.getByRole('button', { name: /^Monday,? 1 June 2026$/ });
    const column = (await first.boundingBox())!.x;
    expect(column).toBeLessThan((await page.locator('.weekdays span').nth(1).boundingBox())!.x);
  });
});

test.describe('on a phone with a 24-hour clock', () => {
  test.use({ locale: 'en-GB' });

  test('shows a 24-hour time', async ({ page }) => {
    await page.evaluate(() => {
      const walk = { id: 'a', createdAt: 1, date: '2026-06-17', time: '18:05', minutes: 20, note: '' };
      localStorage.setItem('pawprint.walks', JSON.stringify([walk]));
    });
    await page.reload();
    await expect(page.locator('.walk-when')).toHaveText('Today, 18:05');
  });
});
