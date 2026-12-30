-- What each person knows about a place they walk at. An empty answer means "Not sure yet", never "No".
-- Walks aren't changed: a walk belongs to a place when both have the same place_key.
create table public.places (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  place_key text not null check (char_length(place_key) between 1 and 400),
  name text not null check (char_length(name) between 1 and 200),
  address text check (char_length(address) <= 400),
  geo_id text, -- Geoapify's id, empty when the name was typed in
  lat double precision,
  lng double precision,
  kind text check (kind in ('outdoors', 'venue')),
  off_leash text check (off_leash in ('yes', 'sometimes', 'no')),
  off_leash_except text[] not null default '{}' check (off_leash_except <@ array['sport', 'times', 'seasons']),
  off_leash_times text not null default '' check (char_length(off_leash_times) <= 120),
  fenced text check (fenced in ('yes', 'partly', 'no')),
  swimming text check (swimming in ('yes', 'no')),
  water text check (water in ('yes', 'no')),
  shade text check (shade in ('lots', 'some', 'none')),
  lights text check (lights in ('yes', 'no')),
  dogs_allowed text check (dogs_allowed in ('inside', 'outside', 'no')),
  note text not null default '' check (char_length(note) <= 160),
  photo_ids uuid[] not null default '{}' check (cardinality(photo_ids) <= 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, place_key)
);

-- Each person can only see and change their own.
alter table public.places enable row level security;

create policy "Read own places" on public.places
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "Add own places" on public.places
  for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "Update own places" on public.places
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- No delete: clearing the answers is an update.
revoke all on public.places from anon, authenticated;
grant select, insert, update on public.places to authenticated;

-- Photos of places are kept apart from photos of walks and dogs, whose addresses contain the account id.
-- These may be shared one day, so their address is only a random name. Storage records who added each one.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('place-photos', 'place-photos', false, 5242880, array['image/jpeg']);

create policy "Read own place photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'place-photos' and owner_id = (select auth.uid())::text);

create policy "Add own place photos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'place-photos'
    and owner_id = (select auth.uid())::text
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
  );

create policy "Delete own place photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'place-photos' and owner_id = (select auth.uid())::text);
