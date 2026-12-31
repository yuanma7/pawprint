-- Lets people share what they know about a place. Walks, dogs and walk photos are never shared.

alter table public.places
  -- The app asks once per place whether to share it.
  add column share_asked boolean not null default false,
  -- Whether there is anything to share. The database works this out itself.
  add column has_details boolean not null generated always as (
    coalesce(off_leash, fenced, swimming, water, shade, lights, dogs_allowed) is not null
    or note <> ''
    or cardinality(photo_ids) > 0
  ) stored;

-- One row for each place that someone shares. It records the account behind every share, even an
-- anonymous one, but nobody else can read it. A later function will show the details without it.
create table public.shares (
  user_id uuid not null default auth.uid(),
  place_key text not null,
  with_name boolean not null default false, -- show their first name, or share anonymously
  created_at timestamptz not null default now(),
  primary key (user_id, place_key),
  foreign key (user_id, place_key) references public.places (user_id, place_key) on delete cascade
);

alter table public.shares enable row level security;

create policy "Read own shares" on public.shares
  for select to authenticated using ((select auth.uid()) = user_id);

-- Only people with an account, and only a real place of their own that they have described.
-- A typed-in place, such as "Home", has no geo_id.
create policy "Share own places" on public.shares
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and not coalesce((select auth.jwt() ->> 'is_anonymous')::boolean, false)
    and exists (
      select 1 from public.places
      where places.user_id = shares.user_id
        and places.place_key = shares.place_key
        and places.geo_id is not null
        and places.lat is not null
        and places.lng is not null
        and places.has_details
    )
  );

create policy "Change own shares" on public.shares
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.places
      where places.user_id = shares.user_id
        and places.place_key = shares.place_key
        and places.geo_id is not null
        and places.lat is not null
        and places.lng is not null
        and places.has_details
    )
  );

create policy "Stop sharing own places" on public.shares
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.shares from anon, authenticated;
grant select, insert, update, delete on public.shares to authenticated;

-- Clearing a place's details stops sharing it, so that details added later aren't shared by surprise.
create function public.stop_sharing_empty_place() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.shares where user_id = new.user_id and place_key = new.place_key;
  return null;
end;
$$;

create trigger stop_sharing_empty_place
  after update on public.places
  for each row when (not new.has_details)
  execute function public.stop_sharing_empty_place();

-- How many different places everyone has shared. It can see every row, so it returns only the number.
-- The map can know one place under two ids, so the same name within about 300 m counts once.
create function public.shared_place_count() returns integer
language sql stable security definer set search_path = '' as $$
  with shared as (
    select distinct on (places.geo_id)
      places.geo_id, lower(btrim(places.name)) as name, places.lat, places.lng
    from public.shares
    join public.places using (user_id, place_key)
    where places.has_details and places.geo_id is not null
    order by places.geo_id, places.created_at
  )
  select count(*)::integer
  from shared
  where not exists (
    select 1 from shared as twin
    where twin.geo_id < shared.geo_id
      and twin.name = shared.name
      and abs(twin.lat - shared.lat) < 0.003
      and abs(twin.lng - shared.lng) < 0.003
  );
$$;

revoke execute on function public.shared_place_count() from public;
grant execute on function public.shared_place_count() to anon, authenticated;
