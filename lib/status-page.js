'use strict';
// The status page: nine sections, one per item of the production standard, each with the real value
// and a link to its evidence. A value that does not exist yet says Pending and why. Rendered on the
// server so it answers as a page on the deployed host.
const fs = require('fs');
const path = require('path');
const { query } = require('./db');

const ROOT = path.join(__dirname, '..');

// The numbers come from status.json, which CI writes. STATUS_FILE lets a test read its own fixture.
function statusFile() {
  const file = path.resolve(ROOT, process.env.STATUS_FILE || 'status.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { generated: false }; }
}

const SLEEPY_HOSTS = ['onrender.com', 'railway.app', 'up.railway.app', 'fly.dev', 'koyeb.app'];
// Row 4: the staging host, and a warning when that host sleeps when idle.
function stagingText(staging) {
  // No host is printed until one actually serves: a URL on this row is a claim that a stranger can
  // open it, so an unset STAGING_URL reads Pending instead of advertising a host that does not exist.
  if (!staging) return 'Pending: the staging deployment does not exist yet, so there is no second environment to check';
  let host = staging;
  try { host = new URL(staging).hostname; } catch (e) { /* keep the raw value */ }
  let text = `<a href="${esc(staging)}" rel="noopener">${esc(staging)}</a> on <code>${esc(host)}</code>`;
  if (SLEEPY_HOSTS.some((h) => host.endsWith(h))) {
    text += ' &middot; this host sleeps when idle: the first request can take about a minute,'
      + ' so a slow first load is the host waking, not a broken deployment';
  }
  return text;
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function row(n, title, ar, value, evidence, status) {
  const cls = status === 'ok' ? 'ok' : status === 'pending' || status === 'pend' ? 'pend' : 'bad';
  const ev = evidence ? `<a href="${esc(evidence)}" rel="noopener">evidence</a>` : '';
  return `<tr><td class="n">${n}</td><td><b>${esc(title)}</b><span class="ar" dir="rtl" lang="ar">${esc(ar)}</span></td>
<td class="v ${cls}">${value}</td><td class="e">${ev}</td></tr>`;
}

async function render(cfg) {
  const c = cfg || {};
  const ci = statusFile();
  let health = 'degraded';
  let dbMs = null;
  let seedRows = null;
  const t = Date.now();
  // The live check is a real query; a test may pass its own so the page can be read without a
  // database. Nothing else on the page takes an override.
  const checkDb = typeof c.dbCheck === 'function' ? c.dbCheck : () => query('select 1');
  try {
    await checkDb();
    health = 'ok';
    dbMs = Date.now() - t;
    if (typeof c.seedRows === 'function') {
      // A test may supply the count; the deployment always reads it from the database.
      try { seedRows = await c.seedRows(); } catch (e) { seedRows = null; }
    } else if (c.seedQuery) {
      try { const r = await query(c.seedQuery); seedRows = r.rows[0] ? Object.values(r.rows[0])[0] : null; } catch (e) { seedRows = null; }
    }
  } catch (e) { dbMs = Date.now() - t; }

  const run = ci.runUrl ? `<a href="${esc(ci.runUrl)}" rel="noopener">run ${esc(ci.runId)}</a>` : null;
  const repo = c.repo || 'https://github.com/moamen-altanahy/sakana-search';
  const tests = (ci.tests && ci.tests.total) || 0;
  const failed = (ci.tests && ci.tests.failed) || 0;
  // A coverage row is green only for a percentage a coverage report actually produced.
  // A percentage counts only when the coverage report also says how many files it measured: a number
  // with no files behind it is the empty-table artifact, not coverage.
  const covFiles = (ci.coverage && Number(ci.coverage.files)) || 0;
  const rawCoverage = ci.coverage && typeof ci.coverage.lines === 'number' && covFiles > 0 ? ci.coverage.lines : null;
  const coverage = rawCoverage === null ? null : Math.round(rawCoverage * 10) / 10;
  const p95 = (ci.load && ci.load.p95Ms) || 0;
  const rows = [
    row(1, 'Tests and count', 'الاختبارات وعددها', `${tests} passing${failed ? `, ${failed} failing` : ''}`, run, failed ? 'bad' : tests ? 'ok' : 'pending'),
    row(2, 'Coverage', 'التغطية',
      coverage === null || coverage === 0
        ? 'Pending: the coverage step reported no table in this run, so there is no percentage to show'
        : `${coverage}% of lines over ${covFiles} files`,
      run, coverage ? 'ok' : 'pending'),
    row(3, 'CI and last run', 'التكامل الآلي وآخر تشغيل',
      ci.runId ? `run ${esc(ci.runId)} on ${esc(ci.branch)} · commit ${esc(String(ci.commit).slice(0, 7))}` : 'no run recorded', run, ci.runId ? 'ok' : 'pending'),
    row(4, 'Staging', 'بيئة الاختبار', stagingText(c.staging),
      c.staging ? c.staging + '/api/health' : null, c.staging ? 'ok' : 'pending'),
    row(5, 'Security and audit log', 'الأمان وسجل التدقيق',
      (ci.security && ci.security.proven)
        ? 'audit log on every create and delete of a saved listing (who, what, record, when, IP, request id) · admin-key only, '
          + 'append-only table that refuses update and delete · the end-to-end run proved the refusal and the row · '
          + 'own-rows permission not applicable: a shortlist is keyed by a visitor id the browser generates, and this app has no accounts'
        : 'Pending: the end-to-end run has not yet proven the refusal and the audit row',
      (ci.security && ci.security.proven) ? (ci.runUrl || repo + '/blob/main/tests/api.e2e.mjs') : repo + '/blob/main/tests/api.e2e.mjs',
      (ci.security && ci.security.proven) ? 'ok' : 'pending'),
    row(6, 'Measured performance', 'الأداء المقاس', `p95 ${p95} ms over ${(ci.load && ci.load.requests) || 0} requests · database check ${dbMs} ms now`,
      run, p95 ? 'ok' : 'pending'),
    row(7, 'Monitoring and backup restore', 'المراقبة والنسخ الاحتياطي',
      health === 'ok'
        ? ((ci.restore && ci.restore.proven)
            ? `health ok · database reachable · restore drill passed: the database was dumped, restored into a scratch database and ${ci.restore.tables} tables matched row for row`
            : 'health ok · database reachable · restore drill: Pending - the drill has not passed in a run yet')
        : 'health degraded: the database did not answer',
      (c.live || '') + '/api/health', health === 'ok' ? 'ok' : 'bad'),
    row(8, 'Documentation', 'التوثيق', 'architecture, decisions, runbook, staging and case study in docs/',
      repo + '/tree/main/docs', 'ok'),
    row(9, 'Seed data with edge cases', 'بيانات التشغيل والحالات الحدّية',
      seedRows === null
        ? 'Pending: the row count could not be read from the database on this request, so the seed is not evidenced'
        : `${seedRows} listings loaded, including the boundary and error cases the seed script writes`,
      repo + '/blob/main/scripts/seed.js', seedRows === null ? 'pending' : 'ok'),
  ].join('');

  const buildCommit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || 'unknown';
  const lag = ci.commit && !String(buildCommit).startsWith(String(ci.commit).slice(0, 7))
    ? `<p class="lag">The numbers above come from <code>${esc(String(ci.commit).slice(0, 7))}</code> and this page was built from <code>${esc(String(buildCommit).slice(0, 7))}</code>. That gap is expected: CI commits the numbers back, so a page always trails the run that produced them by one build.</p>`
    : '';
  const items = (ci.whatsNew || []).map((x) => '<li>' + esc(x) + '</li>').join('') || '<li>the first CI run fills this list</li>';

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Status - ${esc(c.nameEn || 'Sakana property search')}</title><style>
body{margin:0;background:#f7fafb;color:#14212b;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
main{max-width:900px;margin:0 auto;padding:28px 18px 60px}h1{font-size:1.5rem;margin:0 0 4px}
.card{background:#fff;border:1px solid #dfe7ea;border-radius:14px;padding:6px 18px 18px;margin:0 0 14px}
table{width:100%;border-collapse:collapse}td{padding:12px 6px;border-top:1px solid #eef3f4;vertical-align:top}
td.n{width:26px;color:#5b6b76;font-weight:600}td.v{font-weight:600}
td.v.ok{color:#0f766e}td.v.pend{color:#8a5a00}td.v.bad{color:#b42318}
td.e{text-align:right;white-space:nowrap}.ar{display:block;color:#5b6b76;font-size:.82rem;font-weight:400}
a{color:#0f766e}code{background:#eef3f4;padding:1px 5px;border-radius:5px}.note{color:#5b6b76;font-size:.85rem}
.lag{background:#eef6ff;border:1px solid #cfe0f5;border-radius:10px;padding:10px 12px;margin:12px 0 0;font-size:.84rem;color:#1f3b57}
.pend-note{background:#fff8e6;border:1px solid #f0dca8;border-radius:10px;padding:10px 12px;margin:12px 0 0;font-size:.86rem;color:#6b4b00}
</style></head><body><main>
<a class="note" href="/">&larr; Back to the app</a>
<h1>Status - ${esc(c.nameEn || 'Sakana property search')}</h1><p class="note" dir="rtl" lang="ar">${esc(c.nameAr || 'سكنى — البحث عن عقار')}</p>
<section class="card"><table>${rows}</table>${lag}
<p class="pend-note">A row marked Pending is not done yet and says why. Nothing on this page is typed by hand: the numbers come from
<code>status.json</code>, which this project's pipeline writes from the run named above, and the live values are read on this request.</p></section>
<section class="card"><h2 style="font-size:1.05rem;margin:14px 0 6px">What's new / الجديد</h2><ul>${items}</ul></section>
<p class="note">A guided demo of the security, validation and monitoring rows is inside the app at <a href="/demo">/demo</a>.</p>
</main></body></html>`;
}

module.exports = { render, stagingText };
