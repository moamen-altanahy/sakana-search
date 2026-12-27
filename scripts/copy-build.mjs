// The TypeScript source lives in src/ and compiles to dist/. This copies the compiled files to the
// paths the app, the tests and the host already use: lib/, api/, ui.js, server.js.
// Keeping the output paths identical is what lets the source become TypeScript without touching
// the deployed routing, the static assets or the CI commands.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';

const copies = [
  ['dist/lib', 'lib'],
  ['dist/api', 'api'],
  ['dist/ui.js', 'ui.js'],
  ['dist/server.js', 'server.js'],
];

for (const [from, to] of copies) {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to.endsWith('.js') ? dirname(to) : to, { recursive: true });
  cpSync(from, to, { recursive: true });
}
console.log('copied the compiled output to lib/, api/, ui.js, server.js');
