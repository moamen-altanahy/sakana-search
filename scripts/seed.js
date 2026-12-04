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
  const s = await c.query('SELECT COUNT(*)::int AS n, MIN(price) AS min, MAX(price) AS max, ROUND(AVG(price),2) AS avg FROM listings');
  const dd = await c.query('SELECT COUNT(*)::int AS n FROM districts');
  console.log('listings', s.rows[0].n, 'price', s.rows[0].min, '-', s.rows[0].max, 'avg', s.rows[0].avg, '| districts', dd.rows[0].n);
  await c.end();
})().catch(e => { console.error('seed failed:', e.message); process.exit(1); });
