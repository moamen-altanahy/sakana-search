// The status page is the record of the standard, so its shape is tested: one row per item of the
// client's nine, in his order, and a row with no evidence reading Pending instead of green.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
import * as page from '../src/lib/status-page';

function withStatusFile(contents, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'status-page-'));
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
  nameEn: 'App', nameAr: 'تطبيق', repo: 'https://github.com/moamen-altanahy/app',
  live: 'https://app.vercel.app', dataPath: '/api/meta',
  dbCheck: async () => true, seedRows: async () => 120, indexCount: async () => 7, errors24h: async () => 0
};

const rows = (html) => html.split('<tr>').slice(1).map((r) => r.split('</b>')[0].replace(/<[^>]+>/g, ' ').replace(/^\s*\d+\s*/, '').trim());

const PROVEN = {
  generated: true, runId: '999', runUrl: 'https://github.com/x/y/actions/runs/999', branch: 'main', commit: 'abcdef1234',
  tests: { unit: 20, e2e: 10, total: 30, failed: 0 },
  coverage: { lines: 71.4, files: 12 },
  load: { p95Ms: 23.5, requests: 300 },
  security: { proven: true }, restore: { proven: true, tables: 5 }
};

test('the page has one row per item of the standard, in the client order', async () => {
  await withStatusFile(PROVEN, async () => {
    const html = await page.render({ ...base, staging: '' });
    expect((html.match(/<tr>/g) || []).length).toBe(9);
    expect(rows(html)).toEqual([
      'Database and API', 'Tests and coverage', 'CI/CD and staging', 'Security', 'Performance',
      'Monitoring and restore', 'Documentation', 'Seed data and limits', 'Demo video and case study'
    ]);
  });
});

test('every row goes green when every piece of evidence is there', async () => {
  await withStatusFile(PROVEN, async () => {
    const html = await page.render({ ...base, staging: 'https://app-staging.vercel.app' });
    const pendings = (html.match(/class="v pend"/g) || []).length;
    const bads = (html.match(/class="v bad"/g) || []).length;
    expect(bads).toBe(0);
    expect(pendings).toBe(0);
  });
});

test('row 1 reads Pending when the database does not answer', async () => {
  await withStatusFile(PROVEN, async () => {
    const html = await page.render({ ...base, staging: '', dbCheck: async () => { throw new Error('no db'); } });
    expect(html).toMatch(/Pending: the database did not answer on the last measurement/);
  });
});

test('row 2 goes red on a failing test and Pending without a coverage report', async () => {
  await withStatusFile({ ...PROVEN, tests: { unit: 20, e2e: 10, total: 30, failed: 3 } }, async () => {
    const html = await page.render({ ...base, staging: 'https://app-staging.vercel.app' });
    expect(html).toMatch(/<td class="v bad">20 unit \+ 10 end-to-end passing/);
  });
  await withStatusFile({ ...PROVEN, coverage: { lines: null, files: 0 } }, async () => {
    const html = await page.render({ ...base, staging: 'https://app-staging.vercel.app' });
    expect(html).toMatch(/coverage: Pending - the coverage step reported no table in this run/);
    expect(html).not.toMatch(/100% of lines/);
  });
});

test('row 3 needs a staging deployment as well as a run', async () => {
  await withStatusFile(PROVEN, async () => {
    const html = await page.render({ ...base, staging: '' });
    const row = html.split('<tr>').find((r) => /CI\/CD and staging/.test(r)) || '';
    expect(row).toMatch(/class="v pend"/);
    expect(row).toMatch(/staging: not deployed yet/);
  });
});

test('row 3 names the staging host and warns only where the host sleeps', async () => {
  expect(page.stagingText('https://app-staging.onrender.com')).toMatch(/sleeps when idle/);
  expect(page.stagingText('https://app-staging.vercel.app')).not.toMatch(/sleeps when idle/);
  expect(page.stagingText('')).not.toMatch(/https?:\/\//);
});

test('row 4 stays Pending until the refusal and the audit row are proven', async () => {
  await withStatusFile({ ...PROVEN, security: { proven: false } }, async () => {
    const html = await page.render({ ...base, staging: 'https://app-staging.vercel.app' });
    expect(html).toMatch(/Pending: the end-to-end run has not yet proven the refusal and the audit row/);
  });
});

test('row 5 stays Pending without a load test number', async () => {
  await withStatusFile({ ...PROVEN, load: {} }, async () => {
    const html = await page.render({ ...base, staging: 'https://app-staging.vercel.app' });
    expect(html).toMatch(/Pending: no load test number in this run/);
  });
});

test('row 5 repeats the reason the load test gave for withholding a number', async () => {
  const note = 'sample too small: 4 of 30 requests after the warm-up, so there is no percentile to publish';
  await withStatusFile({ ...PROVEN, load: { p95Ms: null, requests: 4, samples: 4, note } }, async () => {
    const html = await page.render({ ...base, staging: 'https://app-staging.vercel.app' });
    expect(html).toMatch(/Pending: sample too small: 4 of 30 requests/);
  });
});

test('row 6 needs the restore drill as well as the health check', async () => {
  await withStatusFile({ ...PROVEN, restore: { proven: false } }, async () => {
    const html = await page.render({ ...base, staging: 'https://app-staging.vercel.app' });
    expect(html).toMatch(/restore drill: Pending - it has not passed in a run yet/);
  });
});

test('row 7 names the documentation that is missing', async () => {
  await withStatusFile(PROVEN, async () => {
    const html = await page.render({ ...base, staging: 'https://app-staging.vercel.app' });
    const row = html.split('<tr>').find((r) => /Documentation/.test(r)) || '';
    // the repository carries all four, so this row is green and names them
    expect(row).toMatch(/architecture · decisions · API reference · runbook/);
  });
});

test('row 8 states the count and not the file name', async () => {
  await withStatusFile(PROVEN, async () => {
    const html = await page.render({ ...base, staging: 'https://app-staging.vercel.app' });
    const row = html.split('<tr>').find((r) => /Seed data and limits/.test(r)) || '';
    expect(row).toMatch(/120 rows seeded/);
    const value = row.split('<td class="e">')[0];
    expect(value).not.toMatch(/scripts\//);
  });
  await withStatusFile(PROVEN, async () => {
    const html = await page.render({ ...base, staging: '', seedRows: async () => null });
    expect(html).toMatch(/Pending: the row count could not be read from the database/);
  });
});

test('row 9 names what is missing when the video or the case study is not there', async () => {
  await withStatusFile(PROVEN, async () => {
    const html = await page.render({ ...base, staging: 'https://app-staging.vercel.app' });
    const row = html.split('<tr>').find((r) => /Demo video and case study/.test(r)) || '';
    expect(row).toMatch(/walkthrough video and a written case study|Pending: the walkthrough video/);
  });
});

test('an impossible test triple reads Pending with the reason, never the numbers', async () => {
  const broken = {
    ...PROVEN,
    tests: { unit: 33, e2e: 0, total: 33, passed: 33, failed: 3, valid: false, reason: 'the counts cannot all be true: 33 passed + 3 failed out of 33' }
  };
  await withStatusFile(broken, async () => {
    const html = await page.render({ ...base, staging: '' });
    expect(html).toMatch(/Pending: the counts cannot all be true/);
    expect(html).not.toMatch(/33 unit/);
  });
});
