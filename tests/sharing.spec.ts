import { test, expect, type Page } from '@playwright/test';
import { continueAsGuest, fakeSupabase, openLink, signIn, USER } from './fake-supabase';
import { answer } from './helpers';

const OUTDOORS = 'Outdoors Park, beach, trail';
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Share with other dog owners?' });
const changeSheet = (page: Page) => page.getByRole('dialog', { name: 'How should we share this?' });

const creek = { name: 'Creek Park', address: '1 River Road', id: 'p1', lat: 10.5, lng: 20.5 };
type Server = Awaited<ReturnType<typeof fakeSupabase>>;

/** Puts a walk at a place in the account, or on the device for a guest, and opens the place. */
async function openPlace(page: Page, server: Server | null, place: { name: string; address?: string; id?: string; lat?: number; lng?: number } = creek) {
  if (server) {
    server.rows.set('w1', {
      id: 'w1', date: '2026-01-02', minutes: 30, note: '', start_time: null, dog_ids: [], photo_ids: [], created_at: '2026-01-02T00:00:00Z',
      place_name: place.name, place_address: place.address ?? null, place_id: place.id ?? null, place_lat: place.lat ?? null, place_lng: place.lng ?? null,
    } as never);
    await openLink(page);
  } else {
    await continueAsGuest(page);
    await page.evaluate((at) => {
      localStorage.setItem('pawprint.walks', JSON.stringify([{ id: 'w1', createdAt: 1, date: '2026-01-02', minutes: 30, note: '', place: at }]));
    }, place);
    await page.reload();
  }
  await page.locator('#walks').getByRole('button').click();
  await button(page, 'See place').click();
}

async function addNote(page: Page) {
  await button(page, 'Edit details').click();
  await answer(page, 'What kind of place is it?', OUTDOORS);
  await page.getByRole('textbox', { name: 'Good to know' }).fill('Muddy');
}

test('asks once whether to share a place, and shows what others would see', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openPlace(page, server);
  await addNote(page);
  await answer(page, 'Off-leash', 'Yes');
  await answer(page, 'Shade', 'Lots');
  await expect(page.getByText('Only you can see this unless you share it')).toBeVisible();
  await save(page);
  await expect(sheet(page)).toContainText('Creek Park');
  await expect(sheet(page)).toContainText('Off-leash, lots of shade');
  await expect(sheet(page)).toContainText('Muddy');
  await button(page, 'Keep private').click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByText('Only you can see these details').first()).toBeVisible();
  await expect.poll(() => server.places.get('id:p1')?.share_asked).toBe(true);
  expect(server.shares.size).toBe(0);

  // It doesn't ask about this place again, not even after a reload.
  await page.reload();
  await page.locator('#walks').getByRole('button').click();
  await button(page, 'See place').click();
  await button(page, 'Edit details').click();
  await page.getByRole('textbox', { name: 'Good to know' }).fill('Dry');
  await save(page);
  await expect(page.getByText('Details saved')).toBeVisible();
  await expect(sheet(page)).toBeHidden();
});

test('shares anonymously, then with a name, then stops', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openPlace(page, server);
  await addNote(page);
  await save(page);
  await button(page, 'Share anonymously').click();
  await expect(page.locator('#toast')).toContainText('Shared anonymously');
  // The request says nothing about who: the database fills that in.
  expect([...server.shares.values()]).toEqual([{ place_key: 'id:p1', with_name: false }]);

  // Later changes are shared too, and the form says so.
  await button(page, 'Edit details').click();
  await expect(page.getByText('Other dog owners will see your changes')).toBeVisible();
  await save(page);
  await expect(page.getByText('Saved and shared')).toBeVisible();

  await button(page, 'Change how it is shared').click();
  await changeSheet(page).getByRole('button', { name: 'Share as Sam' }).click();
  await expect(page.locator('#toast')).toContainText('Shared as Sam');
  expect(server.shares.get('id:p1')?.with_name).toBe(true);

  await page.reload();
  await page.locator('#walks').getByRole('button').click();
  await button(page, 'See place').click();
  await expect(page.locator('#share-row')).toContainText('Shared as Sam');
  await button(page, 'Change how it is shared').click();
  await changeSheet(page).getByRole('button', { name: 'Stop sharing' }).click();
  await expect(page.locator('#toast')).toContainText('No longer shared');
  expect(server.shares.size).toBe(0);
  await expect(button(page, 'Share')).toBeVisible();
});

test('says so when sharing fails, and lets them try again', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openPlace(page, server);
  await addNote(page);
  await save(page);
  await expect(sheet(page)).toBeVisible();
  server.down = true;
  await button(page, 'Share anonymously').click();
  await expect(sheet(page).getByRole('alert')).toHaveText("This place couldn't be shared. Check your signal and try again.");
  expect(server.shares.size).toBe(0);
  server.down = false;
  await button(page, 'Share anonymously').click();
  await expect(page.locator('#toast')).toContainText('Shared anonymously');
  expect(server.shares.size).toBe(1);
});

test('asks for a first name before sharing with one', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  server.firstName = '';
  await openPlace(page, server);
  await addNote(page);
  await save(page);
  await button(page, 'Share with my first name').click();
  await page.getByRole('textbox', { name: 'First name' }).fill('Robin');
  await page.getByRole('dialog', { name: 'Your first name' }).getByRole('button', { name: 'Save' }).click();
  expect(server.shares.size).toBe(0); // they still choose
  await button(page, 'Share as Robin').click();
  await expect(page.locator('#toast')).toContainText('Shared as Robin');
});

test('never offers to share a place that was typed in', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openPlace(page, server, { name: 'Home' });
  await addNote(page);
  await expect(page.locator('#who-sees')).toHaveText('Only you can see this');
  await save(page);
  await expect(page.getByText('Details saved')).toBeVisible();
  await expect(sheet(page)).toBeHidden();
  await expect(button(page, 'Share')).toBeHidden();
});

test('warns before sharing something that looks like a home', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openPlace(page, server, { ...creek, name: '12 Elm Street' });
  await addNote(page);
  await save(page);
  await expect(sheet(page)).toContainText("This looks like a street address. Don't share anyone's home.");
});

test('a guest can keep details, but needs an account to share', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openPlace(page, null);
  await addNote(page);
  await save(page);
  await expect(page.getByText('Details saved')).toBeVisible();
  await expect(sheet(page)).toBeHidden();
  await button(page, 'Share').click();
  await expect(sheet(page)).toContainText('You need an account to share.');
  await expect(button(page, 'Share anonymously')).toBeHidden();
  await sheet(page).getByRole('button', { name: 'I have an account' }).click();
  await signIn(page, 'walk-the-dog');
  await expect(page.locator('#walks').getByRole('button')).toBeVisible();
  // Signing in keeps the details, and shares nothing by itself.
  await expect.poll(() => server.places.get('id:p1')?.note).toBe('Muddy');
  expect(server.shares.size).toBe(0);
});

test('shows how close Nearby is to opening', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  server.sharedPlaces = 12;
  await continueAsGuest(page);
  await button(page, 'Places').click();
  await expect(button(page, 'My places')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Nearby').click();
  await expect(page.getByRole('heading', { name: 'Nearby is coming soon' })).toBeVisible();
  await expect(page.getByText('12 of 50 places shared')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No places yet' })).toBeHidden();
  await button(page, 'Go to My places').click();
  await expect(page.getByRole('heading', { name: 'No places yet' })).toBeVisible();

  // It never shows a made-up number.
  server.down = true;
  await button(page, 'Nearby').click();
  await expect(page.getByText("The number of shared places couldn't load.")).toBeVisible();
  await expect(page.getByText(/of 50 places shared/)).toBeHidden();
});

test('forgets what was shared when signing out', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openPlace(page, server);
  await addNote(page);
  await save(page);
  await button(page, 'Share anonymously').click();
  await expect(page.locator('#toast')).toContainText('Shared anonymously');
  await page.goto('/');
  await button(page, 'Account').click();
  await button(page, 'Sign out').click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(await page.evaluate((id) => localStorage.getItem(`pawprint.shares.${id}`), USER.id)).toBeNull();
});
