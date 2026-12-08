const { query } = require('../lib/db');
const C = require('../lib/calc');
const H = require('../lib/hardening');
const fs = require('fs');
const nodePath = require('path');

// The page, its script and its stylesheet are served by this function so the app works
// no matter how the static output of the project is configured.
const STATIC_FILES = {
  '': ['index.html', 'text/html; charset=utf-8'],
  'index.html': ['index.html', 'text/html; charset=utf-8'],
  'ui.js': ['ui.js', 'application/javascript; charset=utf-8'],
  'styles.css': ['styles.css', 'text/css; charset=utf-8'],
  'case-study.html': ['case-study.html', 'text/html; charset=utf-8'],
};

function serveStatic(res, key) {
  const entry = STATIC_FILES[key];
  if (!entry) return false;
  try {
    const body = fs.readFileSync(nodePath.join(__dirname, '..', entry[0]));
    res.statusCode = 200;
    res.setHeader('Content-Type', entry[1]);
    res.setHeader('Cache-Control', key === 'ui.js' || key === 'styles.css' ? 'public, max-age=300' : 'no-cache');
    res.end(body);
    return true;
  } catch (e) {
    return false;
  }
}

// Saving a shortlist entry is a write: 30 an hour per client, then 429 with Retry-After.
const WRITE_LIMITER = new H.WindowLimiter(30, 60 * 60 * 1000);

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}
// Every error carries the request id, so a report can be traced to one request.
function fail(res, status, message) { json(res, status, { error: message, request_id: res.__rid || null }); }
function bad(m) { return Object.assign(new Error(m), { status: 400 }); }

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch (e) { throw bad('JSON غير صحيح'); }
}
function parts(req) {
  const u = new URL(req.url, 'http://localhost');
  const clean = u.pathname.replace(/^\/api\/?/, '').replace(/^index\.js\/?/, '');
  return { path: clean.split('/').filter(Boolean), q: Object.fromEntries(u.searchParams.entries()) };
}

let districtCache = null;
async function districtMap() {
  if (!districtCache) {
    const { rows } = await query('SELECT name, listings, median_price, mean_price FROM districts');
    districtCache = new Map(rows.map(r => [r.name, { ...r, median_price: Number(r.median_price), mean_price: Number(r.mean_price) }]));
  }
  return districtCache;
}

function decorate(row, dmap) {
  const d = dmap.get(row.neighbourhood);
  return {
    ...row,
    id: String(row.id),
    price: Number(row.price),
    rating: row.rating === null ? null : Number(row.rating),
    per_guest: C.perGuest(row.price, row.accommodates),
    vs_district: d ? C.valueVsDistrict(row.price, d.median_price) : null,
    district_median: d ? d.median_price : null
  };
}

async function meta() {
  const dmap = await districtMap();
  const { rows: types } = await query("SELECT room_type, COUNT(*)::int AS n FROM listings GROUP BY 1 ORDER BY n DESC");
  const { rows: [range] } = await query('SELECT COUNT(*)::int AS total, MIN(price)::numeric(10,2) AS min_price, MAX(price)::numeric(10,2) AS max_price, ROUND(AVG(price),2) AS avg_price FROM listings');
  return {
    source: 'Inside Airbnb — Istanbul listings snapshot 2026-09-25 (insideairbnb.com/get-the-data)',
    total: range.total,
    min_price: Number(range.min_price),
    max_price: Number(range.max_price),
    avg_price: Number(range.avg_price),
    room_types: types,
    districts: [...dmap.values()].sort((a, b) => b.listings - a.listings),
    page_size: C.PAGE_SIZE,
    max_compare: C.MAX_COMPARE
  };
}

async function listings(q) {
  const f = C.parseFilters(q);
  const where = [];
  const params = [];
  if (f.district) { params.push(f.district); where.push('neighbourhood = $' + params.length); }
  if (f.minPrice !== null) { params.push(f.minPrice); where.push('price >= $' + params.length); }
  if (f.maxPrice !== null) { params.push(f.maxPrice); where.push('price <= $' + params.length); }
  if (f.guests) { params.push(f.guests); where.push('accommodates >= $' + params.length); }
  if (f.roomType) { params.push(f.roomType); where.push('room_type = $' + params.length); }
  if (f.superhost) { where.push('superhost IS TRUE'); }
  if (f.search) { params.push('%' + f.search + '%'); where.push('name ILIKE $' + params.length); }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const { rows: [count] } = await query('SELECT COUNT(*)::int AS n FROM listings' + whereSql, params);
  const offset = (f.page - 1) * f.pageSize;
  const { rows } = await query(
    'SELECT * FROM listings' + whereSql + ' ORDER BY ' + C.sortClause(f.sort) + ', id LIMIT ' + f.pageSize + ' OFFSET ' + offset,
    params
  );
  const dmap = await districtMap();
  return { total: count.n, page: f.page, page_size: f.pageSize, pages: Math.ceil(count.n / f.pageSize), filters: f, listings: rows.map(r => decorate(r, dmap)) };
}

async function listing(id) {
  if (!/^\d+$/.test(String(id || ''))) throw bad('رقم عقار غير صحيح');
  const { rows } = await query('SELECT * FROM listings WHERE id = $1', [id]);
  if (!rows.length) throw Object.assign(new Error('العقار مش موجود'), { status: 404 });
  const dmap = await districtMap();
  const one = decorate(rows[0], dmap);
  const { rows: similar } = await query(
    'SELECT * FROM listings WHERE neighbourhood = $1 AND id <> $2 AND price BETWEEN $3 AND $4 ORDER BY ABS(price - $5) LIMIT 4',
    [one.neighbourhood, one.id, Math.round(one.price * 0.7), Math.round(one.price * 1.3), one.price]
  );
  return { listing: one, similar: similar.map(r => decorate(r, dmap)) };
}

async function compare(idsCsv, nights) {
  const ids = C.parseIds(idsCsv);
  if (!ids.length) throw bad('اختار عقار واحد على الأقل للمقارنة');
  const n = C.clampInt(nights, 1, 90, 7);
  const { rows } = await query('SELECT * FROM listings WHERE id = ANY($1::bigint[])', [ids]);
  const dmap = await districtMap();
  return {
    nights: n,
    listings: ids.map(id => rows.find(r => String(r.id) === id)).filter(Boolean).map(r => {
      const d = decorate(r, dmap);
      return { ...d, stay_total: C.stayTotal(d.price, n, d.minimum_nights) };
    })
  };
}

async function shortlistGet(visitor) {
  if (!visitor) throw bad('محتاج معرّف الزائر');
  const { rows } = await query(
    'SELECT l.* FROM shortlist s JOIN listings l ON l.id = s.listing_id WHERE s.visitor = $1 ORDER BY s.created_at DESC', [String(visitor).slice(0, 60)]
  );
  const dmap = await districtMap();
  return { listings: rows.map(r => decorate(r, dmap)) };
}

async function shortlistToggle(body) {
  const visitor = String(body.visitor || '').slice(0, 60);
  const id = String(body.listing_id || '');
  if (!visitor) throw bad('محتاج معرّف الزائر');
  if (!/^\d+$/.test(id)) throw bad('رقم عقار غير صحيح');
  const { rows } = await query('SELECT 1 FROM shortlist WHERE visitor = $1 AND listing_id = $2', [visitor, id]);
  if (rows.length) {
    await query('DELETE FROM shortlist WHERE visitor = $1 AND listing_id = $2', [visitor, id]);
    return { saved: false };
  }
  await query('INSERT INTO shortlist (visitor, listing_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [visitor, id]);
  return { saved: true };
}

async function stats() {
  const { rows: districts } = await query(
    `SELECT neighbourhood AS name, COUNT(*)::int AS listings,
            ROUND(AVG(price),0)::int AS avg_price,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY price)::numeric(10,0)::int AS median_price,
            ROUND(AVG(rating)::numeric, 2) AS avg_rating,
            ROUND(AVG(accommodates),1) AS avg_guests
     FROM listings GROUP BY 1 HAVING COUNT(*) >= 5 ORDER BY median_price ASC`
  );
  const { rows: [overall] } = await query(
    `SELECT COUNT(*)::int AS listings, ROUND(AVG(price),0)::int AS avg_price,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY price)::numeric(10,0)::int AS median_price,
            COUNT(*) FILTER (WHERE superhost)::int AS superhosts,
            ROUND(AVG(availability_365),0)::int AS avg_available_days
     FROM listings`
  );
  const { rows: rooms } = await query(
    `SELECT room_type, COUNT(*)::int AS listings, ROUND(AVG(price),0)::int AS avg_price
     FROM listings GROUP BY 1 ORDER BY listings DESC`
  );
  return { overall, districts, rooms };
}

module.exports = async function handler(req, res) {
  const rid = H.requestId(req);
  res.__rid = rid;
  H.applyHeaders(res, req, rid);
  const { path, q } = parts(req);
  const method = req.method || 'GET';
  if (method === 'OPTIONS') return json(res, 204, {});
  if (method === 'GET' && path.length <= 1 && STATIC_FILES[path[0] || ''] && serveStatic(res, path[0] || '')) return;
  try {
    if (!path.length || path[0] === 'health') return json(res, 200, { ok: true, app: 'sakana' });
    if (path[0] === 'meta') return json(res, 200, await meta());
    if (path[0] === 'listings') return json(res, 200, await listings(q));
    if (path[0] === 'listing') return json(res, 200, await listing(q.id));
    if (path[0] === 'compare') return json(res, 200, await compare(q.ids, q.nights));
    if (path[0] === 'stats') return json(res, 200, H.pickSection(await stats(), q.section));
    if (path[0] === 'shortlist' && method === 'GET') return json(res, 200, await shortlistGet(q.visitor));
    if (path[0] === 'shortlist' && method === 'POST') {
      const budget = WRITE_LIMITER.check('shortlist:' + H.clientKey(req));
      if (!budget.ok) {
        res.setHeader('Retry-After', String(budget.retryAfter));
        return json(res, 429, { error: '\u062a\u0639\u062f\u064a\u062a \u0627\u0644\u062d\u062f\u060c \u0627\u0633\u062a\u0646\u0649 \u0634\u0648\u064a\u0629', retry_after_seconds: budget.retryAfter, request_id: rid });
      }
      return json(res, 200, await shortlistToggle(await readBody(req)));
    }
    return fail(res, 404, 'المسار غير موجود');
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    return fail(res, status, status === 500 ? 'حصل خطأ في السيرفر، جرب تاني' : e.message);
  }
};
