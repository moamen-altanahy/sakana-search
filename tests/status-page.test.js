'use strict';
// The status page is the record of the standard, so its shape is tested: nine rows, the staging
// host named, and a row that has no evidence reading Pending instead of green.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const page = require('../lib/status-page');

function withStatusFile(contents, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakana-page-'));
  const file = path.join(dir, 'status.json');
  fs.writeFileSync(file, JSON.stringify(contents));
  const previous = process.env.STATUS_FILE;
  process.env.STATUS_FILE = file;
  return Promise.resolve(fn()).finally(() => {
    if (previous === undefined) delete process.env.STATUS_FILE; else process.env.STATUS_FILE = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

const base = {
  nameEn: 'Sakana', nameAr: 'سكنى', repo: 'https://github.com/moamen-altanahy/sakana-search',
  live: 'https://sakana-search.vercel.app', dbCheck: async () => true
};

test('the page carries one row per item of the standard', async () => {
  await withStatusFile({ generated: false }, async () => {
    const html = await page.render({ ...base, staging: '' });
    assert.equal((html.match(/<tr>/g) || []).length, 9);
  });
});

test('a row without evidence reads Pending and says why', async () => {
  await withStatusFile({ generated: false }, async () => {
    const html = await page.render({ ...base, staging: '' });
    assert.match(html, /Pending: the staging deployment does not exist yet/);
    assert.match(html, /Pending: the end-to-end run has not yet proven the refusal and the audit row/);
  });
});

test('the numbers on the page are the ones in the status file', async () => {
  await withStatusFile({
    generated: true, runId: '123', runUrl: 'https://github.com/x/y/actions/runs/123', branch: 'main', commit: 'abcdef1234',
    tests: { total: 41, failed: 0 }, coverage: { lines: 71.4 }, load: { p95Ms: 23.5, requests: 300 },
    security: { proven: true }, restore: { proven: true, tables: 5 }
  }, async () => {
    const html = await page.render({ ...base, staging: '' });
    assert.match(html, /41 passing/);
    assert.match(html, /71\.4% of lines/);
    assert.match(html, /p95 23\.5 ms over 300 requests/);
    assert.match(html, /5 tables matched row for row/);
    assert.match(html, /run 123/);
  });
});

test('the staging row names the host, and warns only where the host sleeps', async () => {
  assert.match(page.stagingText('https://sakana-staging.onrender.com'), /on <code>sakana-staging\.onrender\.com<\/code>/);
  assert.match(page.stagingText('https://sakana-staging.onrender.com'), /this host sleeps when idle/);
  const vercel = page.stagingText('https://sakana-staging.vercel.app');
  assert.match(vercel, /on <code>sakana-staging\.vercel\.app<\/code>/);
  assert.doesNotMatch(vercel, /sleeps when idle/);
  assert.match(page.stagingText(''), /^Pending: the staging deployment does not exist yet/);
  // No host may be printed when no host serves it.
  assert.doesNotMatch(page.stagingText(''), /https?:\/\//);
});

test('a security row that has not been proven stays Pending even with numbers present', async () => {
  await withStatusFile({ generated: true, tests: { total: 10 }, coverage: { lines: 50 }, security: { proven: false } }, async () => {
    const html = await page.render({ ...base, staging: '' });
    assert.match(html, /Pending: the end-to-end run has not yet proven/);
    assert.match(html, /restore drill: Pending - the drill has not passed in a run yet/);
    assert.match(html, /Pending: the row count could not be read from the database/);
  });
});

test('a run with a failing test does not show a green tests row', async () => {
  await withStatusFile({ generated: true, tests: { total: 33, failed: 3 }, coverage: { lines: 80 } }, async () => {
    const html = await page.render({ ...base, staging: '' });
    assert.match(html, /33 passing, 3 failing/);
    assert.match(html, /<td class="v bad">33 passing, 3 failing/);
  });
});
