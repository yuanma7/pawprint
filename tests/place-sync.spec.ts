import { test, expect, type Page } from '@playwright/test';
import { continueAsGuest, fakeSupabase, openLink, signIn, USER } from './fake-supabase';
import { answer, notNow } from './helpers';

const save = (page: Page) => page.getByRole('button', { name: 'Save' }).click();
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const OUTDOORS = 'Outdoors Park, beach, trail';

async function walkIn(page: Page, place: string) {
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByLabel('Place (optional)').fill(place);
  await save(page);
}

async function smallPhoto(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 300;
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  return { name: 'sign.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(data, 'base64') };
}

test('keeps place details and photos in the account', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await walkIn(page, 'Elm Park');
  await page.getByRole('button', { name: 'Add details' }).click();
  await answer(page, 'What kind of place is it?', OUTDOORS);
  await answer(page, 'Swimming', 'No');
  await page.getByRole('textbox', { name: 'Good to know' }).fill('Muddy');
  await page.getByLabel('Add place photos').setInputFiles(await smallPhoto(page));
  await expect(page.getByRole('button', { name: 'Open photo 1' })).toBeVisible();
  await save(page);

  await expect.poll(() => server.places.size).toBe(1);
  const [row] = server.places.values();
  expect(row).toMatchObject({ place_key: 'name:elm park', name: 'Elm Park', kind: 'outdoors', swimming: 'no', note: 'Muddy' });
  expect(row.off_leash).toBeNull(); // not answered
  // The photo's address must not say whose it is.
  await expect.poll(() => [...server.placePhotos.keys()]).toEqual([`${row.photo_ids[0]}.jpg`]);
  expect(server.photos.size).toBe(0);

  // Signing out clears it all from this device. Signing in brings it back.
  await page.goto('/');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(heading(page, 'Sign in')).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('Muddy');
  await signIn(page, 'walk-the-dog');
  await page.locator('#walks').getByRole('button').click();
  await page.getByRole('button', { name: 'See place' }).click();
  await expect(page.getByText('No swimming')).toBeVisible();
  const image = page.getByRole('button', { name: 'Open photo 1' }).locator('img');
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  // Removing the photo removes it from the account.
  await page.getByRole('button', { name: /^(Add|Edit) details$/ }).click();
  await page.getByRole('button', { name: 'Remove photo 1' }).click();
  await save(page);
  await expect.poll(() => server.placePhotos.size).toBe(0);
});

test("a guest's place details fill gaps in their account, without replacing answers", async ({ page, context }) => {
  const server = await fakeSupabase(context);
  server.places.set('name:elm park', {
    user_id: USER.id, place_key: 'name:elm park', name: 'Elm Park', address: null, geo_id: null, lat: null, lng: null,
    kind: 'outdoors', off_leash: 'no', off_leash_except: [], off_leash_times: '', fenced: null, swimming: null, water: null,
    shade: null, lights: null, dogs_allowed: null, note: 'From the account', photo_ids: [], updated_at: '2026-01-01T00:00:00Z',
  });
  await continueAsGuest(page);
  await walkIn(page, 'Elm Park');
  await page.getByRole('button', { name: 'Add details' }).click();
  await answer(page, 'What kind of place is it?', OUTDOORS);
  await answer(page, 'Off-leash', 'Yes');
  await answer(page, 'Shade', 'Lots');
  await page.getByRole('textbox', { name: 'Good to know' }).fill('From the guest');
  await save(page);
  expect(server.places.size).toBe(1);

  await page.goto('about:blank');
  await openLink(page);
  await expect.poll(() => server.places.get('name:elm park')).toMatchObject({ off_leash: 'no', shade: 'lots', note: 'From the account' });
});

test('says when place details have not uploaded yet', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  server.down = true;
  await walkIn(page, 'Elm Park');
  await page.getByRole('button', { name: 'Add details' }).click();
  await page.getByRole('button', { name: /^Outdoors/ }).click();
  await save(page);
  await page.goBack();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByText("1 walk and 1 place haven't uploaded yet")).toBeVisible();
});

test('an unsaved walk keeps its photos while looking at its place', async ({ page, context }) => {
  await fakeSupabase(context);
  await openLink(page);
  await walkIn(page, 'Elm Park');
  await notNow(page);
  await page.locator('#walks').getByRole('button').click();
  await page.getByLabel('Add photos').setInputFiles(await smallPhoto(page));
  await expect(page.getByRole('button', { name: 'Open photo 1' })).toBeVisible();
  await page.getByRole('button', { name: 'See place' }).click();
  await page.getByRole('button', { name: /^(Add|Edit) details$/ }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(heading(page, 'Elm Park')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('button', { name: 'Open photo 1' })).toBeVisible();
  await save(page);
  await expect(page.getByRole('img', { name: '1 photo' })).toBeVisible();
});
