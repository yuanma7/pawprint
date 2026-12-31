import { expect, type BrowserContext, type Page } from '@playwright/test';

export const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'sam@example.com', aud: 'authenticated' };
const HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': '*',
  'access-control-allow-headers':
    'authorization, apikey, content-type, prefer, range, x-client-info, x-supabase-api-version, accept-profile, content-profile, x-retry-count, x-upsert, cache-control',
};

type Row = {
  id: string;
  date: string;
  minutes: number;
  note: string;
  start_time: string | null;
  dog_ids: string[];
  photo_ids: string[];
  created_at: string;
};
type PlaceRow = { place_key: string; name: string; kind: string | null; note: string; photo_ids: string[] } & Record<string, unknown>;
type DogRow = { id: string; name: string; gone: boolean; photo_id: string | null };

// Deleted long ago. An account that has had a dog isn't new, so the app doesn't ask to set one up.
const OLD_DOG = { id: '99999999-9999-4999-8999-999999999999', name: 'Rex', breed: '', birthday: null, photo_id: null, gone: true, created_at: '2020-01-01T00:00:00Z' };

/** Stands in for Supabase, with its rows in memory. */
export async function fakeSupabase(context: BrowserContext) {
  const server = {
    rows: new Map<string, Row>(),
    dogs: new Map<string, DogRow>([[OLD_DOG.id, OLD_DOG]]), // empty it to be a new account
    photos: new Map<string, Buffer>(), // by path
    places: new Map<string, PlaceRow>(), // by key
    placePhotos: new Map<string, Buffer>(), // by path
    shares: new Map<string, { place_key: string; with_name: boolean }>(), // by place key
    sharedPlaces: 0, // by everyone
    councilPlaces: [] as object[],
    othersPlaces: [] as object[], // what others share, once there are 50
    notes: [] as { id: string; reported: boolean }[], // others', about any place
    reports: [] as object[],
    isAdmin: false,
    toReview: [] as { id: string; removed: boolean }[],
    photosDown: false,
    loseNextPhotoAnswer: false, // the photo arrives, but the app doesn't hear about it
    password: 'walk-the-dog', // for USER's account
    firstName: 'Sam', // of USER
    settings: {} as Record<string, unknown>, // of USER, such as when to be reminded
    emails: [] as string[], // what kind was sent, and to whom
    emailStatus: 200,
    deleted: false, // USER's account
    stuckFiles: false, // photos can't be removed
    down: false,
    reading: Promise.resolve(),
  };
  await context.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await context.route('https://api.geoapify.com/**', (route) => route.abort());
  await context.route('http://supabase.test/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const reply = (json: unknown, status = 200) => route.fulfill({ status, json, headers: HEADERS });

    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: HEADERS });
    if (server.down) return route.abort('internetdisconnected');
    const user = () => ({ ...USER, user_metadata: { ...server.settings, ...(server.firstName ? { first_name: server.firstName } : {}) } });
    const fail = (status: number, code: string) => reply({ code, error_code: code, message: code }, status);
    if (url.pathname === '/auth/v1/token') {
      const { email, password } = request.postDataJSON();
      const matches = email === USER.email && password === server.password && !server.deleted;
      return matches ? reply({ ...newSession(), user: user() }) : fail(400, 'invalid_credentials');
    }
    if (['/auth/v1/signup', '/auth/v1/recover', '/auth/v1/resend'].includes(url.pathname)) {
      // Only for an account that exists, as Supabase does.
      const isKnown = !url.pathname.endsWith('recover') || request.postDataJSON().email === USER.email;
      if (server.emailStatus !== 200 && isKnown) return fail(server.emailStatus, 'over_email_send_rate_limit');
      const { email, data } = request.postDataJSON();
      if (data) server.firstName = data.first_name;
      // Supabase answers like this when the email already has an account.
      if (url.pathname.endsWith('signup') && email === USER.email) return reply({ ...USER, identities: [] });
      server.emails.push(`${url.pathname.split('/').at(-1)} ${email}`);
      return reply(url.pathname.endsWith('signup') ? { id: 'new', email, identities: [{}] } : {});
    }
    if (url.pathname === '/auth/v1/user') {
      if (request.method() === 'PUT') {
        const { password, data } = request.postDataJSON();
        if (password) server.password = password;
        const { first_name: firstName = server.firstName, ...settings } = data ?? {};
        server.firstName = firstName;
        Object.assign(server.settings, settings);
      }
      return reply(user());
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: HEADERS });
    const [, bucket] = url.pathname.match(/^\/storage\/v1\/object\/(photos|place-photos)/) ?? [];
    if (bucket) {
      const photos = bucket === 'photos' ? server.photos : server.placePhotos;
      if (server.photosDown) return route.abort('internetdisconnected');
      if (request.method() === 'DELETE') {
        if (server.stuckFiles) return reply([]);
        for (const path of request.postDataJSON().prefixes as string[]) photos.delete(path);
        return reply([]);
      }
      const path = url.pathname.replace(`/storage/v1/object/${bucket}/`, '');
      if (request.method() === 'POST') {
        if (photos.has(path)) {
          return reply({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }, 400);
        }
        // The photo is one part of a form, from the JPEG's first bytes to its last.
        const body = request.postDataBuffer()!;
        const start = body.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
        photos.set(path, body.subarray(start, body.lastIndexOf(Buffer.from([0xff, 0xd9])) + 2));
        if (server.loseNextPhotoAnswer) {
          server.loseNextPhotoAnswer = false;
          return route.abort('connectionreset');
        }
        return reply({ Id: path, Key: `${bucket}/${path}` });
      }
      const photo = photos.get(path);
      if (!photo) return reply({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 400);
      return route.fulfill({ body: photo, contentType: 'image/jpeg', headers: HEADERS });
    }
    if (url.pathname === '/rest/v1/dogs') {
      if (request.method() === 'POST') {
        for (const row of request.postDataJSON() as DogRow[]) server.dogs.set(row.id, row);
        return reply([], 201);
      }
      return reply([...server.dogs.values()]);
    }
    if (url.pathname === '/rest/v1/places') {
      if (request.method() === 'POST') {
        for (const row of request.postDataJSON() as PlaceRow[]) server.places.set(row.place_key, row);
        return reply([], 201);
      }
      return reply([...server.places.values()]);
    }
    if (url.pathname === '/rest/v1/shares') {
      if (request.method() === 'POST') {
        for (const row of [request.postDataJSON()].flat()) {
          if (!server.places.get(row.place_key)?.geo_id) return fail(403, '42501');
          server.shares.set(row.place_key, row);
        }
        return reply([], 201);
      }
      if (request.method() === 'DELETE') {
        server.shares.delete((url.searchParams.get('place_key') ?? '').replace(/^eq\./, ''));
        return route.fulfill({ status: 204, headers: HEADERS });
      }
      return reply([...server.shares.values()]);
    }
    if (url.pathname === '/rest/v1/rpc/delete_my_account') {
      if (request.postDataJSON().password !== server.password) return reply({ status: 'wrong_password' });
      const files = [
        ...[...server.photos.keys()].map((path) => ({ bucket: 'photos', path })),
        ...[...server.placePhotos.keys()].map((path) => ({ bucket: 'place-photos', path })),
      ];
      if (files.length > 0) return reply({ status: 'files', files });
      server.deleted = true;
      for (const kept of [server.rows, server.dogs, server.places, server.shares]) kept.clear();
      return reply({ status: 'deleted' });
    }
    if (url.pathname === '/rest/v1/council_places') return reply(server.councilPlaces);
    if (url.pathname === '/rest/v1/rpc/shared_places') {
      const open = server.sharedPlaces >= 50;
      return reply({ count: server.sharedPlaces, open, places: open ? server.othersPlaces : [] });
    }
    if (url.pathname === '/rest/v1/rpc/place_notes') return reply(server.notes);
    if (url.pathname === '/rest/v1/rpc/report_note') {
      const report = request.postDataJSON();
      server.reports.push(report);
      server.notes = server.notes.map((note) => (note.id === report.note_id ? { ...note, reported: true } : note));
      return route.fulfill({ status: 204, headers: HEADERS });
    }
    if (url.pathname === '/rest/v1/rpc/is_admin') return reply(server.isAdmin);
    if (url.pathname === '/rest/v1/rpc/reported_notes') return server.isAdmin ? reply(server.toReview) : fail(400, 'P0001');
    if (url.pathname === '/rest/v1/rpc/review_note') {
      const { report_id: id, remove } = request.postDataJSON();
      server.toReview = remove
        ? server.toReview.map((note) => (note.id === id ? { ...note, removed: true } : note))
        : server.toReview.filter((note) => note.id !== id);
      return route.fulfill({ status: 204, headers: HEADERS });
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

export function newSession() {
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
export async function openLink(page: Page, type = 'signup') {
  const { user, ...session } = newSession();
  const details = Object.entries(session).map(([name, value]) => [name, String(value)]);
  await page.goto(`/#${new URLSearchParams([...details, ['type', type]])}`);
  if (type === 'signup') await expect(page.getByRole('button', { name: 'Log walk' })).toBeVisible();
}

/** Every dog in the account, without the one deleted long ago. */
export const dogsIn = (server: { dogs: Map<string, DogRow> }) =>
  [...server.dogs.values()].filter((dog) => dog.id !== OLD_DOG.id);

export async function signIn(page: Page, password: string) {
  await page.getByLabel('Email').fill(USER.email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

export async function logWalk(page: Page, note: string) {
  await page.getByRole('button', { name: 'Log walk' }).click();
  await page.getByLabel('Note (optional)').fill(note);
  await page.getByRole('button', { name: 'Save' }).click();
}

export const notes = (server: { rows: Map<string, Row> }) => [...server.rows.values()].map((row) => row.note);

export async function continueAsGuest(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue as a guest' }).click();
  await expect(page.getByText('No walks logged yet')).toBeVisible();
}
