-- Shows what dog owners share right away, without waiting for 50 places: the council places already fill Nearby.
-- Once this table has a row, Nearby stays open for everyone.
insert into private.opening (opened_at) select now() where not exists (select 1 from private.opening);
