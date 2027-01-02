"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const db_1 = require("../lib/db");
const C = __importStar(require("../lib/calc"));
const H = __importStar(require("../lib/hardening"));
const KIT = __importStar(require("../lib/portfolio-kit"));
const STATUS_PAGE = __importStar(require("../lib/status-page"));
const DEMO_PAGE = __importStar(require("../lib/demo-page"));
const AUDIT = __importStar(require("../lib/audit"));
const paths_1 = require("../lib/paths");
const ROOT = (0, paths_1.repoRoot)();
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
    if (!entry)
        return false;
    try {
        const body = node_fs_1.default.readFileSync(node_path_1.default.join(ROOT, entry[0]));
        res.statusCode = 200;
        res.setHeader('Content-Type', entry[1]);
        res.setHeader('Cache-Control', key === 'ui.js' || key === 'styles.css' ? 'public, max-age=300'
            : 'public, max-age=60, stale-while-revalidate=300');
        res.end(body);
        return true;
    }
    catch (e) {
        return false;
    }
}
// Saving a shortlist entry is a write: 30 an hour per client, then 429 with Retry-After.
// The numbers come from the environment so CI can raise them.
const WRITE_LIMITER = KIT.limiter('WRITE', 30, 60 * 60 * 1000);
// Reads are limited too, loosely, so one client cannot walk the whole catalogue in a loop.
const READ_LIMITER = KIT.limiter('READ', 240, 60 * 1000);
function json(res, status, body) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
}
function html(res, body) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
}
// Every error carries the request id, so a report can be traced to one request.
function fail(res, status, message) { json(res, status, { error: message, request_id: res.__rid || null }); }
function bad(m) { return Object.assign(new Error(m), { status: 400 }); }
async function readBody(req) {
    if (req.body && typeof req.body === 'object')
        return req.body;
    const chunks = [];
    for await (const c of req)
        chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    if (!raw)
        return {};
    try {
        return JSON.parse(raw);
    }
    catch (e) {
        throw bad('JSON غير صحيح');
    }
}
function parts(req) {
    const u = new URL(String(req.url || '/'), 'http://localhost');
    const clean = u.pathname.replace(/^\/api\/?/, '').replace(/^index\.js\/?/, '');
    return { path: clean.split('/').filter(Boolean), q: Object.fromEntries(u.searchParams.entries()) };
}
let districtCache = null;
async function districtMap() {
    if (!districtCache) {
        const { rows } = await (0, db_1.query)('SELECT name, listings, median_price, mean_price FROM districts');
        districtCache = new Map(rows.map((r) => [r.name, { ...r, median_price: Number(r.median_price), mean_price: Number(r.mean_price) }]));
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
    const { rows: types } = await (0, db_1.query)("SELECT room_type, COUNT(*)::int AS n FROM listings GROUP BY 1 ORDER BY n DESC");
    const { rows: [range] } = await (0, db_1.query)('SELECT COUNT(*)::int AS total, MIN(price)::numeric(10,2) AS min_price, MAX(price)::numeric(10,2) AS max_price, ROUND(AVG(price),2) AS avg_price FROM listings');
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
    if (f.district) {
        params.push(f.district);
        where.push('neighbourhood = $' + params.length);
    }
    if (f.minPrice !== null) {
        params.push(f.minPrice);
        where.push('price >= $' + params.length);
    }
    if (f.maxPrice !== null) {
        params.push(f.maxPrice);
        where.push('price <= $' + params.length);
    }
    if (f.guests) {
        params.push(f.guests);
        where.push('accommodates >= $' + params.length);
    }
    if (f.roomType) {
        params.push(f.roomType);
        where.push('room_type = $' + params.length);
    }
    if (f.superhost) {
        where.push('superhost IS TRUE');
    }
    if (f.search) {
        params.push('%' + f.search + '%');
        where.push('name ILIKE $' + params.length);
    }
    const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const { rows: [count] } = await (0, db_1.query)('SELECT COUNT(*)::int AS n FROM listings' + whereSql, params);
    const offset = (f.page - 1) * f.pageSize;
    const { rows } = await (0, db_1.query)('SELECT * FROM listings' + whereSql + ' ORDER BY ' + C.sortClause(f.sort) + ', id LIMIT ' + f.pageSize + ' OFFSET ' + offset, params);
    const dmap = await districtMap();
    return { total: count.n, page: f.page, page_size: f.pageSize, pages: Math.ceil(count.n / f.pageSize), filters: f, listings: rows.map(r => decorate(r, dmap)) };
}
async function listing(id) {
    if (!/^\d+$/.test(String(id || '')))
        throw bad('رقم عقار غير صحيح');
    const { rows } = await (0, db_1.query)('SELECT * FROM listings WHERE id = $1', [id]);
    if (!rows.length)
        throw Object.assign(new Error('العقار مش موجود'), { status: 404 });
    const dmap = await districtMap();
    const one = decorate(rows[0], dmap);
    const { rows: similar } = await (0, db_1.query)('SELECT * FROM listings WHERE neighbourhood = $1 AND id <> $2 AND price BETWEEN $3 AND $4 ORDER BY ABS(price - $5) LIMIT 4', [one.neighbourhood, one.id, Math.round(one.price * 0.7), Math.round(one.price * 1.3), one.price]);
    return { listing: one, similar: similar.map((r) => decorate(r, dmap)) };
}
async function compare(idsCsv, nights) {
    const ids = C.parseIds(idsCsv);
    if (!ids.length)
        throw bad('اختار عقار واحد على الأقل للمقارنة');
    const n = C.clampInt(nights, 1, 90, 7);
    const { rows } = await (0, db_1.query)('SELECT * FROM listings WHERE id = ANY($1::bigint[])', [ids]);
    const dmap = await districtMap();
    return {
        nights: n,
        listings: ids.map(id => rows.find((r) => String(r.id) === id)).filter((r) => Boolean(r)).map((r) => {
            const d = decorate(r, dmap);
            return { ...d, stay_total: C.stayTotal(d.price, n, d.minimum_nights) };
        })
    };
}
async function shortlistGet(visitor) {
    if (!visitor)
        throw bad('محتاج معرّف الزائر');
    const { rows } = await (0, db_1.query)('SELECT l.* FROM shortlist s JOIN listings l ON l.id = s.listing_id WHERE s.visitor = $1 ORDER BY s.created_at DESC', [String(visitor).slice(0, 60)]);
    const dmap = await districtMap();
    return { listings: rows.map(r => decorate(r, dmap)) };
}
async function shortlistToggle(body) {
    const visitor = String(body.visitor || '').slice(0, 60);
    const id = String(body.listing_id || '');
    if (!visitor)
        throw bad('محتاج معرّف الزائر');
    if (!/^\d+$/.test(id))
        throw bad('رقم عقار غير صحيح');
    // The change and its audit row commit together: a write that cannot be audited is rolled back,
    // so the log cannot miss a change that happened.
    const client = await (0, db_1.getPool)().connect();
    try {
        await client.query('BEGIN');
        const { rows } = await client.query('SELECT 1 FROM shortlist WHERE visitor = $1 AND listing_id = $2', [visitor, id]);
        if (rows.length) {
            await client.query('DELETE FROM shortlist WHERE visitor = $1 AND listing_id = $2', [visitor, id]);
            await AUDIT.record(client, {
                actor: visitor, action: 'remove', entity: 'shortlist', entityId: id,
                ip: body.__ip, requestId: body.__rid, detail: { visitor }
            });
            await client.query('COMMIT');
            return { saved: false };
        }
        await client.query('INSERT INTO shortlist (visitor, listing_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [visitor, id]);
        await AUDIT.record(client, {
            actor: visitor, action: 'add', entity: 'shortlist', entityId: id,
            ip: body.__ip, requestId: body.__rid, detail: { visitor }
        });
        await client.query('COMMIT');
        return { saved: true };
    }
    catch (e) {
        try {
            await client.query('ROLLBACK');
        }
        catch (e2) { /* the connection is already broken */ }
        throw e;
    }
    finally {
        client.release();
    }
}
async function stats() {
    const { rows: districts } = await (0, db_1.query)(`SELECT neighbourhood AS name, COUNT(*)::int AS listings,
            ROUND(AVG(price),0)::int AS avg_price,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY price)::numeric(10,0)::int AS median_price,
            ROUND(AVG(rating)::numeric, 2) AS avg_rating,
            ROUND(AVG(accommodates),1) AS avg_guests
     FROM listings GROUP BY 1 HAVING COUNT(*) >= 5 ORDER BY median_price ASC`);
    const { rows: [overall] } = await (0, db_1.query)(`SELECT COUNT(*)::int AS listings, ROUND(AVG(price),0)::int AS avg_price,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY price)::numeric(10,0)::int AS median_price,
            COUNT(*) FILTER (WHERE superhost)::int AS superhosts,
            ROUND(AVG(availability_365),0)::int AS avg_available_days
     FROM listings`);
    const { rows: rooms } = await (0, db_1.query)(`SELECT room_type, COUNT(*)::int AS listings, ROUND(AVG(price),0)::int AS avg_price
     FROM listings GROUP BY 1 ORDER BY listings DESC`);
    return { overall, districts, rooms };
}
async function handler(req, res) {
    const rid = H.requestId(req);
    const startedAt = process.hrtime.bigint();
    res.__rid = rid;
    H.applyHeaders(res, req, rid);
    if (typeof res.on === 'function')
        res.on('finish', function () { KIT.accessLog(req, res, rid, startedAt); });
    const { path, q } = parts(req);
    const rawPath = new URL(String(req.url || '/'), 'http://localhost').pathname.replace(/\/+$/, '') || '/';
    const method = req.method || 'GET';
    if (method === 'OPTIONS')
        return json(res, 204, {});
    if (method === 'GET' && rawPath === '/status') {
        return html(res, await STATUS_PAGE.render({
            nameEn: 'Sakana property search',
            nameAr: '\u0633\u0643\u0646\u0649 \u2014 \u0627\u0644\u0628\u062d\u062b \u0639\u0646 \u0639\u0642\u0627\u0631',
            repo: 'https://github.com/moamen-altanahy/sakana-search',
            live: process.env.LIVE_URL || 'https://sakana-search.vercel.app',
            staging: process.env.STAGING_URL || '',
            dataPath: '/api/meta',
            cacheText: 'cache: the district aggregates load once per process and are reused by every request',
            auditText: 'admin key on the audit route, write rate limit on the shortlist',
            seedQuery: 'select count(*)::int as n from listings'
        }));
    }
    // the walkthrough recording that has been in the repo since the case study page landed
    if (method === 'GET' && rawPath === '/demo/video') {
        try {
            const body = node_fs_1.default.readFileSync(node_path_1.default.join(ROOT, 'docs', 'walkthrough-video.mp4'));
            res.statusCode = 200;
            res.setHeader('Content-Type', 'video/mp4');
            res.setHeader('Content-Length', body.length);
            res.setHeader('Accept-Ranges', 'none');
            res.setHeader('Cache-Control', 'public, max-age=300');
            res.end(body);
            return;
        }
        catch (e) {
            return json(res, 404, { error: 'the recording is not in this build' });
        }
    }
    // The portfolio reads this at request time, so its numbers cannot drift from the run that
    // produced them. Public and secret-free; the browser only needs this origin allowed.
    if (method === 'GET' && rawPath === '/status.json') {
        try {
            // No database call here on purpose: the portfolio reads this on every page view, and the
            // numbers are the CI record. /api/health runs the live check.
            const payload = await KIT.statusPayload({});
            res.setHeader('Access-Control-Allow-Origin', 'https://moamen-altanahy.github.io');
            res.setHeader('Vary', 'Origin');
            return json(res, 200, payload);
        }
        catch (e) {
            return json(res, 503, { error: 'status is not available right now' });
        }
    }
    if (method === 'GET' && rawPath === '/demo')
        return html(res, DEMO_PAGE.page({ name: 'Sakana property search', nameAr: 'سكنى - عرض تجريبي موجّه', repo: 'https://github.com/moamen-altanahy/sakana-search' }));
    if (method === 'GET' && path.length <= 1 && STATIC_FILES[path[0] || ''] && serveStatic(res, path[0] || ''))
        return;
    try {
        if (!path.length)
            return json(res, 200, { ok: true, app: 'sakana' });
        if (path[0] === 'health') {
            const health = await KIT.healthPayload({ db: () => (0, db_1.query)('select 1') });
            return json(res, health.ok ? 200 : 503, health);
        }
        if (path[0] === 'status' && method === 'GET') {
            // The 24-hour error count needs the sink table to exist; create it on first use rather than
            // depending on a provisioning step that production never ran.
            try {
                await (0, db_1.query)(`CREATE TABLE IF NOT EXISTS error_events (id bigserial PRIMARY KEY, ts timestamptz NOT NULL DEFAULT now(), kind text, message text, url text, request_id text)`);
            }
            catch (e) { /* the count below stays null and says so */ }
            const health = await KIT.healthPayload({ db: () => (0, db_1.query)('select 1') });
            return json(res, 200, await KIT.statusPayload({ health: health, query: db_1.query }));
        }
        if (method === 'GET' && path[0] !== 'health' && path[0] !== 'status' && path[0] !== 'errors' && path[0] !== 'audit') {
            const budget = READ_LIMITER.check('read:' + H.clientKey(req));
            if (!budget.ok) {
                res.setHeader('Retry-After', String(budget.retryAfter));
                return json(res, 429, { error: '\u062a\u0639\u062f\u064a\u062a \u0627\u0644\u062d\u062f\u060c \u0627\u0633\u062a\u0646\u0649 \u0634\u0648\u064a\u0629', retry_after_seconds: budget.retryAfter, request_id: rid });
            }
        }
        if (path[0] === 'errors' && path[1] === 'summary' && method === 'GET') {
            try {
                return json(res, 200, { count: await KIT.errorCount24h(db_1.query) });
            }
            catch (e) {
                return json(res, 200, { count: null });
            }
        }
        if (path[0] === 'errors' && method === 'POST') {
            const body = await readBody(req);
            if (!body.message)
                return fail(res, 400, '\u0645\u062d\u062a\u0627\u062c \u0646\u0635 \u0627\u0644\u062e\u0637\u0623');
            await KIT.recordError(db_1.query, { ...body, userAgent: req.headers['user-agent'], requestId: rid });
            return json(res, 202, { stored: true });
        }
        if (path[0] === 'audit' && path[1] === 'summary' && method === 'GET') {
            // Public and redacted on purpose: a stranger can see that every write is recorded without
            // holding the admin key. The rows themselves stay shut.
            // summary() takes a db object with a query method, like recent() below it, not the
            // function itself: passing the function made every read of this route a 500.
            return json(res, 200, await AUDIT.summary({ query: db_1.query }));
        }
        if (path[0] === 'audit' && method === 'GET') {
            // Staff only, and shut when no key is configured: an unset setting is not an open door.
            if (!AUDIT.adminConfigured()) {
                return json(res, 401, { error: '\u0633\u062c\u0644 \u0627\u0644\u062a\u062f\u0642\u064a\u0642 \u0645\u0642\u0641\u0648\u0644: \u0645\u0641\u062a\u0627\u062d \u0627\u0644\u0645\u0633\u0624\u0648\u0644 \u063a\u064a\u0631 \u0645\u0636\u0628\u0648\u0637 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u062e\u0627\u062f\u0645', request_id: rid });
            }
            if (!AUDIT.isAdmin(req)) {
                return json(res, 401, { error: '\u0633\u062c\u0644 \u0627\u0644\u062a\u062f\u0642\u064a\u0642 \u0644\u0644\u0645\u0633\u0624\u0648\u0644\u064a\u0646 \u0628\u0633 (X-Admin-Key)', request_id: rid });
            }
            return json(res, 200, { entries: await AUDIT.recent({ query: db_1.query }, Number(q.limit)) });
        }
        if (path[0] === 'limits' && method === 'GET') {
            // The limits the app enforces, read from the database the seed fills.
            let rows = [];
            try {
                ({ rows } = await (0, db_1.query)('SELECT key, value, note_ar, note_en FROM company_limits ORDER BY key'));
            }
            catch (e) {
                rows = [];
            }
            if (rows.length)
                return json(res, 200, { source: 'database', limits: rows });
            return json(res, 200, { source: 'configuration', limits: [
                    { key: 'page_size', value: C.PAGE_SIZE, note_en: 'listings per page' },
                    { key: 'max_compare', value: C.MAX_COMPARE, note_en: 'listings in one comparison' },
                    { key: 'max_price', value: 1000000, note_en: 'highest price a filter accepts' }
                ] });
        }
        if (path[0] === 'meta')
            return json(res, 200, await meta());
        if (path[0] === 'listings')
            return json(res, 200, await listings(q));
        if (path[0] === 'listing')
            return json(res, 200, await listing(q.id));
        if (path[0] === 'compare')
            return json(res, 200, await compare(q.ids, q.nights));
        if (path[0] === 'stats')
            return json(res, 200, H.pickSection(await stats(), q.section));
        if (path[0] === 'shortlist' && method === 'GET')
            return json(res, 200, await shortlistGet(q.visitor));
        if (path[0] === 'shortlist' && method === 'POST') {
            const budget = WRITE_LIMITER.check('shortlist:' + H.clientKey(req));
            if (!budget.ok) {
                res.setHeader('Retry-After', String(budget.retryAfter));
                return json(res, 429, { error: '\u062a\u0639\u062f\u064a\u062a \u0627\u0644\u062d\u062f\u060c \u0627\u0633\u062a\u0646\u0649 \u0634\u0648\u064a\u0629', retry_after_seconds: budget.retryAfter, request_id: rid });
            }
            return json(res, 200, await shortlistToggle(Object.assign({ __rid: rid, __ip: H.clientKey(req) }, await readBody(req))));
        }
        return fail(res, 404, 'المسار غير موجود');
    }
    catch (e) {
        const err = e;
        const status = err.status || 500;
        if (status === 500)
            console.error(e);
        return fail(res, status, status === 500 ? 'حصل خطأ في السيرفر، جرب تاني' : err.message);
    }
}
module.exports = handler;
