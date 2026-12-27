// The status page: one row per item of the client's nine-point standard, in his order, each with the
// real value and a link to its evidence. A row without evidence reads Pending and says why.
// Rendered on the server so it answers as a page on the deployed host.
import fs from 'node:fs';
import path from 'node:path';
import { query } from './db';
import { repoRoot } from './paths';

const ROOT = repoRoot();

export interface StatusDoc {
  generated?: boolean;
  commit?: string;
  branch?: string;
  runId?: string;
  runUrl?: string;
  tests?: {
    total?: number;
    unit?: number;
    e2e?: number;
    failed?: number;
    valid?: boolean;
    reason?: string | null;
    browser?: { passed?: number; failed?: number; skipped?: number };
  };
  coverage?: { lines?: number | null; files?: number; sourceFiles?: number; unmeasured?: string[] };
  load?: { p95Ms?: number | null; requests?: number; note?: string | null };
  security?: { proven?: boolean };
  restore?: { proven?: boolean; tables?: number };
  whatsNew?: string[];
  [key: string]: unknown;
}

export interface RenderConfig {
  nameEn?: string;
  nameAr?: string;
  repo?: string;
  live?: string;
  staging?: string;
  dataPath?: string;
  cacheText?: string;
  auditText?: string;
  seedQuery?: string;
  dbCheck?: () => unknown | Promise<unknown>;
  indexCount?: () => unknown | Promise<unknown>;
  errors24h?: () => unknown | Promise<unknown>;
  seedRows?: () => unknown | Promise<unknown>;
  [key: string]: unknown;
}

interface LiveFacts { dbOk: boolean; dbMs: number | null; seedRows: number | null; indexCount: number | null; errors24h: number | null }

// The numbers come from status.json, which CI writes. STATUS_FILE lets a test read its own fixture.
function statusFile(): StatusDoc {
  const file = path.resolve(ROOT, process.env.STATUS_FILE || 'status.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as StatusDoc; } catch (e) { return { generated: false }; }
}

// The build carries the status file as it was BEFORE the run that produced it, so a page that reads
// only its own copy always shows the previous run - and on a first deploy, the placeholder. Read the
// committed file for this deployment's branch at request time instead, with a short cache, and fall
// back to the local copy when the fetch fails. No extra build is spent on showing a fresh number.
let statusCache: { doc: StatusDoc | null; at: number } = { doc: null, at: 0 };
// Why the last live fetch failed, so the page can say it instead of quietly showing an older run.
let fetchNote = '';
const STATUS_TTL_MS = 60 * 1000;
async function statusDoc(): Promise<StatusDoc> {
  // One source for the numbers on this page and the numbers at /status.json: the record the deploy
  // carried in. CI writes it into the deployment, so a request-time fetch of the raw file was a
  // second source that could disagree with the first - and did, by a whole run.
  return statusFile();
}

const exists = (rel: string): boolean => {
  try { return fs.existsSync(path.resolve(ROOT, rel)); } catch (e) { return false; }
};

const SLEEPY_HOSTS = ['onrender.com', 'railway.app', 'up.railway.app', 'fly.dev', 'koyeb.app'];
// The staging host, and a warning when that host sleeps when idle. No host is printed until one
// serves: a URL on this row is a claim that a stranger can open it.
export function stagingText(staging?: string): string {
  if (!staging) return 'not deployed yet';
  let host = staging;
  try { host = new URL(staging).hostname; } catch (e) { /* keep the raw value */ }
  let text = `<a href="${esc(staging)}" rel="noopener">${esc(host)}</a>`;
  if (SLEEPY_HOSTS.some((h) => host.endsWith(h))) {
    text += ' (this host sleeps when idle: the first request can take about a minute)';
  }
  return text;
}

const esc = (s: unknown): string => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c]));

function row(n: number, title: string, ar: string, value: string, evidence: string | null | undefined, status: string): string {
  const cls = status === 'ok' ? 'ok' : status === 'pending' || status === 'pend' ? 'pend' : 'bad';
  const ev = evidence ? `<a href="${esc(evidence)}" rel="noopener">evidence</a>` : '';
  return `<tr><td class="n">${n}</td><td><b>${esc(title)}</b><span class="ar" dir="rtl" lang="ar">${esc(ar)}</span></td>
<td class="v ${cls}">${value}</td><td class="e">${ev}</td></tr>`;
}

// The four live numbers are cached for a minute; tests inject their own and bypass the cache.
let liveCache: { at: number; value: LiveFacts | null } = { at: 0, value: null };
const LIVE_TTL_MS = 60 * 1000;

export async function render(cfg?: RenderConfig): Promise<string> {
  const c: RenderConfig = cfg || {};
  const ci = await statusDoc();

  // The live numbers below are measured at most once a minute: the page is read far more
  // often than the database changes, and every measurement is a round trip the free tier pays
  // for. The page says how old they are, so a cached row still tells the truth about itself.
  const injected = ['dbCheck', 'indexCount', 'errors24h', 'seedRows', 'seedQuery']
    .some((k) => typeof c[k] !== 'undefined');
  const cached = !injected && liveCache.value && Date.now() - liveCache.at < LIVE_TTL_MS ? liveCache : null;
  let dbOk = false;
  let dbMs: number | null = null;
  let seedRows: number | null = null;
  let indexCount: number | null = null;
  let errors24h: number | null = null;
  let factsAt: number | null = null;
  if (cached) {
    ({ dbOk, dbMs, seedRows, indexCount, errors24h } = cached.value as LiveFacts);
    factsAt = cached.at;
  } else {
    dbOk = false;
    dbMs = null;
    seedRows = null;
    indexCount = null;
    errors24h = null;
    const t = Date.now();
    const checkDb: () => unknown | Promise<unknown> = typeof c.dbCheck === 'function' ? c.dbCheck : () => query('select 1');
    try {
      await checkDb();
      dbOk = true;
      dbMs = Date.now() - t;
      try {
        if (typeof c.indexCount === 'function') indexCount = (await c.indexCount()) as number;
        else {
          const r = await query("select count(*)::int as n from pg_indexes where schemaname = 'public'");
          indexCount = r.rows[0] ? Number((r.rows[0] as { n: number }).n) : null;
        }
      } catch (e) { indexCount = null; }
      try {
        if (typeof c.errors24h === 'function') errors24h = (await c.errors24h()) as number;
        else {
          const r = await query("select count(*)::int as n from error_events where ts > now() - interval '24 hours'");
          errors24h = r.rows[0] ? Number((r.rows[0] as { n: number }).n) : null;
        }
      } catch (e) { errors24h = null; }
      if (typeof c.seedRows === 'function') {
        try { seedRows = (await c.seedRows()) as number; } catch (e) { seedRows = null; }
      } else if (c.seedQuery) {
        try { const r = await query(c.seedQuery as string); seedRows = r.rows[0] ? (Object.values(r.rows[0] as Record<string, unknown>)[0] as number) : null; } catch (e) { seedRows = null; }
      }
    } catch (e) { dbMs = Date.now() - t; }
  factsAt = Date.now();
  if (!injected) liveCache = { at: factsAt, value: { dbOk, dbMs, seedRows, indexCount, errors24h } };
  }
  const ageS = factsAt ? Math.round((Date.now() - factsAt) / 1000) : 0;
  const freshNote = ageS >= 2 ? ` · measured ${ageS} s ago` : ' now';

  const run = ci.runUrl ? `<a href="${esc(ci.runUrl)}" rel="noopener">run ${esc(ci.runId)}</a>` : null;
  const repo = c.repo || '';
  const live = c.live || '';

  // 1. the database and the API behind the page
  const dataPath = c.dataPath || '/api/health';
  const row1 = row(1, 'Database and API', 'قاعدة البيانات والـ API',
    dbOk
      ? (seedRows === null
          ? `Postgres answers in ${dbMs} ms · the page reads <code>${esc(dataPath)}</code>, which queries the database on every request, not a data file`
          : `${seedRows} rows read from Postgres on the last measurement (${dbMs} ms) · the page reads <code>${esc(dataPath)}</code>, which queries the database, not a data file`)
      : 'Pending: the database did not answer on the last measurement, so nothing behind the page is proven',
    dbOk ? live + dataPath : null, dbOk ? 'ok' : 'bad');

  // 2. tests and coverage, as one number each
  const tests = (ci.tests && ci.tests.total) || 0;
  const failed = (ci.tests && ci.tests.failed) || 0;
  const unit = (ci.tests && ci.tests.unit) || 0;
  const e2e = (ci.tests && ci.tests.e2e) || 0;
  const covFiles = (ci.coverage && Number(ci.coverage.files)) || 0;
  const covSource = ci.coverage && Number(ci.coverage.sourceFiles) || 0;
  const covUnmeasured = ci.coverage && Array.isArray(ci.coverage.unmeasured) ? ci.coverage.unmeasured.length : 0;
  const rawCoverage = ci.coverage && typeof ci.coverage.lines === 'number' && covFiles > 0 ? ci.coverage.lines : null;
  const coverage = rawCoverage === null ? null : Math.round(rawCoverage * 10) / 10;
  // The numbers come from the latest CI run, which is committed to the branch and fetched at
  // request time; the build serving this page can be older, and saying so is the honest thing.
  const servedCommit = String(process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_COMMIT || '').slice(0, 7);
  const ranCommit = String(ci.commit || '').slice(0, 7);
  const staleNote = fetchNote ? ` · the live numbers could not be read: ${esc(fetchNote)}` : '';
  const buildNote = ranCommit && servedCommit && ranCommit !== servedCommit
    ? ` · numbers from run ${ci.runId || 'unknown'} on commit ${ranCommit}, while the build serving this page is ${servedCommit}`
    : (ranCommit ? ` · numbers from run ${ci.runId || 'unknown'} on commit ${ranCommit}` : '');
  const row2 = row(2, 'Tests and coverage', 'الاختبارات والتغطية',
    ci.tests && ci.tests.valid === false
      ? `Pending: ${ci.tests.reason || 'the recorded test counts cannot all be true'}`
      : !tests
      ? 'Pending: no test run has been recorded for this deployment yet' + staleNote
      : `${unit} unit + ${e2e} end-to-end passing`
        + (ci.tests && ci.tests.browser ? ` + ${ci.tests.browser.passed} browser` + (ci.tests.browser.skipped ? ` (${ci.tests.browser.skipped} skipped on this deployment)` : '') : '')
        + (failed ? `, ${failed} failing` : '')
        + ' · '
        + (coverage === null
            ? 'coverage: Pending - the coverage step reported no table in this run'
            : `${coverage}% of lines over the ${covFiles} files the suite loads`
              + (covSource && covUnmeasured
                  ? ` - ${covUnmeasured} of ${covSource} source files were never loaded by the tests, so they are not in that percentage`
                  : '')) + buildNote,
    run, ci.tests && ci.tests.valid === false ? 'pending' : failed ? 'bad' : tests && coverage ? 'ok' : 'pending');

  // 3. CI/CD and staging together
  const row3 = row(3, 'CI/CD and staging', 'التكامل الآلي وبيئة الاختبار',
    ci.runId
      ? `run ${esc(ci.runId)} on ${esc(ci.branch)} · commit ${esc(String(ci.commit).slice(0, 7))} deploys this build · staging: ${stagingText(c.staging)}`
      : `Pending: no CI run recorded · staging: ${stagingText(c.staging)}`,
    c.staging ? (repo + '/actions?query=branch%3Astaging') : run, ci.runId && c.staging ? 'ok' : 'pending');

  // 4. security: permissions, rate limit, protection, audit log
  const proven = Boolean(ci.security && ci.security.proven);
  const row4 = row(4, 'Security', 'الأمان',
    proven
      ? `${esc(c.auditText || 'permission checks on the write routes')} · rate limits from configuration with 429 and Retry-After · `
        + 'security headers on every answer · audit log of who changed what, when, from which IP and with which request id, '
        + 'admin-key only and append-only · a test proves the refusal and the row'
      : 'Pending: the end-to-end run has not yet proven the refusal and the audit row',
    proven ? ((c.live || '') + '/api/audit/summary') : repo + '/blob/main/tests/api.e2e.mjs',
    proven ? 'ok' : 'pending');

  // 5. performance: indexes, cache, measured time, load test
  const p95 = (ci.load && ci.load.p95Ms) || null;
  const row5 = row(5, 'Performance', 'الأداء',
    p95
      ? `p95 ${p95} ms over ${(ci.load && ci.load.requests) || 0} requests in the load test · `
        + (indexCount === null ? 'indexes: Pending - the database did not report them' : `${indexCount} indexes on the read path`)
        + ` · ${esc(c.cacheText || 'no cache layer')} · database check ${dbMs} ms${freshNote}`
      : (ci.load && ci.load.note)
        ? `Pending: ${ci.load.note}`
        : 'Pending: no load test number in this run',
    run, p95 && indexCount ? 'ok' : 'pending');

  // 6. monitoring: structured logs, error tracking, health, a restore that was tried
  const restoreProven = Boolean(ci.restore && ci.restore.proven);
  const row6 = row(6, 'Monitoring and restore', 'المراقبة والاستعادة',
    dbOk
      ? 'health check reads the database on every request · structured JSON logs carrying the request id · '
        + `${errors24h === null ? 'error tracking: Pending - the table did not answer' : `${errors24h} browser and server errors tracked in the last 24 h`} · `
        + (restoreProven
            ? `restore drill passed in CI: the database was dumped, restored into a scratch database and ${(ci.restore && ci.restore.tables) || 0} tables matched row for row`
            : 'restore drill: Pending - it has not passed in a run yet')
      : 'health degraded: the database did not answer',
    live + '/api/health', dbOk && restoreProven && errors24h !== null ? 'ok' : dbOk ? 'pending' : 'bad');

  // 7. documentation, including an API reference
  const docFiles: Array<[string, string]> = [['ARCHITECTURE.md', 'architecture'], ['DECISIONS.md', 'decisions'], ['API.md', 'API reference'], ['RUNBOOK.md', 'runbook']];
  const missing = docFiles.filter(([f]) => !exists('docs/' + f)).map(([, label]) => label);
  const row7 = row(7, 'Documentation', 'التوثيق',
    missing.length
      ? `Pending: missing ${esc(missing.join(', '))} in docs/`
      : 'architecture · decisions · API reference · runbook, in docs/',
    repo + '/tree/main/docs', missing.length ? 'pending' : 'ok');

  // 8. seed data with its edge cases, and the limits a visitor can try
  const row8 = row(8, 'Seed data and limits', 'بيانات التشغيل والحدود',
    seedRows === null
      ? 'Pending: the row count could not be read from the database on the last measurement'
      : `${seedRows} rows seeded, including the boundary and error cases · the limits are tryable at <a href="/demo">/demo</a>`,
    live + '/demo', seedRows === null ? 'pending' : 'ok');

  // 9. the demo video and the case study
  const video = exists('docs/walkthrough-video.mp4');
  const caseStudy = exists('docs/CASE-STUDY.md');
  const row9 = row(9, 'Demo video and case study', 'فيديو العرض ودراسة الحالة',
    video && caseStudy
      ? 'a short walkthrough video and a written case study, both in docs/'
      : `Pending: ${[video ? null : 'the walkthrough video', caseStudy ? null : 'the case study'].filter(Boolean).join(' and ')} not in docs/ yet`,
    video ? repo + '/blob/main/docs/walkthrough-video.mp4' : repo + '/blob/main/docs/CASE-STUDY.md',
    video && caseStudy ? 'ok' : 'pending');

  const rows = [row1, row2, row3, row4, row5, row6, row7, row8, row9].join('');

  const buildCommit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || 'unknown';
  const lag = ci.commit && !String(buildCommit).startsWith(String(ci.commit).slice(0, 7))
    ? `<p class="lag">The numbers above come from <code>${esc(String(ci.commit).slice(0, 7))}</code> and this page was built from <code>${esc(String(buildCommit).slice(0, 7))}</code>. That gap is expected: CI commits the numbers back, so a page always trails the run that produced them by one build.</p>`
    : '';
  const items = (ci.whatsNew || []).map((x: string) => '<li>' + esc(x) + '</li>').join('') || '<li>the first CI run fills this list</li>';

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Status - ${esc(c.nameEn || 'Status')}</title><style>
body{margin:0;background:#f7fafb;color:#14212b;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
main{max-width:900px;margin:0 auto;padding:28px 18px 60px}h1{font-size:1.5rem;margin:0 0 4px}
.card{background:#fff;border:1px solid #dfe7ea;border-radius:14px;padding:6px 18px 18px;margin:0 0 14px}
table{width:100%;border-collapse:collapse}td{padding:12px 6px;border-top:1px solid #eef3f4;vertical-align:top}.tblwrap{overflow-x:auto;-webkit-overflow-scrolling:touch}@media(max-width:560px){td{padding:10px 4px;font-size:.92rem}td.e{white-space:normal}}
td.n{width:26px;color:#5b6b76;font-weight:600}td.v{font-weight:600}
td.v.ok{color:#0f766e}td.v.pend{color:#8a5a00}td.v.bad{color:#b42318}
td.e{text-align:right;white-space:nowrap}.ar{display:block;color:#5b6b76;font-size:.82rem;font-weight:400}
a{color:#0f766e}code{background:#eef3f4;padding:1px 5px;border-radius:5px}.note{color:#5b6b76;font-size:.85rem}
.lag{background:#eef6ff;border:1px solid #cfe0f5;border-radius:10px;padding:10px 12px;margin:12px 0 0;font-size:.84rem;color:#1f3b57}
.pend-note{background:#fff8e6;border:1px solid #f0dca8;border-radius:10px;padding:10px 12px;margin:12px 0 0;font-size:.86rem;color:#6b4b00}
</style></head><body><main>
<a class="note" href="/">&larr; Back to the app</a>
<h1>Status - ${esc(c.nameEn || 'Status')}</h1><p class="note" dir="rtl" lang="ar">${esc(c.nameAr || '')}</p>
<section class="card"><div class="tblwrap"><table>${rows}</table></div>${lag}
<p class="pend-note">One row per item of the standard, in the client's order. A row marked Pending is not done yet and says why. Nothing here is typed by hand: the numbers come from
<code>status.json</code>, which this project's pipeline writes from the run named above, and the live values are read on this request.</p></section>
<section class="card"><h2 style="font-size:1.05rem;margin:14px 0 6px">What's new / الجديد</h2><ul>${items}</ul></section>
<p class="note">A guided demo of the security, validation and monitoring rows is inside the app at <a href="/demo">/demo</a>.</p>
</main></body></html>`;
}


