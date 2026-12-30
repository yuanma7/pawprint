import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { addDog, pickTime } from './helpers';

const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'sam@example.com', aud: 'authenticated' };
const HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': '*',
  'access-control-allow-headers':
    'authorization, apikey, content-type, prefer, range, x-client-info, x-supabase-api-version, accept-profile, content-profile, x-retry-count',
};

type Row = {
  id: string;
  date: string;
  minutes: number;
  note: string;
  start_time: string | null;
  dog_ids: string[];
  created_at: string;
};
type DogRow = { id: string; name: string; gone: boolean };

/** Stands in for Supabase, with its rows in memory. */
async function fakeSupabase(context: BrowserContext) {
  const server = {
    rows: new Map<string, Row>(),
    dogs: new Map<string, DogRow>(),
    password: 'walk-the-dog', // for USER's account
    emails: [] as string[], // what kind was sent, and to whom
    emailStatus: 200,
    down: false,
    reading: Promise.resolve(),
  };
  await context.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await context.route('http://supabase.test/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const reply = (json: unknown, status = 200) => route.fulfill({ status, json, headers: HEADERS });

    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: HEADERS });
    if (server.down) return route.abort('internetdisconnected');
    const fail = (status: number, code: string) => reply({ code, error_code: code, message: code }, status);
    if (url.pathname === '/auth/v1/token') {
      const { email, password } = request.postDataJSON();
      const matches = email === USER.email && password === server.password;
      return matches ? reply(newSession()) : fail(400, 'invalid_credentials');
    }
    if (['/auth/v1/signup', '/auth/v1/recover', '/auth/v1/resend'].includes(url.pathname)) {
      if (server.emailStatus !== 200) return fail(server.emailStatus, 'over_email_send_rate_limit');
      const { email } = request.postDataJSON();
      // Supabase answers like this when the email already has an account.
      if (url.pathname.endsWith('signup') && email === USER.email) return reply({ ...USER, identities: [] });
      server.emails.push(`${url.pathname.split('/').at(-1)} ${email}`);
      return reply(url.pathname.endsWith('signup') ? { id: 'new', email, identities: [{}] } : {});
    }
    if (url.pathname === '/auth/v1/user') {
      if (request.method() === 'PUT') server.password = request.postDataJSON().password;
      return reply(USER);
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: HEADERS });
    if (url.pathname === '/rest/v1/dogs') {
      if (request.method() === 'POST') {
        for (const row of request.postDataJSON() as DogRow[]) server.dogs.set(row.id, row);
        return reply([], 201);
      }
      return reply([...server.dogs.values()]);
    }
    if (url.pathname === '/rest/v1/walks') {
      if (request.method() === 'POST') {
        for (const row of request.postDataJSON() as Row[]) server.rows.set(row.id, row);
        return reply([], 201);
      }
      if (request.method() === 'DELETE') {
        const ids = (url.searchParams.get('id') ?? '').replace(/^in\.\(|\)$/g, '').split(',');
        ids.forEach((id) => server.rows.delete(id.replaceAll('"', '')));
        return route.fulfill({ status: 204, headers: HEADERS });
      }
      const from = Number(url.searchParams.get('offset') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? 1000);
      await server.reading;
      // Postgres sends times back with seconds.
      const rows = [...server.rows.values()].map((row) => ({
        ...row,
        start_time: row.start_time && `${row.start_time}:00`,
      }));
      return reply(rows.slice(from, from + limit));
    }
    return reply({ message: `Unexpected ${url.pathname}` }, 404);
  });
  return server;
}

function newSession() {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: USER.id, exp: expires })}.c2ln`;
  return {
    access_token: token,
    refresh_token: 'refresh',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: expires,
    user: USER,
  };
}

/** Opens the app the way a link in an email does. */
async function openLink(page: Page, type = 'signup') {
  const { user, ...session } = newSession();
  const details = Object.entries(session).map(([name, value]) => [name, String(value)]);
  await page.goto(`/#${new URLSearchParams([...details, ['type', type]])}`);
  if (type === 'signup') await expect(page.getByRole('button', { name: 'Log walk' })).toBeVisible();
}

async function signIn(page: Page, password: string) {
  await page.getByLabel('Email').fill(USER.email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function logWalk(page: Page, note: string) {
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByLabel('Note (optional)').fill(note);
  await page.getByRole('button', { name: 'Save' }).click();
}

const notes = (server: { rows: Map<string, Row> }) => [...server.rows.values()].map((row) => row.note);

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
  await page.getByLabel('Password').fill('typed early');
  await page.waitForTimeout(500);
  await expect(page.getByRole('heading', { name: 'Create account' })).toBeVisible();
  await expect(page.getByLabel('Password')).toHaveValue('typed early');
});

test('creates an account and asks to confirm the email', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await page.goto('/');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Email').fill('new@example.com');
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use at least 8 characters')).toBeVisible();
  expect(server.emails).toEqual([]);

  await page.getByLabel('Password').fill('long enough');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText('new@example.com')).toBeVisible();
  expect(server.emails).toEqual(['signup new@example.com']);

  server.emailStatus = 429;
  await page.getByRole('button', { name: 'Send again' }).click();
  await expect(page.getByText('Too many emails requested')).toBeVisible();
});

test('points people who already have an account to sign in', async ({ page, context }) => {
  await fakeSupabase(context);
  await page.goto('/');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Email').fill(USER.email);
  await page.getByLabel('Password').fill('long enough');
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

  await page.goto('about:blank');
  await openLink(page, 'recovery');
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await page.getByLabel('New password', { exact: true }).fill('a better one');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('Password saved')).toBeVisible();
  expect(server.password).toBe('a better one');

  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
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

async function continueAsGuest(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue as a guest' }).click();
  await expect(page.getByText('No walks logged yet')).toBeVisible();
}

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
  await page.getByLabel('Email').fill('new@example.com');
  await page.getByLabel('Password').fill('long enough');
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
  await expect.poll(() => [...server.dogs.values()].map((dog) => dog.name)).toEqual(['Biscuit']);
  const [id] = server.dogs.keys();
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
