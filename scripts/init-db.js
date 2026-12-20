const { Client } = require('pg');
const AUDIT = require('../lib/audit');
const schema = `
CREATE TABLE IF NOT EXISTS listings (
  id bigint PRIMARY KEY,
  name text,
  neighbourhood text,
  lat double precision,
  lon double precision,
  room_type text,
  property_type text,
  accommodates int,
  bedrooms int,
  beds int,
  baths text,
  price numeric(10,2) NOT NULL,
  minimum_nights int,
  maximum_nights int,
  availability_365 int,
  number_of_reviews int,
  rating numeric(3,2),
  superhost boolean,
  picture_url text,
  host_name text
);
CREATE INDEX IF NOT EXISTS listings_hood_idx ON listings (neighbourhood);
CREATE INDEX IF NOT EXISTS listings_price_idx ON listings (price);
CREATE INDEX IF NOT EXISTS listings_guests_idx ON listings (accommodates);
CREATE TABLE IF NOT EXISTS company_limits (
  key text PRIMARY KEY,
  value numeric NOT NULL,
  note_ar text,
  note_en text
);
CREATE TABLE IF NOT EXISTS districts (
  name text PRIMARY KEY,
  listings int NOT NULL,
  median_price numeric(10,2) NOT NULL,
  mean_price numeric(10,2) NOT NULL
);
CREATE TABLE IF NOT EXISTS shortlist (
  visitor text NOT NULL,
  listing_id bigint NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visitor, listing_id)
);
`;
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query(schema);
  await c.query(`CREATE TABLE IF NOT EXISTS error_events (
    id bigserial PRIMARY KEY, ts timestamptz NOT NULL DEFAULT now(), message text NOT NULL,
    stack text, url text, user_agent text, request_id text)`);
  // The audit table, its indexes and the trigger that refuses UPDATE and DELETE.
  await AUDIT.ensure({ query: (text, params) => c.query(text, params) });
  const { rows } = await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1");
  console.log('schema ready:', rows.map(r => r.table_name).join(', '));
  await c.end();
})().catch(e => { console.error('init failed:', e.message); process.exit(1); });
