// End-to-end check for Sakana: meta -> search -> filters -> sort -> detail -> compare -> shortlist -> stats.
const base = (process.argv[2] || 'http://localhost:3115').replace(/\/$/, '');
const assert = require('node:assert');

async function call(path, options) {
  const res = await fetch(base + path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options || {}));
  const data = await res.json().catch(() => ({}));
  if (res.status >= 400) throw new Error(path + ' -> ' + res.status + ' ' + JSON.stringify(data));
  return data;
}

(async () => {
  const health = await call('/api/health');
  assert.equal(health.ok, true);
  const meta = await call('/api/meta');
  assert.equal(meta.total, 910, 'expected 910 listings, got ' + meta.total);
  assert.equal(meta.districts.length, 34, 'expected 34 districts');

  const page1 = await call('/api/listings?page=1');
  assert.equal(page1.listings.length, 12, 'page size should be 12');
  assert.equal(page1.total, 910);
  const prices = page1.listings.map(l => l.price);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b), 'default sort must be cheapest first');

  const district = meta.districts[0].name;
  const byDistrict = await call('/api/listings?district=' + encodeURIComponent(district));
  assert.ok(byDistrict.listings.every(l => l.neighbourhood === district), 'district filter must hold');
  assert.ok(byDistrict.total < 910, 'district filter must narrow the set');

  const cheap = await call('/api/listings?max=2000&sort=rating');
  assert.ok(cheap.listings.every(l => l.price <= 2000), 'max price filter must hold');

  const guests = await call('/api/listings?guests=4');
  assert.ok(guests.listings.every(l => l.accommodates >= 4), 'guests filter must hold');

  const first = page1.listings[0];
  const detail = await call('/api/listing?id=' + first.id);
  assert.equal(detail.listing.id, first.id);
  assert.ok(detail.listing.district_median > 0, 'district median must be present');

  const a = page1.listings[0], b = page1.listings[1];
  const cmp = await call('/api/compare?ids=' + a.id + ',' + b.id + '&nights=10');
  assert.equal(cmp.listings.length, 2);
  for (const l of cmp.listings) {
    const expected = Math.round(l.price * Math.max(10, l.minimum_nights) * 100) / 100;
    assert.equal(l.stay_total, expected, 'stay total must respect minimum nights');
  }

  const visitor = 'verify-' + Date.now();
  const saved = await call('/api/shortlist', { method: 'POST', body: JSON.stringify({ visitor, listing_id: a.id }) });
  assert.equal(saved.saved, true);
  const list = await call('/api/shortlist?visitor=' + visitor);
  assert.ok(list.listings.some(l => l.id === a.id), 'shortlist must persist');
  const removed = await call('/api/shortlist', { method: 'POST', body: JSON.stringify({ visitor, listing_id: a.id }) });
  assert.equal(removed.saved, false, 'second toggle must remove it');

  const stats = await call('/api/stats');
  assert.ok(stats.overall.median_price > 0);
  assert.ok(stats.districts.length >= 10);
  const sorted = stats.districts.map(d => d.median_price);
  assert.deepEqual(sorted, [...sorted].sort((x, y) => x - y), 'districts must be ordered by median price');

  let badReq = 0;
  try { await call('/api/listing?id=abc'); } catch (e) { badReq++; }
  assert.equal(badReq, 1, 'a bad id must be rejected');

  console.log('OK', base, '| listings', meta.total, '| districts', meta.districts.length, '| median', stats.overall.median_price, '| avg', stats.overall.avg_price);
})().catch(e => { console.error('VERIFY FAILED:', e.message); process.exit(1); });
