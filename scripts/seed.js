const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'listings.json'), 'utf8'));
const L = data.listings;
const D = data.districts;

function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }

(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query('TRUNCATE shortlist, listings, districts');
  const cols = ['id', 'name', 'neighbourhood', 'lat', 'lon', 'room_type', 'property_type', 'accommodates', 'bedrooms', 'beds', 'baths', 'price', 'minimum_nights', 'maximum_nights', 'availability_365', 'number_of_reviews', 'rating', 'superhost', 'picture_url', 'host_name'];
  const chunk = 100;
  for (let i = 0; i < L.length; i += chunk) {
    const rows = L.slice(i, i + chunk);
    const values = [];
    const params = [];
    rows.forEach((r, ri) => {
      const vals = [
        num(r.id), r.name || '', r.neighbourhood_cleansed || '', num(r.lat), num(r.lon), r.room_type || '', r.property_type || '',
        num(r.accommodates), num(r.bedrooms), num(r.beds), r.bathrooms_text || '', num(r.price), num(r.minimum_nights),
        num(r.maximum_nights), num(r.availability_365), num(r.number_of_reviews), num(r.rating),
        r.host_is_superhost === 't', r.picture_url || '', r.host_name || ''
      ];
      values.push('(' + vals.map((_, ci) => '$' + (params.length + ci + 1)).join(',') + ')');
      params.push(...vals);
    });
    await c.query('INSERT INTO listings (' + cols.join(',') + ') VALUES ' + values.join(',') + ' ON CONFLICT (id) DO NOTHING', params);
  }
  for (const d of D) {
    await c.query('INSERT INTO districts (name, listings, median_price, mean_price) VALUES ($1,$2,$3,$4) ON CONFLICT (name) DO UPDATE SET listings=EXCLUDED.listings, median_price=EXCLUDED.median_price, mean_price=EXCLUDED.mean_price',
      [d.name, d.n, d.median, d.mean]);
  }
  // The limits the app enforces, in the database so a visitor can read them and try them.
  const C = require('../lib/calc');
  const LIMITS = [
    ['page_size', C.PAGE_SIZE, 'عدد النتائج في الصفحة', 'listings per page'],
    ['max_compare', C.MAX_COMPARE, 'أقصى عدد عقارات في المقارنة', 'listings in one comparison'],
    ['max_price', 1000000, 'أقصى سعر يقبله الفلتر', 'highest price a filter accepts'],
    ['max_guests', 16, 'أقصى عدد ضيوف في العقار', 'highest guest count in a listing'],
    ['max_page', 200, 'أقصى رقم صفحة', 'highest page number']
  ];
  for (const [key, value, noteAr, noteEn] of LIMITS) {
    await c.query(
      `INSERT INTO company_limits (key, value, note_ar, note_en) VALUES ($1,$2,$3,$4)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note_ar = EXCLUDED.note_ar, note_en = EXCLUDED.note_en`,
      [key, value, noteAr, noteEn]);
  }

  // The ugly rows a listing site would test: the price floor and ceiling, the smallest and largest
  // occupancy, a listing with no rating yet, and one with no reviews.
  const edge = [
    { id: 900000001, name: 'Boundary: lowest price', price: 1, accommodates: 1, bedrooms: 1, beds: 1, rating: null, reviews: 0, superhost: false },
    { id: 900000002, name: 'Boundary: highest price', price: 99999, accommodates: 16, bedrooms: 8, beds: 12, rating: 5, reviews: 0, superhost: true },
    { id: 900000003, name: 'Boundary: no rating, no reviews', price: 500, accommodates: 2, bedrooms: 1, beds: 1, rating: null, reviews: 0, superhost: false }
  ];
  for (const e of edge) {
    await c.query(
      `INSERT INTO listings (id, name, neighbourhood, room_type, property_type, accommodates, bedrooms, beds, baths, price,
         minimum_nights, maximum_nights, availability_365, number_of_reviews, rating, superhost, picture_url, host_name)
       VALUES ($1,$2,'Edge cases','Entire home/apt','Boundary',$3,$4,$5,'1 bath',$6,1,365,0,$7,$8,$9,'','edge')
       ON CONFLICT (id) DO UPDATE SET price = EXCLUDED.price, accommodates = EXCLUDED.accommodates, rating = EXCLUDED.rating`,
      [e.id, e.name, e.accommodates, e.bedrooms, e.beds, e.price, e.reviews, e.rating, e.superhost]);
  }
  await c.query(`INSERT INTO districts (name, listings, median_price, mean_price) VALUES ('Edge cases', 3, 500, 35000)
    ON CONFLICT (name) DO UPDATE SET listings = 3`);

  for (const table of ['listings', 'districts', 'shortlist', 'company_limits', 'audit_log']) {
    const { rows } = await c.query(`SELECT count(*)::int AS n FROM ${table}`);
    console.log(`SEED table=${table} rows=${rows[0].n}`);
  }
  const s = await c.query('SELECT COUNT(*)::int AS n, MIN(price) AS min, MAX(price) AS max, ROUND(AVG(price),2) AS avg FROM listings');
  console.log('listings', s.rows[0].n, 'price', s.rows[0].min, '-', s.rows[0].max, 'avg', s.rows[0].avg);
  console.log('SEED OK');
  await c.end();
})().catch(e => { console.error('seed failed:', e.message); process.exit(1); });
