-- Run this before the new app version goes live.
-- The column may be empty, so existing walks stay valid and the old app version keeps working.
alter table public.walks add column start_time time;
