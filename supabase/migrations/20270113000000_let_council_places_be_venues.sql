-- Lets Nearby hold cafés and pubs as well as parks. Run this before releasing the app that reads these two columns.
alter table public.council_places
  add column kind text not null default 'outdoors' check (kind in ('outdoors', 'venue')),
  add column dogs_allowed text check (dogs_allowed in ('inside', 'outside', 'no'));
