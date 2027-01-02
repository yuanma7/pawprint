-- The first cafés and pubs in Nearby, close to our first testers. Each one is here because the page it links to
-- says dogs are welcome, and either it is the place's own or a second guide agrees. Anything less sure was left
-- out. Positions are from Overture Maps.
-- Run this after releasing the app that knows about venues, as older versions would show them as parks.
insert into public.council_places
  (geo_id, name, address, lat, lng,
    kind, dogs_allowed, note,
    source_name, source_url, checked_on)
values
  ('overture:ec9af613-d962-464e-bb29-18399f1a37ff', 'Stomping Ground Brewery & Beer Hall', '9 Cochranes Road, Moorabbin', -37.941835, 145.06189,
    'venue', 'outside', 'Dogs are welcome on the covered deck, which has heaters',
    'Stomping Ground', 'https://www.stompingground.beer/morrismoor', '2027-01-02'),
  ('overture:8edfdfd0-8cdc-4086-80d0-7b8844c63914', 'KAIJU Beer & Pizza', '27 Hume Street, Huntingdale', -37.911085, 145.107521,
    'venue', 'outside', 'Dogs are welcome in the outdoor area. Closed Monday to Wednesday',
    'KAIJU', 'https://kaijubeer.com.au/pages/beer-pizza', '2027-01-02'),
  ('overture:007f6402-f00e-43e3-b342-9c0f7bed1d5e', 'Brix Bar and Garden', '162 Martin Street, Brighton', -37.897635, 145.004936,
    'venue', 'outside', 'Dogs are welcome in the garden. Opens at 4 pm, and not every day',
    'Brix Bar', 'https://brixbar.com.au/private-functions-brighton/', '2027-01-02'),
  ('overture:7f7f8245-2d19-469b-ad8e-c2bd0feac1f8', 'Double Pour Cafe', '83 Tucker Road, Bentleigh', -37.92745, 145.0494,
    'venue', 'outside', 'The café calls itself pet friendly, and has a courtyard. Closed on Mondays',
    'Double Pour', 'https://www.doublepour.com.au/', '2027-01-02'),
  ('overture:bd154542-7ddd-489b-bd80-dde0a44ece40', 'District Brewer', '36 Brewer Road, Bentleigh', -37.921024, 145.02697,
    'venue', 'outside', 'A heated courtyard at the back, with water bowls. Dogs can come in from the Todd Street laneway',
    'The Yap Pack', 'https://theyappack.com.au/dog-friendly/melbourne/dog-friendly-cafes/district-brewer-cafe-bentleigh/', '2027-01-02'),
  ('overture:269f7233-9218-451f-b5c7-ed4a776d26c1', 'Cornerstone & Co.', '75 Ludstone Street, Hampton', -37.934141, 145.013298,
    'venue', 'outside', 'Dogs are welcome in the courtyard',
    'Sitchu', 'https://sitchu.com.au/melbourne/cafes/best-dog-friendly-cafes-melbourne', '2027-01-02'),
  ('overture:e9978738-aab4-4f07-8e12-80c20f6c0dba', '2ELEMENTS Restaurant', 'Eastland, 175 Maroondah Highway, Ringwood', -37.814335, 145.228912,
    'venue', 'outside', 'Outdoor tables in Town Square, if the weather is good. Call ahead to check',
    'Tot: Hot or Not', 'https://tothotornot.com/dog-friendly-pubs/', '2027-01-02');
