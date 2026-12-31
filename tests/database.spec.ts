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
  create table auth.users (id uuid primary key, encrypted_password text);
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
  grant usage on schema auth, public, storage to anon, authenticated;
  grant all on storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  insert into auth.users values
    ('${SAM}', extensions.crypt('sam-password', extensions.gen_salt('bf', 4))),
    ('${ALEX}', extensions.crypt('alex-password', extensions.gen_salt('bf', 4)));
`;

let db: PGlite;

test.beforeEach(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE);
  for (const file of readdirSync(FOLDER).sort()) await db.exec(readFileSync(`${FOLDER}/${file}`, 'utf8'));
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
    for (const row of rows) expect(String(row.source_url)).toMatch(/^https:\/\/[\w./?=-]+\.vic\.gov\.au\//);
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
