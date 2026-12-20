// End-to-end checks against a running deployment: the same requests a browser makes, over HTTP.
// BASE_URL=http://127.0.0.1:3000 node tests/api.e2e.mjs      (default: the local server)
// Prints "RESULT: N passed, M failed" so the status file can read the count from this log.
const BASE = (process.env.BASE_URL || process.env.API || 'http://127.0.0.1:3000').replace(/\/$/, '');
let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log('ok   ' + name);
  } else {
    failed++;
    failures.push(name + (detail ? ' :: ' + detail : ''));
    console.log('FAIL ' + name + (detail ? ' :: ' + detail : ''));
  }
}

async function get(path) {
  const res = await fetch(BASE + path);
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch (e) {
    body = null;
  }
  return { status: res.status, headers: res.headers, body, text };
}

async function post(path, payload, raw) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: raw === undefined ? JSON.stringify(payload) : raw
  });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch (e) {
    body = null;
  }
  return { status: res.status, headers: res.headers, body, text };
}

const main = async () => {
  const health = await get('/api/health');
  check('health answers 200 without a login', health.status === 200, 'status ' + health.status);
  check('health reports a database check', !!(health.body && health.body.checks && health.body.checks.db), JSON.stringify(health.body && health.body.checks));
  check('health says ok', !!(health.body && health.body.ok === true), JSON.stringify(health.body));
  check('health carries a request id header', !!health.headers.get('x-request-id'));
  check('responses carry the security headers', health.headers.get('x-content-type-options') === 'nosniff' && health.headers.get('x-frame-options') === 'DENY');

  const status = await get('/api/status');
  check('status endpoint answers 200', status.status === 200, 'status ' + status.status);
  check('status carries a ci block', !!(status.body && status.body.ci), JSON.stringify(status.body && Object.keys(status.body)));
  check('status carries the live health', !!(status.body && status.body.live && status.body.live.status), JSON.stringify(status.body && status.body.live));
  check('status carries the what-is-new list', !!(status.body && Array.isArray(status.body.whatsNew)));

  const page = await get('/status');
  check('the status page is served as HTML', page.status === 200 && /text\/html/.test(page.headers.get('content-type') || ''), page.headers.get('content-type'));
  check('the status page carries the nine sections', (page.text.match(/<tr>/g) || []).length === 9, String((page.text.match(/<tr>/g) || []).length));
  const statusJson = await fetch(BASE + '/status.json', { headers: { Origin: 'https://moamen-altanahy.github.io' } });
  check('status.json allows the portfolio origin', statusJson.status === 200 && statusJson.headers.get('access-control-allow-origin') === 'https://moamen-altanahy.github.io', statusJson.status + ' ' + statusJson.headers.get('access-control-allow-origin'));

  check('the status page names the staging host', /staging:/i.test(page.text) && /(vercel\.app|not deployed yet)/i.test(page.text));

  const meta = await get('/api/meta');
  check('meta lists the catalogue', meta.status === 200 && meta.body && meta.body.total > 0, JSON.stringify(meta.body && meta.body.total));
  check('meta lists districts', meta.body && Array.isArray(meta.body.districts) && meta.body.districts.length > 0);
  const district = meta.body && meta.body.districts && meta.body.districts[0] ? meta.body.districts[0].name : null;

  const list = await get('/api/listings' + (district ? '?district=' + encodeURIComponent(district) : ''));
  check('listings answer a page of results', list.status === 200 && list.body && list.body.listings.length > 0, 'status ' + list.status);
  check('listings respect the page size', list.body && list.body.listings.length <= list.body.page_size);
  check('listings report a total', list.body && typeof list.body.total === 'number');

  const sorted = await get('/api/listings?sort=price_asc');
  const prices = (sorted.body && sorted.body.listings ? sorted.body.listings : []).map((l) => Number(l.price));
  const ascending = prices.every((p, i) => i === 0 || prices[i - 1] <= p);
  check('the price sort really sorts', ascending, prices.slice(0, 5).join(','));

  const empty = await get('/api/listings?district=No%20Such%20District');
  check('an impossible filter returns an empty page, not an error', empty.status === 200 && empty.body && empty.body.total === 0 && empty.body.listings.length === 0, JSON.stringify(empty.body && empty.body.total));

  const badSort = await get('/api/listings?sort=drop%20table');
  check('a sort outside the whitelist falls back instead of failing', badSort.status === 200 && badSort.body && badSort.body.listings.length > 0, 'status ' + badSort.status);

  const first = list.body && list.body.listings && list.body.listings[0];
  if (first) {
    const one = await get('/api/listing?id=' + first.id);
    check('one listing answers with its record', one.status === 200 && one.body && one.body.listing && String(one.body.listing.id) === String(first.id));
    check('one listing carries similar listings', one.body && Array.isArray(one.body.similar));

    const compare = await get('/api/compare?ids=' + first.id + '&nights=3');
    check('compare answers for one listing', compare.status === 200 && compare.body && compare.body.listings.length === 1);
    check('compare computes the stay total', compare.body && compare.body.listings[0] && typeof compare.body.listings[0].stay_total === 'number');
  }

  const badId = await get('/api/listing?id=abc');
  check('a non numeric listing id is rejected with 400', badId.status === 400, 'status ' + badId.status);
  const missing = await get('/api/listing?id=99999999');
  check('an unknown listing id answers 404', missing.status === 404, 'status ' + missing.status);
  const emptyCompare = await get('/api/compare?ids=');
  check('compare without ids is rejected with 400', emptyCompare.status === 400, 'status ' + emptyCompare.status);

  const visitor = 'e2e-' + Date.now();
  const add = await post('/api/shortlist', { visitor, listing_id: first ? first.id : '1' });
  check('saving a listing answers saved true', add.status === 200 && add.body && add.body.saved === true, JSON.stringify(add.body));
  const saved = await get('/api/shortlist?visitor=' + visitor);
  check('the saved list reads back', saved.status === 200 && saved.body && saved.body.listings.length === 1);
  const remove = await post('/api/shortlist', { visitor, listing_id: first ? first.id : '1' });
  check('saving it again removes it', remove.status === 200 && remove.body && remove.body.saved === false);

  const badJson = await post('/api/shortlist', null, '{not json');
  check('broken JSON is rejected with 400', badJson.status === 400, 'status ' + badJson.status);
  const badVisitor = await get('/api/shortlist');
  check('a missing visitor id is rejected with 400', badVisitor.status === 400, 'status ' + badVisitor.status);

  const reported = await post('/api/errors', { message: 'e2e probe', stack: 'at e2e', url: BASE + '/', requestId: 'e2e' });
  check('a browser error is accepted for storage', reported.status === 202 || reported.status === 200, 'status ' + reported.status);
  const summary = await get('/api/errors/summary');
  check('the error summary counts the stored row', summary.status === 200 && summary.body && summary.body.count >= 1, JSON.stringify(summary.body));
  const emptyError = await post('/api/errors', {});
  check('an empty error report is rejected with 400', emptyError.status === 400, 'status ' + emptyError.status);

  // SECURITY: the audit route refuses without the key, records the write that just happened, and
  // the table itself refuses UPDATE and DELETE. The three together are the proof the status row needs.
  const adminKey = process.env.ADMIN_KEY || 'e2e-admin-key';
  const auditClosed = await get('/api/audit');
  check('the audit log refuses a caller without the admin key', auditClosed.status === 401, 'status ' + auditClosed.status);
  const auditWrong = await fetch(BASE + '/api/audit', { headers: { 'x-admin-key': 'not-the-key' } });
  check('the audit log refuses a wrong key', auditWrong.status === 401, 'status ' + auditWrong.status);
  const auditOpen = await fetch(BASE + '/api/audit', { headers: { 'x-admin-key': adminKey } });
  const auditBody = auditOpen.status === 200 ? await auditOpen.json() : { entries: [] };
  check('the audit log answers the admin key', auditOpen.status === 200, 'status ' + auditOpen.status);
  const auditRow = (auditBody.entries || []).find((r) => r.entity === 'shortlist' && String(r.entity_id) === String(first ? first.id : '1'));
  check('the write above left an audit row', !!auditRow, JSON.stringify((auditBody.entries || []).slice(0, 2)));
  check('the audit row carries who, when, from where and which request',
    !!auditRow && !!auditRow.actor && !!auditRow.at && !!auditRow.ip && !!auditRow.request_id,
    auditRow ? JSON.stringify({ actor: auditRow.actor, at: auditRow.at, ip: auditRow.ip, rid: auditRow.request_id }) : 'no row');

  // The trigger is what makes the log immutable; it can only be checked against the database.
  if (process.env.DATABASE_URL) {
    const { Client } = await import('pg');
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    try {
      let updateRefused = false;
      let deleteRefused = false;
      try { await db.query("update audit_log set actor = 'tampered'"); } catch (e) { updateRefused = /append-only/.test(String(e.message)); }
      try { await db.query('delete from audit_log'); } catch (e) { deleteRefused = /append-only/.test(String(e.message)); }
      check('the audit table refuses UPDATE', updateRefused);
      check('the audit table refuses DELETE', deleteRefused);
    } finally {
      await db.end();
    }
  } else {
    check('the audit table trigger was checked against the database', false, 'DATABASE_URL is not set, so the trigger was not proven');
  }
  if (auditRow && auditRow.request_id && auditClosed.status === 401) {
    console.log('SECURITY: refusal proven and audit row present');
  }

  const demo = await get('/demo');
  check('the guided demo is served as HTML', demo.status === 200 && /text\/html/.test(demo.headers.get('content-type') || ''), 'status ' + demo.status);
  check('the guided demo probes the audit route and the catalogue', /\/api\/audit/.test(demo.text) && /\/api\/meta/.test(demo.text));

  const notFound = await get('/api/does-not-exist');
  check('an unknown route answers 404 with a request id', notFound.status === 404 && notFound.body && !!notFound.body.request_id);

  const root = await get('/');
  check('the app page is served', root.status === 200 && /<html/i.test(root.text));

  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  if (failures.length) {
    console.log('FAILURES:\n' + failures.join('\n'));
    process.exit(1);
  }
};

main().catch((e) => {
  console.log('e2e crashed: ' + (e && e.stack ? e.stack : e));
  console.log(`RESULT: ${passed} passed, ${failed + 1} failed`);
  process.exit(1);
});
