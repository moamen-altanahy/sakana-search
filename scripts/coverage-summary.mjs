// Turns the coverage table Node prints into coverage-summary.json, the shape scripts/status-report.mjs reads.
// Usage: node scripts/coverage-summary.mjs coverage.txt coverage/coverage-summary.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const [src = 'coverage.txt', out = 'coverage/coverage-summary.json'] = process.argv.slice(2);
const text = readFileSync(src, 'utf8');
const line = text.split('\n').find((l) => /all files/i.test(l)) || '';
const nums = (line.match(/\d+(\.\d+)?/g) || []).map(Number);
const pct = (i) => (nums.length > i ? nums[i] : 0);
const summary = {
  total: {
    lines: { pct: pct(0) },
    statements: { pct: pct(0) },
    branches: { pct: pct(1) },
    functions: { pct: pct(2) }
  },
  source: 'node --test --experimental-test-coverage',
  raw: line.trim()
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(summary, null, 2));
console.log(`coverage summary: lines ${summary.total.lines.pct}%, branches ${summary.total.branches.pct}%, functions ${summary.total.functions.pct}%`);
