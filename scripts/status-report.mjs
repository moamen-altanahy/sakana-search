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
const load = readJson(arg('load', 'load-results.json'));
const e2eLog = arg('e2e-log', 'e2e.log');
const out = arg('out', 'status.json');
const whatsNewPath = arg('whats-new', 'docs/whats-new.json');

let unit = 0;
let unitFailed = 0;
if (existsSync(junitPath)) {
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
if (existsSync(e2eLog)) {
  const m = readFileSync(e2eLog, 'utf8').match(/RESULT:\s*(\d+)\s*passed,\s*(\d+)\s*failed/);
  if (m) {
    e2ePassed = Number(m[1]);
    e2eFailed = Number(m[2]);
  }
}
const total = unit + e2ePassed;
const status = {
  generated: true,
  generatedAt: new Date().toISOString(),
  commit: process.env.GITHUB_SHA || 'local',
  branch: process.env.GITHUB_REF_NAME || 'local',
  runId: process.env.GITHUB_RUN_ID || null,
  runUrl: process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL || 'https://github.com'}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : null,
  tests: { unit, integration: 0, e2e: e2ePassed, total, passed: total, failed: unitFailed + e2eFailed },
  coverage: {
    statements: coverage?.total?.statements?.pct ?? 0,
    branches: coverage?.total?.branches?.pct ?? 0,
    functions: coverage?.total?.functions?.pct ?? 0,
    lines: coverage?.total?.lines?.pct ?? 0
  },
  load: { p95Ms: load?.p95Ms ?? null, requests: load?.requests ?? 0, errors: load?.errors ?? 0 },
  whatsNew: (readJson(whatsNewPath)?.items ?? [])
};
writeFileSync(out, JSON.stringify(status, null, 2));
console.log(`status written to ${out}: ${total} tests, coverage lines ${status.coverage.lines}%`);
