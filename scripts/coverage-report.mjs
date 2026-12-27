// Turns Jest's coverage summary into the record the status page reads: the percentages, how many
// files were measured, how many source files exist, and which ones the suite never loaded. A
// percentage over four files out of twenty is not the same claim as one over twenty, so the page
// prints both numbers.
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';

const inPath = process.argv[2] || 'coverage/coverage-summary.json';
const outPath = process.argv[3] || 'coverage/coverage-report.json';

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

const summary = existsSync(inPath) ? JSON.parse(readFileSync(inPath, 'utf8')) : null;
const sources = walk('src').map((p) => resolve(p));
const measured = summary ? Object.keys(summary).filter((k) => k !== 'total').map((k) => resolve(k)) : [];
const unmeasured = sources.filter((s) => !measured.includes(s)).map((s) => relative(process.cwd(), s));

const report = {
  total: summary ? summary.total : null,
  files: measured.length,
  sourceFiles: sources.length,
  unmeasured,
  note: summary
    ? (unmeasured.length
        ? `${unmeasured.length} of ${sources.length} source files were never loaded by the tests, so they are not in the percentage`
        : null)
    : 'the coverage run produced no summary, so there is no percentage to publish',
};

writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log(`coverage report written to ${outPath}: ${report.files}/${report.sourceFiles} files measured`);
