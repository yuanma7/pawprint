create table public.dogs (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  breed text not null default '' check (char_length(breed) <= 120),
  birthday date,
  gone boolean not null default false, -- deleted, but still shown on past walks
  created_at timestamptz not null default now()
);

create index dogs_user_id_idx on public.dogs (user_id);

-- Each person can only see and change their own dogs.
alter table public.dogs enable row level security;

create policy "Read own dogs" on public.dogs
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "Add own dogs" on public.dogs
  for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "Update own dogs" on public.dogs
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- No delete: the app marks a dog as gone instead.
revoke all on public.dogs from anon, authenticated;
grant select, insert, update on public.dogs to authenticated;

-- Which dogs came on each walk. Walks logged before this have none.
alter table public.walks
  add column dog_ids uuid[] not null default '{}' check (cardinality(dog_ids) <= 50);
