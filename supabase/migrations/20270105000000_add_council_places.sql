-- Parks that councils describe on their own websites, for the Nearby list. They are kept apart from places
-- that people share, so they never look like someone's review and never count towards the 50.
create table public.council_places (
  geo_id text primary key, -- Geoapify's id, so a walk at this place belongs to it
  name text not null,
  address text not null,
  lat double precision not null,
  lng double precision not null,
  off_leash text check (off_leash in ('yes', 'sometimes', 'no')),
  off_leash_except text[] not null default '{}' check (off_leash_except <@ array['sport', 'times', 'seasons']),
  off_leash_times text not null default '' check (char_length(off_leash_times) <= 120),
  fenced text check (fenced in ('yes', 'partly', 'no')),
  swimming text check (swimming in ('yes', 'no')),
  water text check (water in ('yes', 'no')),
  shade text check (shade in ('lots', 'some', 'none')),
  lights text check (lights in ('yes', 'no')),
  note text not null default '' check (char_length(note) <= 160),
  source_name text not null,
  source_url text not null,
  checked_on date -- when someone last read the council's own page, empty if they haven't yet
);

-- Everyone can read them, with or without an account. They can only be changed in the Supabase dashboard.
alter table public.council_places enable row level security;

create policy "Read council places" on public.council_places
  for select to anon, authenticated using (true);

revoke all on public.council_places from anon, authenticated;
grant select on public.council_places to anon, authenticated;

-- An empty answer means the council doesn't say.
insert into public.council_places
  (geo_id, name, address, lat, lng,
    off_leash, off_leash_except, off_leash_times, fenced, water, shade,
    note,
    source_name, source_url, checked_on)
values
  ('519affa1aa932162405904d9fc0978f242c0f00102f9018fad7f0300000000c0020192030c4c6f72642052657365727665', 'Lord Reserve', 'Munro Avenue, Carnegie', -37.8942883, 145.0492757,
    'sometimes', '{sport}', '', null, null, null,
    'On leash within 20 m of barbecues, picnic areas and playgrounds',
    'Glen Eira City Council', 'https://www.gleneira.vic.gov.au/our-city/parks-and-playgrounds/lord-reserve', '2026-12-31'),
  ('51ff12a749df21624059b0abc95356f342c0f00102f901209bb30100000000c0020192030b5061636b6572205061726b', 'Packer Park', 'Leila Road, Carnegie', -37.901072, 145.0585068,
    'yes', '{}', '', null, null, null,
    'Off-leash only north of the sports ground and east of the creek. On leash near barbecues and playgrounds',
    'Glen Eira City Council', 'https://www.gleneira.vic.gov.au/Places-and-events/Parks/Packer-Park', '2026-12-31'),
  ('511481a092e921624059783f13060af342c0f00102f901ffae7f0300000000c00201920316526f73616e6e61205374726565742052657365727665e203206f70656e7374726565746d61703a76656e75653a7761792f3538363939353139', 'Rosanna Street Reserve', 'Rosanna Street, Carnegie', -37.8987434, 145.0597623,
    'sometimes', '{times}', 'Off-leash from 6 to 9 am, on leash the rest of the day', null, null, null,
    'Off-leash only between the playground and the sensory garden',
    'Glen Eira City Council', 'https://www.gleneira.vic.gov.au/our-city/parks-and-playgrounds/rosanna-street-reserve', '2026-12-31'),
  ('5104dfd9c343216240591c57c80160f142c0f00102f901489cb81200000000c00201920310476c656e2048756e746c79205061726b', 'Glen Huntly Park', 'Corner of Booran and Neerim Roads, Caulfield East', -37.8857424, 145.0395221,
    'yes', '{}', '', null, null, null,
    'Off-leash only on the eastern side, next to the sports ground. On leash everywhere else',
    'Glen Eira City Council', 'https://www.gleneira.vic.gov.au/our-city/parks-and-playgrounds/glen-huntly-park', '2026-12-31'),
  ('51b8544a743b21624059d8e95102acf142c0f00102f901342a9a0300000000c00201920313426f6f72616e20526f61642052657365727665', 'Booran Reserve', 'Corner of Booran and Glen Huntly Roads, Glen Huntly', -37.8880618, 145.0385076,
    'no', '{}', '', null, null, null,
    'Dogs aren’t allowed in the water play area',
    'Glen Eira City Council', 'https://www.gleneira.vic.gov.au/our-city/parks-and-playgrounds/booran-reserve', '2026-12-31'),
  ('51d0b870202421624059a8ab3b16dbf042c0f00102f901373f5a4e00000000c0020192030d5061776669656c64205061726b', 'Pawfield Park', 'The Wedge, Caulfield Racecourse, Caulfield East', -37.881686, 145.03566,
    'yes', '{}', '', 'yes', null, 'some',
    'A dog park with seats and mature trees',
    'Glen Eira City Council', 'https://www.gleneira.vic.gov.au/our-city/parks-and-playgrounds/caulfield-racecourse-wedge-pawfield-park', '2026-12-31'),
  ('5170404b573025624059757c0ff2d5e942c0f00102f901a797d30000000000c00201920318426c61636b6275726e204c616b652053616e637475617279', 'Blackburn Lake Sanctuary', 'Central Road, Blackburn', -37.8268416, 145.162151,
    'no', '{}', '', null, 'yes', null,
    'Keep dogs out of the wetlands',
    'Whitehorse City Council', 'https://www.whitehorse.vic.gov.au/blackburn-lake-sanctuary', '2026-12-31'),
  ('5191f7054ffc24624059c5758c2b2ee942c0f00102f901de2b8b0300000000c0020192030b4d6f72746f6e205061726b', 'Morton Park', 'Blackburn', -37.8217215, 145.1557994,
    'yes', '{}', '', null, null, null,
    'Off-leash around the sports fields. Dogs are never allowed on the fields',
    'Whitehorse City Council', 'https://www.whitehorse.vic.gov.au/living-working/pets/dogs/exercising-your-dog/dogs-in-public-spaces', '2026-12-31'),
  ('51bee94c90471f62405954a2917472e842c0f00102f9015e7b340900000000c0020192030f57656c6c696e67746f6e205061726b', 'Wellington Park', 'Wellington Parade South, East Melbourne', -37.8159929, 144.9774858,
    'sometimes', '{times}', 'Off-leash in the evening and early morning. Hours change with the season', null, null, null,
    '',
    'City of Melbourne', 'https://www.melbourne.vic.gov.au/walking-your-dog', null),
  ('51aa2116d6721e6240596cbe00b15be742c0f00102f901e72e4e0000000000c0020192030a4561646573205061726b', 'Eades Park', 'Eades Place, West Melbourne', -37.8074857, 144.9515181,
    'yes', '{}', '', 'yes', 'yes', null,
    'Off-leash only in the fenced dog park, on the western side',
    'City of Melbourne', 'https://www.melbourne.vic.gov.au/eades-dog-park', null),
  ('512f7b2304751f624059536ae514d3e442c0f00102f90174d0d20000000000c002019203114564696e62757267682047617264656e73', 'Edinburgh Gardens', 'Fitzroy North', -37.7876917, 144.9830342,
    'sometimes', '{sport}', '', null, 'yes', null,
    'About half of the park is off-leash. No dogs on W.T. Peterson Oval. On leash within 10 m of playgrounds',
    'Yarra City Council', 'https://www.yarracity.vic.gov.au/things-to-do/parks-reserves-and-playgrounds/edinburgh-gardens', null),
  ('51557e63196c1f62405922f6aee6a5e542c0f00102f901800c165000000000c0020192030d536d6974682052657365727665', 'Smith Reserve', 'Fitzroy', -37.7941254, 144.9819457,
    'yes', '{}', '', null, 'yes', null,
    'Off-leash only in the dog area. It may be closed while new grass grows',
    'Yarra City Council', 'https://www.yarracity.vic.gov.au/things-to-do/parks-reserves-and-playgrounds/smith-reserve', null),
  ('5103d8367b561f62405910801365cae642c0f00102f90121f5a30100000000c002019203104174686572746f6e2052657365727665e203206f70656e7374726565746d61703a76656e75653a7761792f3237353232333337', 'Atherton Reserve', '165 Napier Street, Fitzroy', -37.8030516, 144.9793068,
    'yes', '{}', '', null, null, null,
    'Off-leash only in the dog area. On leash within 10 m of playgrounds',
    'Yarra City Council', 'https://www.yarracity.vic.gov.au/things-to-do/parks-reserves-and-playgrounds/atherton-reserve', null),
  ('514be4277a0520624059060bccaf8be842c0f00102f901a066bb0100000000c0020192030d436974697a656e73205061726b', 'Citizens Park', 'Richmond', -37.8167629, 145.0006686,
    'sometimes', '{sport}', 'Also during sports training', null, null, null,
    'Keep dogs out of playgrounds and fenced repair areas',
    'Yarra City Council', 'https://www.yarracity.vic.gov.au/things-to-do/parks-reserves-and-playgrounds/citizens-park', null),
  ('5157618e797820624059649a44189ae942c0f00102f901b899a50100000000c0020192030c4275726e6c6579205061726b', 'Burnley Park', 'Yarra Boulevard, Richmond', -37.8250151, 145.0147064,
    'yes', '{}', '', null, null, null,
    'Off-leash only in the dog area. No dogs on the sports grounds during events. On leash within 10 m of playgrounds',
    'Yarra City Council', 'https://www.yarracity.vic.gov.au/facilities/burnley-park', null),
  ('51007ca64d0b20624059c0dda34808ea42c0f00102f90139505f0100000000c0020192030e4261726b6c792047617264656e73', 'Barkly Gardens', 'Mary Street, Richmond', -37.8283778, 145.0013798,
    'yes', '{}', '', null, null, null,
    'Off-leash only in part of the park. The council’s page has a map',
    'Yarra City Council', 'https://www.yarracity.vic.gov.au/things-to-do/parks-reserves-and-playgrounds/barkly-gardens', null);
