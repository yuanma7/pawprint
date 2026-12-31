import { expect, type Page } from '@playwright/test';

/** Picks a start time on the open Log walk screen, such as '7:15 AM'. Minutes go up in fives. */
export async function pickTime(page: Page, time: string) {
  const [, hour, minutes, half] = time.match(/^(\d+):(\d+) (AM|PM)$/)!;
  await page.getByRole('button', { name: /^Start time/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Start time' });
  await sheet.getByRole('group', { name: 'Choose the hour' }).getByRole('button', { name: hour, exact: true }).click();
  await sheet.getByRole('group', { name: 'Choose the minutes' }).getByRole('button', { name: minutes, exact: true }).click();
  await sheet.getByRole('button', { name: half, exact: true }).click();
  await sheet.getByRole('button', { name: 'Done' }).click();
}

/** Adds a dog, starting from the Walks or Dogs tab, and ends on the Dogs tab. */
export async function addDog(page: Page, name: string) {
  await page.getByRole('button', { name: 'Dogs', exact: true }).click();
  await page.getByRole('button', { name: 'Add a dog' }).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: `Edit ${name}` }).waitFor();
}

/** Stands in for Geoapify and OpenFreeMap, and returns the searches it was sent. */
export async function fakePlaces(page: Page) {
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

/** Skips the question after a walk at a new place. */
export async function notNow(page: Page) {
  const sheet = page.getByRole('dialog', { name: 'What’s it like for dogs?' });
  await sheet.getByRole('button', { name: 'Not now' }).click();
  await expect(sheet).toBeHidden();
}

/** Logs a walk at a place from the search, and leaves the question about it open. */
export async function walkAt(page: Page, search: string, option: string) {
  await page.getByRole('button', { name: /^Log (a )?walk/ }).click();
  await page.getByLabel('Place (optional)').fill(search);
  await page.getByRole('option', { name: option }).click();
  await page.getByRole('button', { name: 'Save' }).click();
}

/** Taps an answer on the Edit details screen. */
export const answer = (page: Page, question: string, choice: string) =>
  page.getByRole('group', { name: question }).getByRole('button', { name: choice, exact: true }).click();
