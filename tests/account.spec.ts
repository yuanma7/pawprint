import { test, expect } from '@playwright/test';
import { continueAsGuest, dogsIn, fakeSupabase, logWalk, notes, openLink, signIn, USER } from './fake-supabase';
import { addDog, pickTime } from './helpers';

test('signs in with a password', async ({ page, context }) => {
  await fakeSupabase(context);
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Enter your email address')).toBeVisible();

  await signIn(page, 'wrong-password');
  await expect(page.getByText("That email and password don't match")).toBeVisible();

  await signIn(page, 'walk-the-dog');
  await expect(page.getByRole('heading', { name: 'Past walks' })).toBeVisible();
  // The password must not be kept anywhere on the device or left in the form.
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('walk-the-dog');
  await expect(page.locator('#password')).toHaveValue('');
});

test('keeps what was typed while the page was still loading', async ({ page, context }) => {
  await fakeSupabase(context);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Password', { exact: true }).fill('typed early');
  await page.waitForTimeout(500);
  await expect(page.getByRole('heading', { name: 'Create account' })).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('typed early');
});

test('creates an account and asks to confirm the email', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await page.goto('/');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Email').fill('new@example.com');
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Enter your first name.')).toBeVisible();
  await page.getByRole('textbox', { name: 'First name' }).fill('Alex');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use at least 8 characters')).toBeVisible();
  expect(server.emails).toEqual([]);

  await page.getByLabel('Password', { exact: true }).fill('long enough');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText('new@example.com')).toBeVisible();
  expect(server.emails).toEqual(['signup new@example.com']);
  expect(server.firstName).toBe('Alex');

  server.emailStatus = 429;
  await page.getByRole('button', { name: 'Send it again' }).click();
  await expect(page.getByText('Too many emails requested')).toBeVisible();
});

test('points people who already have an account to sign in', async ({ page, context }) => {
  await fakeSupabase(context);
  await page.goto('/');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('textbox', { name: 'First name' }).fill('Sam');
  await page.getByLabel('Email').fill(USER.email);
  await page.getByLabel('Password', { exact: true }).fill('long enough');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('You already have an account')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('resets a forgotten password', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await page.goto('/');
  await page.getByLabel('Email').fill(USER.email);
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByLabel('Email')).toHaveValue(USER.email);
  await page.getByRole('button', { name: 'Send link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  expect(server.emails).toEqual(['recover sam@example.com']);
  await page.getByRole('button', { name: 'Send it again' }).click();
  await expect(page.getByText('Link sent again')).toBeVisible();
  expect(server.emails).toHaveLength(2);

  await page.goto('about:blank');
  await openLink(page, 'recovery');
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await page.getByLabel('New password', { exact: true }).fill('a better one');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('Password saved. Sign in with it now.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(server.password).toBe('a better one');

  await signIn(page, 'a better one');
  await expect(page.getByRole('heading', { name: 'Past walks' })).toBeVisible();
});

test('explains an expired link', async ({ page, context }) => {
  await fakeSupabase(context);
  await page.goto('/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid');
  await expect(page.getByText('That link has expired or was already used')).toBeVisible();
});

test('adds walks already on the device to the account', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await page.goto('/');
  await page.evaluate(() => {
    const walk = { id: 1781000000000, date: '2026-06-16', minutes: 45, note: 'Before signing in' };
    localStorage.setItem('pawprint.walks', JSON.stringify([walk]));
  });
  await page.goto('about:blank');
  await openLink(page);

  await expect(page.getByRole('listitem')).toContainText('Before signing in');
  await expect.poll(() => notes(server)).toEqual(['Before signing in']);
});

test('shares walks between two devices', async ({ page, context, browser, baseURL }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await logWalk(page, 'From the phone');
  await expect.poll(() => notes(server)).toEqual(['From the phone']);

  const computer = await browser.newContext({ baseURL });
  const other = await fakeSupabase(computer);
  other.rows = server.rows;
  const computerPage = await computer.newPage();
  await openLink(computerPage);
  await expect(computerPage.getByRole('listitem')).toContainText('From the phone');

  await computerPage.getByRole('listitem').getByRole('button').click();
  await computerPage.getByRole('button', { name: 'Delete' }).click();
  await computerPage.getByRole('button', { name: 'Delete walk' }).click();
  await expect.poll(() => notes(server)).toEqual([]);
  await page.reload();
  await expect(page.getByText('No walks logged yet')).toBeVisible();
  await computer.close();
});

test('saves a walk with no signal and uploads it later', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await expect(page.getByText('No walks logged yet')).toBeVisible();

  await context.setOffline(true);
  await logWalk(page, 'No signal here');
  await expect(page.getByText('Saved on this device.')).toBeVisible();
  expect(notes(server)).toEqual([]);

  await context.setOffline(false);
  await expect.poll(() => notes(server)).toEqual(['No signal here']);
  await expect(page.getByText('Saved on this device.')).toBeHidden();
  await expect(page.getByRole('listitem')).toHaveCount(1);
});

test('stays signed in when the session runs out with no signal', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await logWalk(page, 'Earlier walk');
  await expect.poll(() => notes(server)).toEqual(['Earlier walk']);

  server.down = true;
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.endsWith('-auth-token'));
    if (!key) throw new Error('No saved session');
    const session = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...session, expires_at: 1 }));
  });
  await page.reload();
  await expect(page.getByRole('listitem')).toContainText('Earlier walk');
});

test('signs out and clears this device', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await logWalk(page, 'Private walk');
  await expect.poll(() => notes(server)).toEqual(['Private walk']);

  await page.getByRole('button', { name: 'Account' }).click();
  await expect(page.getByText('sam@example.com')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();

  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('Private walk');
  expect(notes(server)).toEqual(['Private walk']);
});

test('keeps a walk that has not uploaded when signing out', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  server.down = true;
  await logWalk(page, 'Not uploaded');
  await expect(page.getByText('Saved on this device.')).toBeVisible();
  await page.getByRole('button', { name: 'Account' }).click();
  await expect(page.getByText("1 walk hasn't uploaded yet")).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  server.down = false;
  await page.goto('about:blank');
  await openLink(page);
  await expect.poll(() => notes(server)).toEqual(['Not uploaded']);
});

test('keeps the start time in the account', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByRole('button', { name: 'Yesterday' }).click();
  await pickTime(page, '7:15 AM');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => [...server.rows.values()].map((row) => row.start_time)).toEqual(['07:15']);

  // Forget the walks on this device, so that they have to come from the account.
  await page.evaluate((id) => localStorage.removeItem(`pawprint.walks.${id}`), USER.id);
  await page.reload();
  await expect(page.getByRole('listitem')).toContainText('Yesterday, 7:15 AM');
});

test('keeps the place in the account', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await context.route('https://tiles.openfreemap.org/**', (route) => route.abort());
  await page.goto('/');
  await page.evaluate(() => {
    const place = { name: 'Creek Park', address: '1 River Road', id: 'p1', lat: 10.5, lng: 20.5 };
    const walk = { id: '22222222-2222-4222-8222-222222222222', createdAt: 1, date: '2026-06-16', minutes: 45, note: '', place };
    localStorage.setItem('pawprint.walks', JSON.stringify([walk]));
  });
  await page.goto('about:blank');
  await openLink(page);
  await expect.poll(() => [...server.rows.values()][0]).toMatchObject({
    place_name: 'Creek Park',
    place_address: '1 River Road',
    place_id: 'p1',
    place_lat: 10.5,
    place_lng: 20.5,
  });

  await page.evaluate((id) => localStorage.removeItem(`pawprint.walks.${id}`), USER.id);
  await page.reload();
  await page.getByRole('listitem').getByRole('button').click();
  await expect(page.getByText('1 River Road')).toBeVisible();
});

test('uploads an edit made while the walk was still uploading', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  await page.waitForLoadState('networkidle'); // the first sync has finished

  // Hold back the server's answer, as a slow connection would.
  let answer = () => {};
  server.reading = new Promise<void>((resolve) => (answer = resolve));
  await logWalk(page, 'First version');
  await expect.poll(() => notes(server)).toEqual(['First version']);
  await page.getByRole('listitem').getByRole('button').click();
  await page.getByLabel('Note (optional)').fill('Second version');
  await page.getByRole('button', { name: 'Save' }).click();
  answer();

  await expect.poll(() => notes(server)).toEqual(['Second version']);
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('listitem')).toContainText('Second version');
});

test('a guest can log walks without an account', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await continueAsGuest(page);
  await logWalk(page, 'Just trying it');
  await expect(page.getByRole('listitem')).toContainText('Just trying it');

  // A guest isn't asked to sign in again, and nothing leaves the device.
  await page.reload();
  await expect(page.getByRole('listitem')).toContainText('Just trying it');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByText('Your walks are only on this device')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeHidden();
  expect(notes(server)).toEqual([]);
});

test("a guest's walks move into their account when they sign in", async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await continueAsGuest(page);
  await logWalk(page, 'Logged as a guest');

  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('already on this device will be added to your account')).toBeVisible();
  await signIn(page, 'walk-the-dog');
  await expect(page.getByRole('heading', { name: 'Past walks' })).toBeVisible();
  await expect(page.getByRole('listitem')).toContainText('Logged as a guest');
  await expect.poll(() => notes(server)).toEqual(['Logged as a guest']);

  // Signing out ends at the sign-in screen, not back in guest mode.
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByText(USER.email)).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a guest can confirm a new account from the email', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await continueAsGuest(page);
  await logWalk(page, 'Before the account');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('textbox', { name: 'First name' }).fill('Alex');
  await page.getByLabel('Email').fill('new@example.com');
  await page.getByLabel('Password', { exact: true }).fill('long enough');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  // They can carry on as a guest until the email arrives.
  await page.getByRole('button', { name: 'Continue as a guest' }).click();
  await expect(page.getByRole('listitem')).toContainText('Before the account');
  await page.goto('about:blank');
  await openLink(page);
  await expect.poll(() => notes(server)).toEqual(['Before the account']);
});

test('a guest can go back from the sign-in screen', async ({ page, context }) => {
  await fakeSupabase(context);
  await continueAsGuest(page);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Create account' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Past walks' })).toBeVisible();
});

test('keeps dogs, and which walks they came on, in the account', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await continueAsGuest(page);
  await addDog(page, 'Biscuit'); // as a guest, so the dog has to move into the account too
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await signIn(page, 'walk-the-dog');
  await logWalk(page, 'With Biscuit');
  await expect.poll(() => dogsIn(server).map((dog) => dog.name)).toEqual(['Biscuit']);
  const [{ id }] = dogsIn(server);
  await expect.poll(() => [...server.rows.values()].map((row) => row.dog_ids)).toEqual([[id]]);

  // Signing out clears the dogs from this device. Signing in brings them back.
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('Biscuit');
  await signIn(page, 'walk-the-dog');
  await expect(page.locator('#walks')).toContainText('Biscuit');

  await page.getByRole('button', { name: 'Dogs', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Biscuit' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete dog' }).click();
  await expect.poll(() => server.dogs.get(id)?.gone).toBe(true);
});

test('says when a dog has not uploaded yet', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await openLink(page);
  server.down = true;
  await addDog(page, 'Biscuit');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByText("1 dog hasn't uploaded yet")).toBeVisible();
});

test('a new account starts by setting up a dog', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  server.dogs.clear();
  await page.goto('/');
  await signIn(page, 'walk-the-dog');
  await expect(page.getByRole('heading', { name: 'Set up your dog' })).toBeVisible();
  await expect(page.getByText('More than one dog? You can add others later.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back' })).toBeHidden();
  await page.getByLabel('Name', { exact: true }).fill('Biscuit');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('No walks logged yet')).toBeVisible();
  await expect.poll(() => dogsIn(server).map((dog) => dog.name)).toEqual(['Biscuit']);

  // It only asks once, and adding a dog later is the normal form.
  await page.reload();
  await expect(page.getByText('No walks logged yet')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole('heading', { name: 'Set up your dog' })).toBeHidden();
  await page.getByRole('button', { name: 'Dogs', exact: true }).click();
  await page.getByRole('button', { name: 'Add a dog' }).click();
  await expect(page.getByRole('heading', { name: 'Add a dog' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
});

test('someone setting up a dog can sign out', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  server.dogs.clear();
  await page.goto('/');
  await signIn(page, 'walk-the-dog');
  await expect(page.getByRole('heading', { name: 'Set up your dog' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.waitForTimeout(300);
  await signIn(page, 'walk-the-dog');
  await expect(page.getByRole('heading', { name: 'Set up your dog' })).toBeVisible();
});

test('does not ask for a dog that is still on its way from the account', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  let answer = () => {};
  server.reading = new Promise<void>((resolve) => (answer = resolve));
  await page.goto('/');
  await signIn(page, 'walk-the-dog');
  await expect(page.getByText('No walks logged yet')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole('heading', { name: 'Set up your dog' })).toBeHidden();
  answer();
});

test('shows the first name, and lets people add or change it', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  server.firstName = ''; // an account from before names were added
  await page.goto('/');
  await signIn(page, 'walk-the-dog');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Edit your profile' }).click();
  await page.locator('#screen-profile').getByLabel('First name').fill('Sam');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Sam' })).toBeVisible();
  await expect(page.getByText(USER.email)).toBeVisible();
  expect(server.firstName).toBe('Sam');

  await page.reload();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sam' })).toBeVisible();
  server.down = true;
  await page.getByRole('button', { name: 'Edit your profile' }).click();
  await page.locator('#screen-profile').getByLabel('First name').fill('Alex');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText("Couldn't connect.")).toBeVisible();
});

test('changes the walk reminder, on every device', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await page.goto('/');
  await signIn(page, 'walk-the-dog');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const isOn = page.getByRole('switch', { name: 'Walk reminder' });
  const times = page.getByRole('group', { name: 'Remind me at' });
  await expect(isOn).toHaveAttribute('aria-checked', 'true');
  await expect(times.getByRole('button', { name: '6 PM' })).toHaveAttribute('aria-pressed', 'true');
  await times.getByRole('button', { name: '12 PM' }).click();
  await expect.poll(() => server.settings).toMatchObject({ remind: true, remind_at: 12 });
  await isOn.click();
  await expect(times).toBeHidden();
  await expect.poll(() => server.settings).toMatchObject({ remind: false, remind_at: 12 });

  // Another device gets it when signing in there.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.evaluate(() => localStorage.clear());
  server.settings = { remind: true, remind_at: 20 };
  await signIn(page, 'walk-the-dog');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(isOn).toHaveAttribute('aria-checked', 'true');
  await expect(times.getByRole('button', { name: '8 PM' })).toHaveAttribute('aria-pressed', 'true');
});

test('keeps a reminder changed without a signal, and sends it later', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await page.goto('/');
  await signIn(page, 'walk-the-dog');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.waitForLoadState('networkidle');
  server.down = true;
  await page.getByRole('button', { name: '8 PM' }).click();
  await expect(page.getByRole('button', { name: '8 PM' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(300);
  server.down = false;
  await page.reload();
  await expect.poll(() => server.settings).toMatchObject({ remind: true, remind_at: 20 });
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByRole('button', { name: '8 PM' })).toHaveAttribute('aria-pressed', 'true');
});

test('a guest can turn the walk reminder off', async ({ page, context }) => {
  await fakeSupabase(context);
  await continueAsGuest(page);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'You’re a guest' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Places you’ve shared' })).toBeHidden();
  await page.getByRole('switch', { name: 'Walk reminder' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Walk reminder' })).toHaveAttribute('aria-checked', 'false');
});

test('lists the places this account shares', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await context.route('https://tiles.openfreemap.org/**', (route) => route.abort());
  await page.goto('/');
  await signIn(page, 'walk-the-dog');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByText('Nothing shared yet.')).toBeVisible();

  const place = (key: string, name: string) => ({
    place_key: key, name, address: '1 River Road', geo_id: key, lat: 10.5, lng: 20.5, kind: 'outdoors', off_leash: 'yes',
    off_leash_except: [], off_leash_times: '', fenced: null, swimming: null, water: null, shade: null, lights: null,
    dogs_allowed: null, note: '', photo_ids: [], share_asked: true, updated_at: '2026-06-01T00:00:00Z',
  });
  server.places.set('id:a', place('id:a', 'Creek Park'));
  server.places.set('id:b', place('id:b', 'Mill Lane'));
  server.shares.set('id:a', { place_key: 'id:a', with_name: false });
  server.shares.set('id:b', { place_key: 'id:b', with_name: true });
  await page.reload();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.locator('#shared-places').getByRole('button')).toHaveText([
    /Creek Park\s*Shared anonymously/,
    /Mill Lane\s*Shared as Sam/,
  ]);
  await page.locator('#shared-places').getByRole('button').first().click();
  await expect(page.getByRole('heading', { name: 'Creek Park' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByText(USER.email)).toBeVisible();
});

test('says the same about a forgotten password whether or not there is an account', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await page.goto('/');
  const messages: string[] = [];
  for (const [email, status] of [[USER.email, 200], ['nobody@example.com', 200], [USER.email, 429], ['nobody@example.com', 429]] as const) {
    server.emailStatus = status;
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Send link' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    messages.push((await page.locator('#sign-in').innerText()).replace(email, 'EMAIL'));
    await page.getByRole('button', { name: 'Back to sign in' }).click();
  }
  expect(messages[0]).toContain('If EMAIL has a Pawprint account');
  expect(new Set(messages).size).toBe(1);
});

test('leaving the new password screen signs out again', async ({ page, context }) => {
  await fakeSupabase(context);
  await openLink(page, 'recovery');
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('deletes the account, after asking for the password', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  server.photos.set(`${USER.id}/a.jpg`, Buffer.from('a'));
  server.placePhotos.set('b.jpg', Buffer.from('b'));
  await openLink(page);
  await logWalk(page, 'Private walk');
  await expect.poll(() => notes(server)).toEqual(['Private walk']);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Delete your account?' });
  const confirm = sheet.getByRole('button', { name: 'Delete my account' });

  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(sheet).toContainText('even if you shared it anonymously');
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await confirm.click();
  await expect(sheet.getByText('Enter your password.')).toBeVisible();
  await sheet.getByLabel('Your password').fill('not this one');
  await confirm.click();
  await expect(sheet.getByText('That password isn’t right.')).toBeVisible();
  expect(server.photos.size + server.placePhotos.size).toBe(2); // nothing has gone yet
  expect(notes(server)).toEqual(['Private walk']);

  // Something not uploaded yet goes too.
  await sheet.getByLabel('Your password').fill('walk-the-dog');
  await confirm.click();
  await expect(page.getByText('Account deleted')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect([server.deleted, server.photos.size, server.placePhotos.size, server.rows.size]).toEqual([true, 0, 0, 0]);
  const left = await page.evaluate(() => JSON.stringify(localStorage));
  expect(left).not.toContain('Private walk');
  expect(left).not.toContain(USER.id);
  await signIn(page, 'walk-the-dog');
  await expect(page.getByText("That email and password don't match")).toBeVisible();
});

test('says so if the account could not be deleted', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  server.photos.set(`${USER.id}/a.jpg`, Buffer.from('a'));
  server.stuckFiles = true;
  await openLink(page);
  await logWalk(page, 'Still here');
  await expect.poll(() => notes(server)).toEqual(['Still here']);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Delete my account' }).click();
  const sheet = page.getByRole('dialog', { name: 'Delete your account?' });
  for (const fails of ['files', 'signal']) {
    server.down = fails === 'signal';
    await sheet.getByLabel('Your password').fill('walk-the-dog');
    await sheet.getByRole('button', { name: 'Delete my account' }).click();
    await expect(sheet.getByText('Your account couldn’t be deleted.')).toBeVisible();
  }
  expect(server.deleted).toBe(false);
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Walks', exact: true }).click();
  await expect(page.locator('#walks')).toContainText('Still here');
});

test('links to the privacy page before signing up, and from Account', async ({ page, context }) => {
  await fakeSupabase(context);
  await page.goto('/');
  const link = page.locator('#sign-in').getByRole('link', { name: 'What Pawprint saves, and who can see it' });
  await expect(link).toBeHidden(); // signing in
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(link).toHaveAttribute('href', '/privacy.html');
  await page.getByRole('button', { name: 'Continue as a guest' }).click();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Send feedback' })).toHaveAttribute('href', /^mailto:/);
  await expect(page.getByRole('button', { name: 'Edit your profile' })).toBeHidden(); // guests have none
  const opened = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Privacy' }).click();
  await expect((await opened).getByRole('heading', { name: 'Your privacy', exact: true })).toBeVisible();
});
