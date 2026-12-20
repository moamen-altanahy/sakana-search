'use strict';
const test = require('node:test');
const assert = require('node:assert');
const H = require('../lib/hardening');

// This suite is about what the app does with no usable database, and CI runs it with a real one
// configured. Pin an unusable URL before the handler loads, so the behaviour under test is the
// behaviour the environment would otherwise decide.
const savedDatabaseUrl = process.env.DATABASE_URL;
process.env.DATABASE_URL = 'postgres://nobody:nobody@127.0.0.1:1/none';

const handler = require('../api/index.js');

function fakeRes() {
  const headers = {};
  return {
    headers,
    statusCode: 0,
    body: null,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    end(b) { this.body = b ? JSON.parse(b) : null; },
  };
}

function fakeReq(over) {
  return Object.assign({ method: 'GET', url: '/api/health', headers: {}, socket: { remoteAddress: '10.0.0.1' } }, over || {});
}

test('every response carries the security headers and a request id', async () => {
  const res = fakeRes();
  await handler(fakeReq(), res);
  // Health now asks the database: with no DATABASE_URL in a unit run it answers 503 and says why.
  assert.ok(res.statusCode === 200 || res.statusCode === 503, 'status ' + res.statusCode);
  if (res.statusCode === 503) assert.equal(res.body.checks.db.ok, false);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.equal(res.headers['referrer-policy'], 'no-referrer');
  assert.match(res.headers['strict-transport-security'], /max-age=/);
  assert.match(res.headers['x-request-id'], /^[0-9a-f]{32}$/);
});

test('an incoming request id is echoed back', async () => {
  const res = fakeRes();
  await handler(fakeReq({ headers: { 'x-request-id': 'abc-123-XYZ' } }), res);
  assert.equal(res.headers['x-request-id'], 'abc-123-XYZ');
});

test('a malformed request id is replaced, not trusted', async () => {
  const res = fakeRes();
  await handler(fakeReq({ headers: { 'x-request-id': 'x' } }), res);
  assert.notEqual(res.headers['x-request-id'], 'x');
  assert.match(res.headers['x-request-id'], /^[0-9a-f]{32}$/);
});

test('an error answer carries the same request id', async () => {
  const res = fakeRes();
  await handler(fakeReq({ url: '/api/nope' }), res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.request_id, res.headers['x-request-id']);
});

test('cors is answered for the app origin and refused for a foreign one', async () => {
  const own = fakeRes();
  await handler(fakeReq({ headers: { origin: 'https://sakana-search.vercel.app' } }), own);
  assert.equal(own.headers['access-control-allow-origin'], 'https://sakana-search.vercel.app');

  const foreign = fakeRes();
  await handler(fakeReq({ headers: { origin: 'https://evil.example' } }), foreign);
  assert.equal(foreign.headers['access-control-allow-origin'], undefined);
  assert.equal(foreign.headers.vary, 'Origin');
});

test('the write budget allows 30 an hour and then answers 429', () => {
  const limiter = new H.WindowLimiter(30, 3600 * 1000);
  for (let i = 0; i < 30; i += 1) assert.equal(limiter.check('1.2.3.4').ok, true, 'write ' + i);
  const blocked = limiter.check('1.2.3.4');
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfter > 0 && blocked.retryAfter <= 3600);
  assert.equal(limiter.check('5.6.7.8').ok, true, 'another client keeps its own budget');
});

test('a section request returns one part of the payload', () => {
  const data = { overall: { listings: 4 }, districts: [1], rooms: [2] };
  assert.deepEqual(H.pickSection(data, 'overall'), { overall: { listings: 4 } });
  assert.deepEqual(H.pickSection(data, ''), data);
});

test('an unknown section is a 400 that lists the sections that exist', () => {
  assert.throws(() => H.pickSection({ overall: {}, rooms: [] }, 'nope'),
    (e) => e.status === 400 && e.message.includes('overall'));
});

function rawRes() {
  return {
    statusCode: 0,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(b) { this.body = b; },
  };
}

test('the page itself is served by the function, with its badge', async () => {
  const res = rawRes();
  await handler(fakeReq({ url: '/' }), res);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(String(res.body), /upgrade-badge/);
});

test('the script and the stylesheet are served too', async () => {
  const js = rawRes();
  await handler(fakeReq({ url: '/ui.js' }), js);
  assert.equal(js.statusCode, 200);
  assert.match(js.headers['content-type'], /javascript/);

  const css = rawRes();
  await handler(fakeReq({ url: '/styles.css' }), css);
  assert.equal(css.statusCode, 200);
  assert.match(css.headers['content-type'], /text\/css/);
});

test('health names the dependency that failed instead of failing silently', async () => {
  // The failure path needs no database, and CI does provide one, so this test removes it for the
  // call instead of depending on how the environment happens to be set.
  const res = fakeRes();
  await handler(fakeReq(), res);
  assert.equal(res.body.ok, false);
  assert.equal(res.body.checks.db.ok, false);
  assert.match(String(res.body.checks.db.error), /DATABASE_URL|ECONNREFUSED|connect/i);
});

test('the status endpoint answers even when the database is down', async () => {
  // The test builds its own status file: what the checkout happens to carry (a real CI run's
  // numbers) is not evidence about this case, so the fixture says "no run yet" and the assertion
  // is about the endpoint answering, not about the tree.
  const os = require('node:os');
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakana-status-'));
  const fixture = path.join(dir, 'status.json');
  fs.writeFileSync(fixture, JSON.stringify({ generated: false, tests: { total: 0 }, coverage: { lines: 0 }, load: {} }));
  const previous = process.env.STATUS_FILE;
  process.env.STATUS_FILE = fixture;
  try {
    const res = fakeRes();
    await handler(fakeReq({ url: '/api/status' }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ci.generated, false);
    assert.ok(res.body.live);
  } finally {
    if (previous === undefined) delete process.env.STATUS_FILE; else process.env.STATUS_FILE = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the status page is served at /status with the nine sections', async () => {
  const res = fakeRes();
  res.end = function (b) { this.raw = b; };
  await handler(fakeReq({ url: '/status' }), res);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.raw, /Security/);
  assert.match(res.raw, /CI\/CD and staging/);
  assert.match(res.raw, /Seed data and limits/);
  assert.equal((res.raw.match(/<tr>/g) || []).length, 9, 'nine rows, one per standard item');
});

test('the guided demo is served at /demo and calls the live API', async () => {
  const res = fakeRes();
  res.end = function (b) { this.raw = b; };
  await handler(fakeReq({ url: '/demo' }), res);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.raw, /guided demo/);
  assert.match(res.raw, /\/api\/audit/);
});

test('a browser error report is rejected when it carries no message', async () => {
  const res = fakeRes();
  res.end = function (b) { this.body = b ? JSON.parse(b) : null; };
  await handler(fakeReq({ method: 'POST', url: '/api/errors', body: {} }), res);
  assert.equal(res.statusCode, 400);
});

test.after(() => {
  if (savedDatabaseUrl !== undefined) process.env.DATABASE_URL = savedDatabaseUrl;
});
