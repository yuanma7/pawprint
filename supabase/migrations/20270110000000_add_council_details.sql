-- More details for the council parks already in Nearby, from the councils' own pages.
-- Whitehorse's exact areas are in its dog order. Stonnington's water and shade are on each park's own page, and
-- its source stays the page with the off-leash rules, as those matter most.

-- Whitehorse: some sports fields are off-leash, where the notes said none were.
update public.council_places as place set
  off_leash = rule.off_leash,
  off_leash_except = rule.except_when::text[],
  off_leash_times = rule.times,
  note = rule.note,
  source_url = 'https://www.whitehorse.vic.gov.au/sites/whitehorse.vic.gov.au/files/assets/documents/COMMUNITY%20HEALTH%20%26%20SAFETY%20GUIDELINES%20-%20Order%20No%2011%20of%20the%20Domestic%20Animals%20Act.pdf',
  checked_on = '2027-01-01'
from (values
  ('East Burwood Reserve', 'sometimes', '{sport}', 'Also during sports training',
    'Off-leash only in the north of the reserve. No dogs on the South Oval, athletics track or velodrome'),
  ('Eley Park', 'sometimes', '{sport}', 'Also during sports training',
    'Off-leash only on the north oval. On leash everywhere else'),
  ('Elgar Park', 'sometimes', '{sport}', 'Also during sports training',
    'Off-leash only on the north-west and south-west ovals. No dogs on the north-east oval or hockey field'),
  ('Mahoneys Reserve', 'yes', '{}', '',
    'No dogs on the fenced soccer oval, or on other sports fields during sport and training'),
  ('Morton Park', 'yes', '{}', '',
    'No dogs on the East Oval, or on other sports fields during sport and training'),
  ('RHL Sparks Reserve', 'yes', '{}', '',
    'No dogs on the west soccer field, or on other sports fields during sport and training'),
  ('Slater Reserve', 'yes', '{}', '',
    'Off-leash only in the north-west and south-east areas'),
  ('Surrey Park', 'sometimes', '{sport}', 'Also during sports training',
    'Off-leash only on the north-west oval, the baseball field and the upper south-east oval. No dogs on the upper south-west oval'),
  ('Whitehorse Reserve', 'sometimes', '{sport}', 'Also during sports training',
    'Off-leash only on Howard Wilson Oval. On leash everywhere else')
) as rule (name, off_leash, except_when, times, note)
where place.source_name = 'Whitehorse City Council' and place.name = rule.name;

-- Water and shade. An empty answer means the council doesn't say, so what is known already stays.
update public.council_places as place set
  water = coalesce(found.water, place.water),
  shade = coalesce(found.shade, place.shade),
  checked_on = '2027-01-01'
from (values
  ('Whitehorse City Council', 'Eley Park', 'yes', null),
  ('City of Stonnington', 'Ardrie Park', 'yes', 'some'),
  ('City of Stonnington', 'Brookville Gardens', 'yes', 'some'),
  ('City of Stonnington', 'Caroline Gardens', 'yes', 'some'),
  ('City of Stonnington', 'Central Park', 'yes', 'some'),
  ('City of Stonnington', 'Como Park', 'yes', 'some'),
  ('City of Stonnington', 'Darling Park', 'yes', null),
  ('City of Stonnington', 'Gardiner Park', 'yes', 'some'),
  ('City of Stonnington', 'Malvern Cricket Ground', 'yes', 'some'),
  ('City of Stonnington', 'Orrong Romanis Reserve', 'yes', null),
  ('City of Stonnington', 'Princes Gardens', 'yes', 'some'),
  ('City of Stonnington', 'Sir Robert Menzies Reserve', 'yes', 'some'),
  ('City of Stonnington', 'Sir Zelman Cowen Park', 'yes', 'some'),
  ('City of Stonnington', 'Union Street Reserve', null, 'some'),
  ('City of Stonnington', 'Victoria Gardens', null, 'some'),
  ('City of Stonnington', 'Waverley Park', 'yes', null),
  ('City of Boroondara', 'Beckett Park', null, 'some')
) as found (source_name, name, water, shade)
where place.source_name = found.source_name and place.name = found.name;

-- Boroondara's page for this park says "No swimming".
update public.council_places set swimming = 'no', checked_on = '2027-01-01'
where source_name = 'City of Boroondara' and name = 'Hays Paddock';
