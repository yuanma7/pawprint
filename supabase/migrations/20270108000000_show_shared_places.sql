-- Shows people what others shared about a place, lets them report a note, and lets an admin review reports.
-- Nothing here ever returns which account wrote something.

-- A random name for each share, so that a note can be reported without saying whose it is.
alter table public.shares add column id uuid not null default gen_random_uuid() unique;

-- The app can't reach anything in this schema: only the functions below can.
create schema private;
revoke all on schema private from public, anon, authenticated;

create table private.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

-- These belong to the place and not the share, so that sharing it again doesn't get around them.
create table private.reports (
  id uuid primary key default gen_random_uuid(),
  writer uuid not null,
  place_key text not null,
  reporter uuid references auth.users (id) on delete set null,
  reason text not null check (reason in ('wrong', 'rude', 'private', 'spam')),
  note text not null, -- as it was when it was reported
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique (reporter, writer, place_key),
  foreign key (writer, place_key) references public.places (user_id, place_key) on delete cascade
);

create table private.removals (
  writer uuid not null,
  place_key text not null,
  removed_at timestamptz not null default now(),
  primary key (writer, place_key),
  foreign key (writer, place_key) references public.places (user_id, place_key) on delete cascade
);

-- ---------- Nearby opens at 50 shared places, and then stays open ----------

create table private.opening (opened_at timestamptz not null default now());

create function private.open_nearby() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.opening) and public.shared_place_count() >= 50 then
    insert into private.opening default values;
  end if;
  return null;
end;
$$;

create trigger open_nearby after insert on public.shares
  for each statement execute function private.open_nearby();

insert into private.opening (opened_at) select now() where public.shared_place_count() >= 50;

-- ---------- Reviews: what one person shares about one place ----------

-- The map can know one place under two ids, so "spot" is the same for the same name within about 300 m.
-- One person counts once for each spot, with what they saved last.
create view private.reviews as
  with shared as (
    select shares.id, shares.with_name, places.*, lower(btrim(places.name)) as plain_name
    from public.shares
    join public.places using (user_id, place_key)
    where places.has_details and places.geo_id is not null
      and not exists (
        select 1 from private.removals
        where removals.writer = places.user_id and removals.place_key = places.place_key
      )
  ), spotted as (
    select shared.*, (
      select min(twin.geo_id) from shared as twin
      where twin.geo_id = shared.geo_id or (
        twin.plain_name = shared.plain_name
        and abs(twin.lat - shared.lat) < 0.003
        and abs(twin.lng - shared.lng) < 0.003
      )
    ) as spot
    from shared
  )
  select distinct on (spot, user_id) * from spotted order by spot, user_id, updated_at desc;

-- How many people gave each answer, such as {"yes": 7, "sometimes": 3}
create function private.tally(answers text[]) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(answer, people), '{}')
  from (select answer, count(*) as people from unnest(answers) as answer where answer is not null group by answer) as counted;
$$;

-- Every place that other people share, with their answers counted. Empty until Nearby opens.
create function public.shared_places() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'count', public.shared_place_count(),
    'open', exists (select 1 from private.opening),
    'places', coalesce((
      select jsonb_agg(to_jsonb(place) order by place.name, place.geo_id)
      from (
        select
          spot as geo_id,
          mode() within group (order by name) as name,
          mode() within group (order by coalesce(address, '')) as address,
          mode() within group (order by lat) as lat,
          mode() within group (order by lng) as lng,
          mode() within group (order by kind) as kind,
          count(*) as people,
          jsonb_build_object(
            'offLeash', private.tally(array_agg(off_leash)),
            'fenced', private.tally(array_agg(fenced)),
            'swimming', private.tally(array_agg(swimming)),
            'water', private.tally(array_agg(water)),
            'shade', private.tally(array_agg(shade)),
            'lights', private.tally(array_agg(lights)),
            'dogs', private.tally(array_agg(dogs_allowed))
          ) as answers,
          private.tally(string_to_array(string_agg(array_to_string(off_leash_except, ','), ',')
            filter (where cardinality(off_leash_except) > 0), ',')) as except
        from private.reviews
        where user_id is distinct from auth.uid()
          and exists (select 1 from private.opening)
        group by spot
      ) as place
    ), '[]')
  );
$$;

-- Other people's notes about a place, newest first. "day" has no time, as that could help to tell who it was.
create function public.place_notes(place text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', reviews.id,
    'text', concat_ws(E'\n', nullif(reviews.off_leash_times, ''), nullif(reviews.note, '')),
    'name', case when reviews.with_name then left(btrim(users.raw_user_meta_data ->> 'first_name'), 40) end,
    'day', reviews.updated_at::date,
    'photos', reviews.photo_ids,
    'reported', exists (
      select 1 from private.reports
      where reports.reporter = auth.uid() and reports.writer = reviews.user_id
        and reports.place_key = reviews.place_key and reports.reviewed_at is null
    )
  ) order by reviews.updated_at::date desc, reviews.id), '[]')
  from private.reviews
  join auth.users as users on users.id = reviews.user_id
  where reviews.spot in (select own.spot from private.reviews as own where own.geo_id = place)
    and reviews.user_id is distinct from auth.uid()
    and exists (select 1 from private.opening)
    and (reviews.note <> '' or reviews.off_leash_times <> '' or cardinality(reviews.photo_ids) > 0);
$$;

-- ---------- Reports ----------

create function public.report_note(note_id uuid, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  review record;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Only people with an account can report a note';
  end if;
  select * into review from private.reviews
  where id = note_id and exists (select 1 from private.opening);
  if not found then
    raise exception 'This note is no longer shared';
  end if;
  if review.user_id = auth.uid() then
    raise exception 'This is your own note';
  end if;
  insert into private.reports (writer, place_key, reporter, reason, note)
  values (review.user_id, review.place_key, auth.uid(), why, concat_ws(E'\n', nullif(review.off_leash_times, ''), nullif(review.note, '')))
  on conflict (reporter, writer, place_key) do update
    set reason = excluded.reason, note = excluded.note, created_at = now(), reviewed_at = null;
end;
$$;

-- ---------- The admin page ----------

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.admins where user_id = auth.uid());
$$;

-- Reported notes that nobody has looked at yet, then the ones that were removed. Not who wrote or reported them.
create function public.reported_notes() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only for admins';
  end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(item) - 'latest' order by item.removed, item.latest desc), '[]')
    from (
      select
        (array_agg(reports.id order by reports.created_at desc))[1] as id,
        (array_agg(reports.note order by reports.created_at desc))[1] as reported_text,
        max(reports.created_at) as latest,
        places.name as place,
        concat_ws(E'\n', nullif(places.off_leash_times, ''), nullif(places.note, '')) as text,
        places.photo_ids as photos,
        removals.writer is not null as removed,
        private.tally(array_agg(reports.reason)) as reasons
      from private.reports
      join public.places on places.user_id = reports.writer and places.place_key = reports.place_key
      left join private.removals on removals.writer = reports.writer and removals.place_key = reports.place_key
      where reports.reviewed_at is null or removals.writer is not null
      group by places.user_id, places.place_key, removals.writer
    ) as item
  );
end;
$$;

-- Removes a reported note from everyone else's app, or keeps it (or puts it back). The writer's own copy stays.
create function public.review_note(report_id uuid, remove boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  report private.reports;
begin
  if not public.is_admin() then
    raise exception 'Only for admins';
  end if;
  select * into report from private.reports where id = report_id;
  if not found then
    raise exception 'This report is gone';
  end if;
  if remove then
    insert into private.removals (writer, place_key) values (report.writer, report.place_key) on conflict do nothing;
  else
    delete from private.removals where writer = report.writer and place_key = report.place_key;
  end if;
  update private.reports set reviewed_at = now()
  where writer = report.writer and place_key = report.place_key and reviewed_at is null;
end;
$$;

-- ---------- Photos of shared places ----------

create function public.can_see_place_photo(file text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.reviews
    where file = any (select photo || '.jpg' from unnest(reviews.photo_ids) as photo)
      and exists (select 1 from private.opening)
  ) or (public.is_admin() and exists (
    select 1 from private.reports
    join public.places on places.user_id = reports.writer and places.place_key = reports.place_key
    where file = any (select photo || '.jpg' from unnest(places.photo_ids) as photo)
  ));
$$;

create policy "Read shared place photos" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'place-photos' and public.can_see_place_photo(name));

-- ---------- Who can run what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function
  public.shared_places(), public.place_notes(text), public.report_note(uuid, text), public.is_admin(),
  public.reported_notes(), public.review_note(uuid, boolean), public.can_see_place_photo(text)
  from public, anon, authenticated;
grant execute on function public.shared_places(), public.place_notes(text), public.can_see_place_photo(text) to anon, authenticated;
grant execute on function
  public.report_note(uuid, text), public.is_admin(), public.reported_notes(), public.review_note(uuid, boolean)
  to authenticated;
