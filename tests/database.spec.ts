// Runs every file in supabase/migrations on a throwaway database, then tries to break the privacy rules.
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { test, expect } from '@playwright/test';

const FOLDER = 'supabase/migrations';
const SAM = '11111111-1111-4111-8111-111111111111';
const ALEX = '22222222-2222-4222-8222-222222222222';

// The parts of Supabase that the migrations rely on.
const SUPABASE = `
  create role anon; create role authenticated;
  create schema auth; create schema storage; create schema extensions;
  create extension pgcrypto with schema extensions;
  create table auth.users (id uuid primary key, encrypted_password text, raw_user_meta_data jsonb default '{"first_name": "Sam"}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('test.jwt', true), ''), '{}')::jsonb $$;
  create table storage.buckets (
    id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, unique (bucket_id, name));
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  grant usage on schema auth, public, storage to anon, authenticated;
  grant all on storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  insert into auth.users (id, encrypted_password) values
    ('${SAM}', extensions.crypt('sam-password', extensions.gen_salt('bf', 4))),
    ('${ALEX}', extensions.crypt('alex-password', extensions.gen_salt('bf', 4)));
`;

async function build(): Promise<PGlite> {
  const fresh = new PGlite({ extensions: { pgcrypto } });
  await fresh.exec(SUPABASE);
  for (const file of readdirSync(FOLDER).sort()) await fresh.exec(readFileSync(`${FOLDER}/${file}`, 'utf8'));
  return fresh;
}

// Running every file is slow, so that happens once. Each test then gets a copy of its own to change.
let original: Promise<PGlite> | undefined;
let db: PGlite;

test.beforeEach(async () => {
  original ??= build();
  db = (await (await original).clone()) as PGlite;
});
test.afterEach(() => db.close());

/** Runs a query as someone, or as a visitor without an account. */
async function as(user: string | null, query: string, token: object = {}) {
  await db.exec(`reset role; set test.uid = '${user ?? ''}'; set test.jwt = '${JSON.stringify(token)}';`);
  await db.exec(`set role ${user ? 'authenticated' : 'anon'}`);
  return (await db.query<Record<string, unknown>>(query)).rows;
}

type Place = { key?: string; geo?: string | null; name?: string; lat?: number; note?: string };

const addPlace = (user: string, { key = 'id:p1', geo = 'p1', name = 'Creek Park', lat = 10, note = 'Muddy' }: Place = {}) =>
  as(user, `insert into places (place_key, geo_id, name, lat, lng, kind, note)
    values ('${key}', ${geo === null ? 'null' : `'${geo}'`}, '${name}', ${geo === null ? 'null' : lat}, ${geo === null ? 'null' : 20}, 'outdoors', '${note}')`);
const share = (user: string | null, key = 'id:p1', token = {}) =>
  as(user, `insert into shares (place_key, with_name) values ('${key}', false)
    on conflict (user_id, place_key) do update set place_key = excluded.place_key, with_name = excluded.with_name`, token);
const count = async (user: string | null = null) => (await as(user, 'select shared_place_count() as n'))[0].n;

test('keeps places private to each person', async () => {
  await addPlace(SAM);
  expect(await as(ALEX, 'select * from places')).toEqual([]);
  await as(ALEX, "update places set note = 'mine now'");
  expect(await as(SAM, 'select note from places')).toEqual([{ note: 'Muddy' }]);
  await expect(as(null, 'select * from places')).rejects.toThrow('permission denied');
  await expect(as(ALEX, `insert into places (user_id, place_key, name) values ('${SAM}', 'x', 'x')`)).rejects.toThrow('row-level security');
});

test('only lets signed-in people share, and only a place of their own', async () => {
  await addPlace(SAM);
  await expect(share(null)).rejects.toThrow('permission denied');
  await expect(share(SAM, 'id:p1', { is_anonymous: true })).rejects.toThrow('row-level security');
  await expect(share(ALEX)).rejects.toThrow('row-level security');
  await expect(as(ALEX, `insert into shares (user_id, place_key) values ('${SAM}', 'id:p1')`)).rejects.toThrow('row-level security');
  await share(SAM);
  await share(SAM); // again, such as to change the name shown
  // The account behind an anonymous share is stored.
  await db.exec('reset role');
  expect((await db.query('select user_id, with_name from shares')).rows).toEqual([{ user_id: SAM, with_name: false }]);
});

test('never shows who shared something to other people', async () => {
  await addPlace(SAM);
  await share(SAM);
  expect(await as(ALEX, 'select * from shares')).toEqual([]);
  await expect(as(null, 'select * from shares')).rejects.toThrow('permission denied');
  await as(ALEX, 'delete from shares');
  await as(ALEX, 'update shares set with_name = true');
  expect(await as(SAM, 'select with_name from shares')).toEqual([{ with_name: false }]);
  await as(SAM, 'delete from shares');
  expect(await as(SAM, 'select * from shares')).toEqual([]);
});

test('refuses to share a typed-in place, or one with nothing to say', async () => {
  await addPlace(SAM, { key: 'name:home', geo: null, name: 'Home' });
  await expect(share(SAM, 'name:home')).rejects.toThrow('row-level security');
  await addPlace(SAM, { note: '' });
  await expect(share(SAM)).rejects.toThrow('row-level security');
});

test('stops sharing a place when its details are cleared', async () => {
  await addPlace(SAM);
  await share(SAM);
  await as(SAM, "update places set note = 'Dry now'");
  expect(await as(SAM, 'select place_key from shares')).toHaveLength(1);
  await as(SAM, "update places set note = ''");
  expect(await as(SAM, 'select place_key from shares')).toEqual([]);
});

test('counts different places, and tells everyone only the number', async () => {
  expect(await count()).toBe(0);
  await addPlace(SAM);
  expect(await count()).toBe(0); // not shared yet
  await share(SAM);
  await addPlace(ALEX);
  await share(ALEX); // the same place
  expect(await count()).toBe(1);
  await addPlace(ALEX, { key: 'id:p2', geo: 'p2', name: 'creek park ', lat: 10.0005 });
  await share(ALEX, 'id:p2'); // the same place again, under another id
  expect(await count()).toBe(1);
  await addPlace(ALEX, { key: 'id:p3', geo: 'p3', lat: 12 });
  await share(ALEX, 'id:p3'); // the same name, far away
  expect(await count()).toBe(2);
  expect(await count(SAM)).toBe(2);
});

test('lets everyone read council places, and nobody change them', async () => {
  for (const user of [null, SAM]) {
    const rows = await as(user, 'select * from council_places');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const isVenue = row.kind === 'venue';
      // Parks are only from councils. A café or pub says where it is from, and when that was checked.
      expect(String(row.source_url), String(row.name)).toMatch(isVenue ? /^https:\/\// : /^https:\/\/[\w./?=-]+\.vic\.gov\.au\//);
      if (isVenue) expect(row, String(row.name)).toMatchObject({ off_leash: null, checked_on: expect.any(Date) });
      else expect(row.dogs_allowed, String(row.name)).toBeNull();
    }
    // None is there twice, under another id.
    const near = (a: (typeof rows)[0], b: (typeof rows)[0]) =>
      a !== b && a.name === b.name && Math.abs(Number(a.lat) - Number(b.lat)) < 0.003 && Math.abs(Number(a.lng) - Number(b.lng)) < 0.003;
    expect(rows.filter((row) => rows.some((other) => near(row, other))).map((row) => row.name)).toEqual([]);
    await expect(as(user, "update council_places set off_leash = 'yes'")).rejects.toThrow('permission denied');
    await expect(as(user, 'delete from council_places')).rejects.toThrow('permission denied');
    await expect(as(user, "insert into council_places (geo_id, name) values ('x', 'x')")).rejects.toThrow('permission denied');
  }
  // They aren't shared by anyone, so they don't count.
  expect(await count()).toBe(0);
});

test('deletes an account and everything in it, with the right password', async () => {
  const remove = async (user: string | null, password: string) =>
    (await as(user, `select delete_my_account('${password}') as answer`))[0].answer;
  for (const user of [SAM, ALEX]) {
    await addPlace(user);
    await share(user);
    await as(user, "insert into dogs (id, name) values (gen_random_uuid(), 'Biscuit')");
    await as(user, "insert into walks (id, date, minutes, note) values (gen_random_uuid(), '2026-06-17', 30, '')");
    await as(user, `insert into storage.objects (bucket_id, name, owner_id) values
      ('photos', '${user}/a.jpg', '${user}'),
      ('place-photos', '${user}.jpg', '${user}')`);
  }
  await expect(remove(null, 'sam-password')).rejects.toThrow('permission denied');
  expect(await remove(SAM, 'alex-password')).toEqual({ status: 'wrong_password' });

  // It stops while any files are left, and lists only their own.
  expect(await remove(SAM, 'sam-password')).toEqual({
    status: 'files',
    files: [{ bucket: 'photos', path: `${SAM}/a.jpg` }, { bucket: 'place-photos', path: `${SAM}.jpg` }],
  });
  await as(SAM, 'delete from storage.objects');
  expect(await remove(SAM, 'sam-password')).toEqual({ status: 'deleted' });

  await db.exec('reset role');
  for (const table of ['dogs', 'walks', 'places', 'shares']) {
    expect((await db.query(`select user_id from ${table}`)).rows, table).toEqual([{ user_id: ALEX }]);
  }
  expect((await db.query('select id from auth.users')).rows).toEqual([{ id: ALEX }]);
  expect((await db.query('select owner_id from storage.objects')).rows).toHaveLength(2);
});

// ---------- What other people see ----------

const PAT = '33333333-3333-4333-8333-333333333333';
type Notes = { id: string; text: string; name: string | null; day: string; photos: string[]; reported: boolean }[];
type Shared = { count: number; open: boolean; places: { geo_id: string; people: number; answers: Record<string, object> }[] };

const shared = async (user: string | null) => (await as(user, 'select shared_places() as s'))[0].s as Shared;
const notesAt = async (user: string | null, geo = 'p1') => (await as(user, `select place_notes('${geo}') as n`))[0].n as Notes;
const answerWith = (user: string, sets: string, key = 'id:p1') => as(user, `update places set ${sets} where place_key = '${key}'`);
const report = async (user: string | null, why = 'rude') => as(user, `select report_note('${(await notesAt(SAM === user ? ALEX : user))[0].id}', '${why}')`);

test('shows a shared place to everyone else right away', async () => {
  await addPlace(SAM);
  expect((await shared(ALEX)).places).toEqual([]); // private so far
  await share(SAM);
  expect((await shared(ALEX)).places).toHaveLength(1);
  expect((await shared(null)).places).toHaveLength(1); // guests too
  expect((await shared(SAM)).places).toEqual([]); // the app has their own already
});

test('counts people, not edits, and only what is shared', async () => {
  await db.exec(`insert into auth.users (id) values ('${PAT}')`);
  for (const [user, off, geo] of [[SAM, 'yes', 'p1'], [ALEX, 'sometimes', 'p1'], [PAT, 'yes', 'p2']] as const) {
    await addPlace(user, { key: `id:${geo}`, geo });
    await answerWith(user, `off_leash = '${off}'`, `id:${geo}`);
  }
  expect((await shared(null)).places).toEqual([]);
  await share(SAM);
  await share(ALEX);
  await share(PAT, 'id:p2'); // the same place under another id
  await answerWith(SAM, "off_leash = 'no', off_leash_except = '{}'");
  await answerWith(SAM, "off_leash = 'yes'");
  await share(SAM); // again
  const { places } = await shared(null);
  expect(places).toHaveLength(1);
  expect(places[0]).toMatchObject({ geo_id: 'p1', people: 3, answers: { offLeash: { yes: 2, sometimes: 1 }, fenced: {} } });
  expect((await shared(ALEX)).places[0]).toMatchObject({ people: 2, answers: { offLeash: { yes: 2 } } }); // without their own

  // One person sharing it under both ids still counts once.
  await addPlace(SAM, { key: 'id:p2', geo: 'p2' });
  await share(SAM, 'id:p2');
  expect((await shared(null)).places[0].people).toBe(3);
  expect(await notesAt(null, 'p2')).toHaveLength(3);
});

test('shows notes without the account behind them, and a name only if they chose to', async () => {
  await addPlace(SAM);
  await answerWith(SAM, "off_leash = 'sometimes', off_leash_times = 'Training on Tuesday', photo_ids = '{44444444-4444-4444-8444-444444444444}'");
  expect(await notesAt(ALEX)).toEqual([]); // private so far
  await share(SAM);
  const [note] = await notesAt(ALEX);
  expect(Object.keys(note).sort()).toEqual(['day', 'id', 'name', 'photos', 'reported', 'text']);
  expect(note).toMatchObject({ text: 'Training on Tuesday\nMuddy', name: null, reported: false });
  expect(note.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  for (const user of [null, ALEX]) {
    expect(JSON.stringify([await shared(user), await notesAt(user)])).not.toContain(SAM);
  }
  expect(await notesAt(SAM)).toEqual([]); // the app has their own already

  // Switching to a name changes the same review.
  await as(SAM, "update shares set with_name = true where place_key = 'id:p1'");
  expect(await notesAt(ALEX)).toMatchObject([{ id: note.id, name: 'Sam' }]);
  await as(SAM, 'delete from shares');
  expect(await notesAt(ALEX)).toEqual([]);
});

test('keeps the private tables out of reach', async () => {
  for (const user of [null, SAM]) {
    for (const table of ['reviews', 'reports', 'removals', 'admins', 'opening']) {
      await expect(as(user, `select * from private.${table}`)).rejects.toThrow('permission denied');
    }
    await expect(as(user, `insert into private.admins values ('${SAM}')`)).rejects.toThrow('permission denied');
  }
  for (const query of ['is_admin()', 'reported_notes()', 'review_note(gen_random_uuid(), true)', "report_note(gen_random_uuid(), 'rude')"]) {
    await expect(as(null, `select ${query}`)).rejects.toThrow('permission denied');
  }
  await expect(as(SAM, 'select reported_notes()')).rejects.toThrow('Only for admins');
  await expect(as(SAM, 'select review_note(gen_random_uuid(), true)')).rejects.toThrow('Only for admins');
});

test('only shows photos of shared places, and never those of walks', async () => {
  const id = '44444444-4444-4444-8444-444444444444';
  const files = async (user: string | null) => (await as(user, 'select bucket_id, name from storage.objects')).map((row) => row.bucket_id);
  await as(SAM, `insert into storage.objects (bucket_id, name, owner_id) values
    ('place-photos', '${id}.jpg', '${SAM}'), ('photos', '${SAM}/${id}.jpg', '${SAM}')`);
  await addPlace(SAM);
  await answerWith(SAM, `photo_ids = '{${id}}'`);
  expect(await files(ALEX)).toEqual([]);
  await share(SAM);
  expect(await files(ALEX)).toEqual(['place-photos']);
  expect(await files(null)).toEqual(['place-photos']);
  await as(ALEX, 'delete from storage.objects');
  expect(await files(SAM)).toHaveLength(2);
  await as(SAM, 'delete from shares');
  expect(await files(ALEX)).toEqual([]);
});

test('reports a note, and lets only an admin remove it', async () => {
  await db.exec(`insert into auth.users (id) values ('${PAT}'); insert into private.admins values ('${PAT}')`);
  await addPlace(SAM);
  await share(SAM);
  const [{ id }] = await notesAt(ALEX);
  await expect(as(SAM, `select report_note('${id}', 'rude')`)).rejects.toThrow('your own note');
  await expect(as(ALEX, `select report_note('${id}', 'rude')`, { is_anonymous: true })).rejects.toThrow('with an account');
  await expect(report(ALEX, 'boring')).rejects.toThrow('check constraint');
  await report(ALEX, 'rude');
  await report(ALEX, 'spam'); // changed their mind: still one report
  expect(await notesAt(ALEX)).toMatchObject([{ reported: true }]);
  expect(await notesAt(null)).toMatchObject([{ reported: false }]);

  await answerWith(SAM, "note = 'All nice now'"); // hiding what was reported
  const list = async () => (await as(PAT, 'select reported_notes() as r'))[0].r as { id: string }[];
  const [reported] = await list();
  expect(reported).toMatchObject({ place: 'Creek Park', text: 'All nice now', reported_text: 'Muddy', reasons: { spam: 1 }, removed: false });
  expect(JSON.stringify(reported)).not.toMatch(new RegExp(`${SAM}|${ALEX}`));

  await as(PAT, `select review_note('${reported.id}', true)`);
  expect(await notesAt(ALEX)).toEqual([]);
  expect((await shared(ALEX)).places).toEqual([]);
  expect(await as(SAM, 'select note from places')).toEqual([{ note: 'All nice now' }]); // their own copy stays
  await as(SAM, 'delete from shares');
  await share(SAM); // sharing it again doesn't bring it back
  expect(await notesAt(ALEX)).toEqual([]);

  expect(await list()).toMatchObject([{ removed: true }]);
  await as(PAT, `select review_note('${reported.id}', false)`);
  expect(await notesAt(ALEX)).toMatchObject([{ text: 'All nice now', reported: false }]);
  expect(await list()).toEqual([]);
});

test('deleting an account also removes what it shared from everyone', async () => {
  await addPlace(SAM);
  await share(SAM);
  await report(ALEX);
  await as(SAM, "select delete_my_account('sam-password')");
  expect(await notesAt(ALEX)).toEqual([]);
  await db.exec('reset role');
  expect((await db.query('select * from private.reports')).rows).toEqual([]);
});
