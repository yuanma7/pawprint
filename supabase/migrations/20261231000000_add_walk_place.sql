-- Run this before the new app version goes live.
-- Every column may be empty, so existing walks stay valid and the old app version keeps working.
alter table public.walks
  add column place_name text,
  add column place_address text,
  add column place_id text,
  add column place_lat double precision,
  add column place_lng double precision;
