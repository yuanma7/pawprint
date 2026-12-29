create table public.walks (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  minutes integer not null check (minutes between 1 and 600),
  note text not null default '' check (char_length(note) <= 120),
  created_at timestamptz not null default now()
);

create index walks_user_id_idx on public.walks (user_id);

-- Each person can only see and change their own walks.
alter table public.walks enable row level security;

create policy "Read own walks" on public.walks
  for select to authenticated using ((select auth.uid()) = user_id);

create policy "Add own walks" on public.walks
  for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "Update own walks" on public.walks
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Delete own walks" on public.walks
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.walks from anon;
grant select, insert, update, delete on public.walks to authenticated;
