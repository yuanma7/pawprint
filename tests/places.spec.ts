import { test, expect, type Page } from '@playwright/test';
import { addDog, answer, fakePlaces, notNow, walkAt } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.clock.setFixedTime(new Date(2026, 5, 17, 12)); // Wednesday, June 17
  await fakePlaces(page);
  await page.goto('/');
});

const save = (page: Page) => page.getByRole('button', { name: 'Save' }).click();
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const about = (page: Page) => page.getByRole('region', { name: 'What it’s like for dogs' });
const openVisit = (page: Page) => page.locator('#walks').getByRole('button').first().click();

test('asks about a new place, and shows the answers on its page', async ({ page }) => {
  await walkAt(page, 'creek', 'Creek Park');
  const sheet = page.getByRole('dialog', { name: 'What’s it like for dogs?' });
  await expect(sheet).toContainText('You walked at Creek Park for the first time.');
  await sheet.getByRole('button', { name: 'Add details' }).click();

  await expect(page.getByRole('heading', { name: /^(Add|Edit) details$/ })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Off-leash' })).toBeHidden();
  await answer(page, 'What kind of place is it?', 'Outdoors Park, beach, trail');
  await answer(page, 'Off-leash', 'Sometimes');
  await answer(page, 'When can’t dogs be off-leash?', 'When sport is on');
  await page.getByLabel('Add times or days (optional)').fill('Games on Saturday');
  await answer(page, 'Fully fenced', 'Partly');
  await answer(page, 'Drinking water', 'No');
  await answer(page, 'Shade', 'Lots');
  await page.getByRole('textbox', { name: 'Good to know' }).fill('Muddy after rain');
  await save(page);

  await expect(heading(page, 'Creek Park')).toBeVisible();
  await expect(page.getByText('Details saved')).toBeVisible();
  await expect(page.locator('#spot-address')).toHaveText('1 River Road, Springfield');
  await expect(about(page).getByRole('listitem')).toHaveText([
    /Off-leash, except when sport is on.*Games on Saturday.*Check the sign when you arrive/s,
    'Partly fenced',
    'No drinking water',
    'Lots of shade',
  ]);
  // What wasn't answered must never look like a No.
  await expect(about(page)).toContainText('Not sure yet: swimming, lights at night');
  await expect(page.getByRole('region', { name: 'Good to know' })).toContainText('Muddy after rain');

  // It is all still there after a reload.
  await page.reload();
  await openVisit(page);
  await page.getByRole('button', { name: 'See place' }).click();
  await expect(about(page)).toContainText('Off-leash, except when sport is on');
  await page.getByRole('button', { name: /^(Add|Edit) details$/ }).click();
  await expect(page.getByRole('group', { name: 'Shade' }).getByRole('button', { name: 'Lots' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('textbox', { name: 'Good to know' })).toHaveValue('Muddy after rain');
});

test('tapping an answer again takes it back', async ({ page }) => {
  await walkAt(page, 'creek', 'Creek Park');
  await page.getByRole('button', { name: 'Add details' }).click();
  await answer(page, 'What kind of place is it?', 'Outdoors Park, beach, trail');
  await answer(page, 'Swimming', 'No');
  await answer(page, 'Off-leash', 'Yes');
  await answer(page, 'Off-leash', 'No'); // one answer at a time
  await expect(page.getByRole('group', { name: 'Off-leash' }).getByRole('button', { pressed: true })).toHaveText(['No']);
  await answer(page, 'Swimming', 'No');
  await save(page);
  await expect(about(page)).toContainText('On leash only');
  await expect(about(page)).toContainText('Not sure yet: fully fenced, swimming, drinking water, shade, lights at night');
});

test('a venue only asks where dogs are allowed', async ({ page }) => {
  await walkAt(page, 'creek', 'Creek Park');
  await page.getByRole('button', { name: 'Add details' }).click();
  await answer(page, 'What kind of place is it?', 'Outdoors Park, beach, trail');
  await answer(page, 'Off-leash', 'Yes');
  await answer(page, 'What kind of place is it?', 'Venue Café, pub, shop');
  await expect(page.getByRole('group', { name: 'Off-leash' })).toBeHidden();
  await answer(page, 'Dogs allowed', 'Outside only');
  await save(page);
  await expect(about(page)).toContainText('Dogs allowed outside only');
  await expect(about(page)).not.toContainText('Off-leash');
  await expect(about(page)).not.toContainText('Not sure yet');
});

test('asks about a place only once', async ({ page }) => {
  await walkAt(page, 'creek', 'Creek Park');
  await notNow(page);
  await expect(page.getByText('Walk logged', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();

  // Typing the name of a place you've been to means that place, even in other capitals.
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByLabel('Place (optional)').fill('creek park');
  await save(page);
  await expect(page.getByText('Walk logged', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
  await openVisit(page);
  await page.getByRole('button', { name: 'See place' }).click();
  await expect(page.getByText('2 walks, last today')).toBeVisible();
  await expect(about(page)).toContainText('Not sure yet');
});

test('lists my visits, and logs another walk from the place', async ({ page }) => {
  await addDog(page, 'Biscuit');
  await page.getByRole('button', { name: 'Walks', exact: true }).click();
  await walkAt(page, 'creek', 'Creek Park');
  await notNow(page);
  await openVisit(page);
  await page.getByRole('button', { name: 'See place' }).click();
  const visits = page.getByRole('region', { name: 'My visits' });
  await expect(visits).toContainText('1 walk, today');
  await expect(visits.getByRole('listitem')).toHaveText([/Today, 11:30 AM\s*Biscuit/]);

  await page.getByRole('button', { name: 'Log a walk here' }).click();
  await expect(page.getByLabel('Place (optional)')).toHaveValue('Creek Park');
  await page.getByRole('button', { name: 'Yesterday' }).click();
  await save(page);
  await expect(heading(page, 'Creek Park')).toBeVisible();
  await expect(page.getByText('Walk logged', { exact: true })).toBeVisible();
  await expect(visits.getByRole('listitem')).toHaveCount(2);
  await expect(visits).toContainText('2 walks, last today');

  // The walk that led here was left behind when another was logged, so Back skips it.
  await page.goBack();
  await expect(heading(page, 'Past walks')).toBeVisible();
});

test('goes back from a place to the walk, without losing changes', async ({ page }) => {
  await walkAt(page, 'creek', 'Creek Park');
  await notNow(page);
  await openVisit(page);
  await page.getByLabel('Note (optional)').fill('Half written');
  await page.getByRole('button', { name: 'See place' }).click();
  await page.getByRole('button', { name: /^(Add|Edit) details$/ }).click();
  await page.goBack();
  await expect(heading(page, 'Creek Park')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(heading(page, 'Edit walk')).toBeVisible();
  await expect(page.getByLabel('Note (optional)')).toHaveValue('Half written');
  await expect(page.locator('#place-map canvas')).toBeVisible();
});

test('deletes a visit from the place', async ({ page }) => {
  await walkAt(page, 'creek', 'Creek Park');
  await notNow(page);
  await openVisit(page);
  await page.getByRole('button', { name: 'See place' }).click();
  await page.getByRole('region', { name: 'My visits' }).getByRole('listitem').getByRole('button').click();
  await expect(heading(page, 'Edit walk')).toBeVisible();
  // It already came from this place, so this goes back instead of opening it again.
  await page.getByRole('button', { name: 'See place' }).click();
  await expect(heading(page, 'Creek Park')).toBeVisible();
  await page.getByRole('region', { name: 'My visits' }).getByRole('listitem').getByRole('button').click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete walk' }).click();
  await expect(heading(page, 'Creek Park')).toBeVisible();
  await expect(page.getByRole('region', { name: 'My visits' })).toContainText('No walks yet');
});

test('gives directions, and shows the place on a map', async ({ page }) => {
  await walkAt(page, 'creek', 'Creek Park');
  await notNow(page);
  await openVisit(page);
  await page.getByRole('button', { name: 'See place' }).click();
  await expect(page.getByRole('group', { name: 'Map showing Creek Park' }).locator('canvas')).toBeVisible();
  const link = page.getByRole('link', { name: 'Directions' });
  await expect(link).toHaveAttribute('href', /google\.com\/maps\/dir\/.*10\.5(,|%2C)20\.5/);
});

test('a place that was only typed in has no map or directions', async ({ page }) => {
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByLabel('Place (optional)').fill("Grandma's garden");
  await page.keyboard.press('Escape');
  await save(page);
  await notNow(page);
  await openVisit(page);
  await page.getByRole('button', { name: 'See place' }).click();
  await expect(page.getByText('No address yet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Directions' })).toBeHidden();
  await expect(page.getByRole('button', { name: /^(Add|Edit) details$/ })).toBeVisible();
});

test('answers fit on the smallest phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await walkAt(page, 'creek', 'Creek Park');
  await page.getByRole('button', { name: 'Add details' }).click();
  await answer(page, 'What kind of place is it?', 'Outdoors Park, beach, trail');
  await answer(page, 'Off-leash', 'Sometimes');
  // Letters are wider on some devices, such as GitHub's computers. Windows has Verdana, and Linux has DejaVu.
  await page.addStyleTag({ content: "#questions button { font-family: Verdana, 'DejaVu Sans', sans-serif }" });
  const spilling = await page
    .locator('#questions button')
    .evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
  expect(spilling).toEqual([]);
  // Nor may a wide button push the others off the screen.
  const wide = await page.locator('#questions button').evaluateAll((all) => all.filter((b) => b.getBoundingClientRect().right > 297).map((b) => b.textContent));
  expect(wide).toEqual([]);
});
