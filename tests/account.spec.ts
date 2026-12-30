import { test, expect, type BrowserContext, type Page } from '@playwright/test';

const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'sam@example.com', aud: 'authenticated' };
const HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': '*',
  'access-control-allow-headers':
    'authorization, apikey, content-type, prefer, range, x-client-info, x-supabase-api-version, accept-profile, content-profile, x-retry-count',
};

type Row = { id: string; date: string; minutes: number; note: string; start_time: string | null; created_at: string };

/** Stands in for Supabase, with its rows in memory. */
async function fakeSupabase(context: BrowserContext) {
  const server = { rows: new Map<string, Row>(), emails: [] as string[], down: false, otpStatus: 200, reading: Promise.resolve() };
  await context.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await context.route('http://supabase.test/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const reply = (json: unknown, status = 200) => route.fulfill({ status, json, headers: HEADERS });

    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: HEADERS });
    if (server.down) return route.abort('internetdisconnected');
    if (url.pathname === '/auth/v1/otp') {
      server.emails.push(request.postDataJSON().email);
      return reply(server.otpStatus === 200 ? {} : { message: 'rate limit' }, server.otpStatus);
    }
    if (url.pathname === '/auth/v1/user') return reply(USER);
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: HEADERS });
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

/** Opens the app the way the link in the email does. */
async function openLink(page: Page) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: USER.id, exp: expires })}.c2ln`;
  await page.goto(
    `/#access_token=${token}&expires_at=${expires}&expires_in=3600&refresh_token=refresh&token_type=bearer&type=magiclink`,
  );
  await expect(page.getByRole('button', { name: 'Log walk' })).toBeVisible();
}

async function logWalk(page: Page, note: string) {
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByLabel('Note (optional)').fill(note);
  await page.getByRole('button', { name: 'Save' }).click();
}

const notes = (server: { rows: Map<string, Row> }) => [...server.rows.values()].map((row) => row.note);

test('sends a sign-in link', async ({ page, context }) => {
  const server = await fakeSupabase(context);
  await page.goto('/');
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await expect(page.getByText('Enter your email address')).toBeVisible();

  await page.getByLabel('Email').fill('sam@example.com');
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText('sam@example.com')).toBeVisible();
  expect(server.emails).toEqual(['sam@example.com']);

  server.otpStatus = 429;
  await page.getByRole('button', { name: 'Send again' }).click();
  await expect(page.getByText('Too many links requested')).toBeVisible();
  await page.getByRole('button', { name: 'Use a different email' }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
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
  await page.getByLabel('Start time').fill('07:15');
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
