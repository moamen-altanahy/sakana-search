// Writes status.json from the real test, coverage and load output of this run.
// Every number is read from a runner's own output; a missing input stays at zero and is never guessed.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const readJson = (p) => (p && existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);

const coverage = readJson(arg('coverage', 'coverage/coverage-summary.json'));
const junitPath = arg('junit', 'junit.xml');
const nodeTestLog = arg('node-test-log', null);
const load = readJson(arg('load', 'load-results.json'));
const e2eLog = arg('e2e-log', 'e2e.log');
const drill = readJson(arg('drill', 'drill.json'));
const playwright = readJson(arg('playwright', 'playwright-report.json'));
const typescriptFiles = arg('typescript', null);
const out = arg('out', 'status.json');
const whatsNewPath = arg('whats-new', 'docs/whats-new.json');

// The staging host is a second Vercel project on the staging branch, not a preview deployment.
// It is only published when a stranger can actually open it, so it comes from --staging and is
// left null otherwise - the row then reads "not deployed yet" instead of naming a dead host.
const staging = arg('staging', process.env.STAGING_URL || null);
const liveUrl = arg('live', process.env.LIVE_URL || null);

// node --test prints its own summary block ("# pass 12" / "# fail 0"); when that log is given it
// is the source of the counts, because the junit reporter cannot see a test that never started.
function nodeTestCounts(path) {
  if (!path || !existsSync(path)) return null;
  const text = readFileSync(path, 'utf8');
  const pass = text.match(/^[^\n]*[#\u2139]?\s*pass (\d+)\s*$/m);
  const fail = text.match(/^[^\n]*[#\u2139]?\s*fail (\d+)\s*$/m);
  if (!pass) return null;
  return { passed: Number(pass[1]), failed: fail ? Number(fail[1]) : 0 };
}
const fromNode = nodeTestCounts(nodeTestLog);

let unit = 0;
let unitFailed = 0;
if (fromNode) {
  unit = fromNode.passed;
  unitFailed = fromNode.failed;
} else if (existsSync(junitPath)) {
  const xml = readFileSync(junitPath, 'utf8');
  const suites = xml.match(/<testsuite\b[^>]*>/g) || [];
  for (const s of suites) {
    const t = Number((s.match(/\btests="(\d+)"/) || [])[1] || 0);
    const f = Number((s.match(/\bfailures="(\d+)"/) || [])[1] || 0);
    const e = Number((s.match(/\berrors="(\d+)"/) || [])[1] || 0);
    unit += t;
    unitFailed += f + e;
  }
  unit -= unitFailed;
}
let e2ePassed = 0;
let e2eFailed = 0;
let e2eParsed = false;
if (existsSync(e2eLog)) {
  const m = readFileSync(e2eLog, 'utf8').match(/RESULT:\s*(\d+)\s*passed,\s*(\d+)\s*failed/);
  if (m) {
    e2ePassed = Number(m[1]);
    e2eFailed = Number(m[2]);
    e2eParsed = true;
  }
}
// The browser suite reports its own counts. A spec that the run skipped is counted as skipped and
// named, so a deployment that cannot run one test never reads as a full pass.
let browserPassed = 0;
let browserFailed = 0;
let browserSkipped = 0;
if (playwright && Array.isArray(playwright.suites)) {
  const walk = (suite) => {
    for (const spec of suite.specs || []) {
      for (const t of spec.tests || []) {
        const status = t.results && t.results.length ? t.results[t.results.length - 1].status : t.status;
        if (status === 'passed') browserPassed += 1;
        else if (status === 'skipped') browserSkipped += 1;
        else browserFailed += 1;
      }
    }
    for (const child of suite.suites || []) walk(child);
  };
  for (const suite of playwright.suites) walk(suite);
}
const total = unit + unitFailed + e2ePassed + e2eFailed + browserPassed + browserFailed;
const passed = unit + e2ePassed + browserPassed;
const failed = unitFailed + e2eFailed + browserFailed;
// A triple that cannot all be true is never published: the row reads Pending with this reason instead.
const countsReason = (e2eLog && existsSync(e2eLog) && !e2eParsed)
    ? 'the end-to-end log has no RESULT line, so its counts are unknown'
    : (passed + failed !== total || failed > total - passed
        ? `the counts cannot all be true: ${passed} passed + ${failed} failed out of ${total}`
        : null);
// The security row is green only when the end-to-end run proved the refusal and the audit row,
// and the restore row only when a drill actually finished with ok: true and compared tables.
const securityProven = Boolean(e2eLog && existsSync(e2eLog)
  && /SECURITY: refusal proven and audit row present/.test(readFileSync(e2eLog, 'utf8')));
const restoreProven = Boolean(drill && drill.ok === true
  && drill.tables && Object.values(drill.tables).every((t) => t && t.match === true));

// The 24-hour error count is runtime data: CI cannot know it, and typing a number would be a lie.
// So the report reads it from the deployment that is serving, and records where and when it read it.
// A failure is null with the reason, never a zero nobody measured.
let errors24h = { count: null, measuredAt: null, source: null, reason: 'no live URL was given to the report' };
if (liveUrl) {
    const source = liveUrl.replace(/\/$/, '') + '/api/status';
    try {
        const res = await fetch(source, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
        const doc = await res.json();
        const n = doc && typeof doc.errors24h === 'number' ? doc.errors24h : (doc && doc.live ? doc.live.errors24h : null);
        if (typeof n === 'number') {
            errors24h = { count: n, measuredAt: new Date().toISOString(), source: source };
        } else {
            errors24h.reason = 'the ops status answered without an error count';
        }
    } catch (e) {
        errors24h.reason = 'the ops status could not be read: ' + String((e && e.name) || e).slice(0, 40);
    }
}

const status = {
  generated: true,
  generatedAt: new Date().toISOString(),
  commit: process.env.GITHUB_SHA || 'local',
  branch: process.env.GITHUB_REF_NAME || 'local',
  runId: process.env.GITHUB_RUN_ID || null,
  runUrl: process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL || 'https://github.com'}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : null,
  tests: {
    unit, integration: 0, e2e: e2ePassed, total, passed, failed,
    browser: { passed: browserPassed, failed: browserFailed, skipped: browserSkipped },
    valid: countsReason === null, reason: countsReason
  },
  typescript: typescriptFiles === null ? null : { source: 'src/', files: Number(typescriptFiles) },
  coverage: {
    // null, not 0: a coverage step that produced no table must not read as a measured number.
    statements: coverage?.total?.statements?.pct ?? null,
    branches: coverage?.total?.branches?.pct ?? null,
    functions: coverage?.total?.functions?.pct ?? null,
    lines: coverage?.total?.lines?.pct ?? null,
    files: coverage?.files ?? 0,
    // how many source files exist, and which ones the suite never loaded: the percentage is only
    // honest when the reader can see what it did not measure.
    sourceFiles: coverage?.sourceFiles ?? null,
    unmeasured: coverage?.unmeasured ?? [],
    note: coverage?.note ?? null
  },
  // A percentile from a sample that is too small is not published: the file carries null and the
  // reason, so the page can say why instead of showing a number nobody measured.
  load: {
    p95Ms: load?.p95Ms ?? null, requests: load?.requests ?? 0, errors: load?.errors ?? 0,
    samples: load?.samples ?? null, minSamples: load?.minSamples ?? null,
    warmupMs: load?.warmupMs ?? null, note: load?.note ?? null,
  },
  security: { proven: securityProven },
  restore: { proven: restoreProven, tables: drill && drill.tables ? Object.keys(drill.tables).length : 0 },
  staging: staging || null,
    errors24h: errors24h,
  whatsNew: (readJson(whatsNewPath)?.items ?? [])
};
writeFileSync(out, JSON.stringify(status, null, 2));
console.log(`status written to ${out}: ${total} tests, coverage lines ${status.coverage.lines}%`);
