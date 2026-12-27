import * as H from '../src/lib/hardening';

// This suite is about what the app does with no usable database, and CI runs it with a real one
// configured. Pin an unusable URL before the handler loads, so the behaviour under test is the
// behaviour the environment would otherwise decide.
const savedDatabaseUrl = process.env.DATABASE_URL;
process.env.DATABASE_URL = 'postgres://nobody:nobody@127.0.0.1:1/none';

import handlerModule = require('../src/api/index');
// The handler is typed against Node's real request and response; this suite passes hand-built
// stand-ins for the parts it touches, so the call sites are typed loosely on purpose.
const handler = handlerModule as unknown as (req: any, res: any) => Promise<void>;

// The fakes stand in for the pieces of Node's request and response the handler touches, so the
// suite can call it without a socket.
function fakeRes(): any {
  const headers = {};
  return {
    headers,
    statusCode: 0,
    body: null,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    end(b) { this.body = b ? JSON.parse(b) : null; },
  };
}

function fakeReq(over?: any): any {
  return Object.assign({ method: 'GET', url: '/api/health', headers: {}, socket: { remoteAddress: '10.0.0.1' } }, over || {});
}

test('every response carries the security headers and a request id', async () => {
  const res = fakeRes();
  await handler(fakeReq(), res);
  // Health now asks the database: with no DATABASE_URL in a unit run it answers 503 and says why.
  expect(res.statusCode === 200 || res.statusCode === 503).toBeTruthy();
  if (res.statusCode === 503) expect(res.body.checks.db.ok).toBe(false);
  expect(res.headers['x-content-type-options']).toBe('nosniff');
  expect(res.headers['x-frame-options']).toBe('DENY');
  expect(res.headers['referrer-policy']).toBe('no-referrer');
  expect(res.headers['strict-transport-security']).toMatch(/max-age=/);
  expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{32}$/);
});

test('an incoming request id is echoed back', async () => {
  const res = fakeRes();
  await handler(fakeReq({ headers: { 'x-request-id': 'abc-123-XYZ' } }), res);
  expect(res.headers['x-request-id']).toBe('abc-123-XYZ');
});

test('a malformed request id is replaced, not trusted', async () => {
  const res = fakeRes();
  await handler(fakeReq({ headers: { 'x-request-id': 'x' } }), res);
  expect(res.headers['x-request-id']).not.toBe('x');
  expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{32}$/);
});

test('an error answer carries the same request id', async () => {
  const res = fakeRes();
  await handler(fakeReq({ url: '/api/nope' }), res);
  expect(res.statusCode).toBe(404);
  expect(res.body.request_id).toBe(res.headers['x-request-id']);
});

test('cors is answered for the app origin and refused for a foreign one', async () => {
  const own = fakeRes();
  await handler(fakeReq({ headers: { origin: 'https://sakana-search.vercel.app' } }), own);
  expect(own.headers['access-control-allow-origin']).toBe('https://sakana-search.vercel.app');

  const foreign = fakeRes();
  await handler(fakeReq({ headers: { origin: 'https://evil.example' } }), foreign);
  expect(foreign.headers['access-control-allow-origin']).toBe(undefined);
  expect(foreign.headers.vary).toBe('Origin');
});

test('the write budget allows 30 an hour and then answers 429', () => {
  const limiter = new H.WindowLimiter(30, 3600 * 1000);
  for (let i = 0; i < 30; i += 1) expect(limiter.check('1.2.3.4').ok).toBe(true);
  const blocked = limiter.check('1.2.3.4');
  expect(blocked.ok).toBe(false);
  expect(blocked.retryAfter > 0 && blocked.retryAfter <= 3600).toBeTruthy();
  expect(limiter.check('5.6.7.8').ok).toBe(true);
});

test('a section request returns one part of the payload', () => {
  const data = { overall: { listings: 4 }, districts: [1], rooms: [2] };
  expect(H.pickSection(data, 'overall')).toEqual({ overall: { listings: 4 } });
  expect(H.pickSection(data, '')).toEqual(data);
});

test('an unknown section is a 400 that lists the sections that exist', () => {
  expect(() => H.pickSection({ overall: {}, rooms: [] }, 'nope')).toThrow(/unknown section/);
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
  expect(res.statusCode).toBe(200);
  expect(res.headers['content-type']).toMatch(/text\/html/);
  expect(String(res.body)).toMatch(/upgrade-badge/);
});

test('the script and the stylesheet are served too', async () => {
  const js = rawRes();
  await handler(fakeReq({ url: '/ui.js' }), js);
  expect(js.statusCode).toBe(200);
  expect(js.headers['content-type']).toMatch(/javascript/);

  const css = rawRes();
  await handler(fakeReq({ url: '/styles.css' }), css);
  expect(css.statusCode).toBe(200);
  expect(css.headers['content-type']).toMatch(/text\/css/);
});

test('health names the dependency that failed instead of failing silently', async () => {
  // The failure path needs no database, and CI does provide one, so this test removes it for the
  // call instead of depending on how the environment happens to be set.
  const res = fakeRes();
  await handler(fakeReq(), res);
  expect(res.body.ok).toBe(false);
  expect(res.body.checks.db.ok).toBe(false);
  expect(String(res.body.checks.db.error)).toMatch(/DATABASE_URL|ECONNREFUSED|connect/i);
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
    expect(res.statusCode).toBe(200);
    expect(res.body.ci.generated).toBe(false);
    expect(res.body.live).toBeTruthy();
  } finally {
    if (previous === undefined) delete process.env.STATUS_FILE; else process.env.STATUS_FILE = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the status page is served at /status with the nine sections', async () => {
  const res = fakeRes();
  res.end = function (b) { this.raw = b; };
  await handler(fakeReq({ url: '/status' }), res);
  expect(res.statusCode).toBe(200);
  expect(res.headers['content-type']).toMatch(/text\/html/);
  expect(res.raw).toMatch(/Security/);
  expect(res.raw).toMatch(/CI\/CD and staging/);
  expect(res.raw).toMatch(/Seed data and limits/);
  expect((res.raw.match(/<tr>/g) || []).length).toBe(9);
});

test('the guided demo is served at /demo and calls the live API', async () => {
  const res = fakeRes();
  res.end = function (b) { this.raw = b; };
  await handler(fakeReq({ url: '/demo' }), res);
  expect(res.statusCode).toBe(200);
  expect(res.headers['content-type']).toMatch(/text\/html/);
  expect(res.raw).toMatch(/guided demo/);
  expect(res.raw).toMatch(/\/api\/audit/);
});

test('a browser error report is rejected when it carries no message', async () => {
  const res = fakeRes();
  res.end = function (b) { this.body = b ? JSON.parse(b) : null; };
  await handler(fakeReq({ method: 'POST', url: '/api/errors', body: {} }), res);
  expect(res.statusCode).toBe(400);
});

afterAll(() => {
  if (savedDatabaseUrl !== undefined) process.env.DATABASE_URL = savedDatabaseUrl;
});
