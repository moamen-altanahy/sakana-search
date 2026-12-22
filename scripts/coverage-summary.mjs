// Turns the coverage table Node prints into coverage-summary.json, the shape scripts/status-report.mjs reads.
// Usage: node scripts/coverage-summary.mjs coverage.txt coverage/coverage-summary.json
//
// A percentage is only written when the table actually has file rows. When no test file runs, Node
// still prints a table with "all files | 100.00 | 100.00 | 100.00" and no files above it - a number
// that means "nothing was measured", not "everything was covered". In that case the percentages are
// written as null and the status page shows Pending instead of a perfect score nobody earned.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const [src = 'coverage.txt', out = 'coverage/coverage-summary.json'] = process.argv.slice(2);
const text = readFileSync(src, 'utf8');
const lines = text.split('\n');
// the spec reporter prefixes every line with a marker, so the match allows any short prefix
const allFiles = lines.find((l) => /all files\s*\|/i.test(l)) || '';
const tableLines = lines.filter((l) => l.includes('|') && !/all files|file\s*\|\s*line %/i.test(l));
const fileRows = tableLines.filter((l) => /\|\s*\d/.test(l));

const cells = allFiles.split('|').map((c) => c.replace(/^#\s*/, '').trim());
const pct = (i) => {
  const value = Number(cells[i]);
  return Number.isFinite(value) && cells[i] !== '' ? value : null;
};

// Node reports only the modules the test process actually loaded. A route or page the suite never
// imports does not appear as 0% - it does not appear at all, so the percentage is of a subset
// presented as the whole repo. Enumerate the source files and name the ones never loaded.
function sourceFiles(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) { sourceFiles(full, acc); continue; }
    if (entry.endsWith('.js')) acc.push(relative('.', full));
  }
  return acc;
}
const sources = [...sourceFiles('lib'), ...sourceFiles('api')].sort();
// Node prints a directory line ("api", "lib") and then the files under it by bare name. The old
// parser read the bare name and compared it with the full path, so nothing ever matched and every
// source file was reported as never loaded - including the ones the table had just measured.
const rowPaths = [];
let dir = '';
for (const l of tableLines) {
  const cells = l.split('|');
  const name = cells[0].replace(/^#\s*/, '').trim();
  if (!name) continue;
  const hasNumber = cells.slice(1, 4).some((c) => /^\s*\d/.test(c));
  if (!hasNumber) { dir = name.replace(/\/$/, ''); continue; }
  rowPaths.push(dir ? `${dir}/${name}` : name);
}
const loaded = new Set(rowPaths.map((r) => r.replace(/^\.\//, '')));
const unmeasured = sources.filter((f) => !loaded.has(f.replace(/^\.\//, '')));

const measured = Boolean(allFiles) && fileRows.length > 0;
const summary = {
  total: {
    lines: { pct: measured ? pct(1) : null },
    branches: { pct: measured ? pct(2) : null },
    functions: { pct: measured ? pct(3) : null }
  },
  files: rowPaths.filter((f) => f.startsWith('api/') || f.startsWith('lib/')).length,
  sourceFiles: sources.length,
  unmeasured,
  source: 'node --test --experimental-test-coverage',
  raw: allFiles.trim(),
  note: measured ? null : 'the coverage table had no file rows: no test file ran, so nothing was measured'
};

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(summary, null, 2));
if (!measured) {
  console.log('coverage summary: nothing measured (no file rows in the table); percentages left null');
} else {
  console.log(`coverage summary: ${fileRows.length} of ${sources.length} source files loaded by the tests, lines ${summary.total.lines.pct}%, branches ${summary.total.branches.pct}%, functions ${summary.total.functions.pct}%`);
  if (unmeasured.length) console.log(`  never loaded by the suite, so not measured: ${unmeasured.join(', ')}`);
}
