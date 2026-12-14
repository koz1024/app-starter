/**
 * Runs the end-to-end specs (Playwright) against the verification environment.
 *
 *   npm run -s e2e                     every spec
 *   npm run -s e2e -- --changed        the specs of modules with uncommitted changes
 *   npm run -s e2e -- cms auth         those modules' specs
 *   npm run -s e2e -- --feature 000    tests tagged @000
 *   npm run -s e2e -- --headed         anything else goes to `playwright test`
 *
 * The environment must be up (`npm run verify:up`); this script never starts or stops it, so
 * one boot serves several runs. Prints a short result and, on failure, the failures only; the
 * full output is in .verify/last-e2e.log and Playwright's traces under .verify/playwright/.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BASE_URL, DATABASE_URL, ROOT, STATE_DIR } from './lib/verifyEnv';

const MAX_LINES = 150;
const modules = fs.readdirSync(path.join(ROOT, 'src/modules'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

function changedModules(): string[] {
  const out = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: ROOT, encoding: 'utf8' }).stdout;
  const paths = out.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/.* -> /, '').replace(/"/g, ''));
  return [...new Set(paths.map((p) => p.match(/^src\/modules\/([^/]+)\//)?.[1]).filter((m): m is string => !!m))].sort();
}

const args = process.argv.slice(2);
const passthrough: string[] = [];
const wanted: string[] = [];
let label = 'all specs';
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--changed') {
    const mods = changedModules();
    if (mods.length === 0) {
      console.log('No changed module under src/modules: nothing to run.');
      process.exit(0);
    }
    wanted.push(...mods);
  } else if (a === '--feature') {
    passthrough.push('--grep', `@${args[++i]}`);
    label = `feature ${args[i]}`;
  } else if (modules.includes(a)) {
    wanted.push(a);
  } else if (a === 'shared' || !a.startsWith('-')) {
    console.error(`Unknown module '${a}'. Modules: ${modules.join(' ')}`);
    process.exit(2);
  } else {
    passthrough.push(a);
  }
}
if (wanted.length) label = `modules: ${wanted.join(' ')}`;
const files = wanted.map((m) => `src/modules/${m}/tests/e2e/`);

const up = await fetch(`${BASE_URL}/`, { redirect: 'manual', signal: AbortSignal.timeout(3000) }).then(() => true, () => false);
if (!up) {
  console.error(`The app is not answering on ${BASE_URL}. Start the environment first: npm run verify:up`);
  process.exit(2);
}

fs.mkdirSync(STATE_DIR, { recursive: true });
const run = spawnSync('npx', ['playwright', 'test', ...files, ...passthrough], {
  cwd: ROOT,
  encoding: 'utf8',
  maxBuffer: 256 * 1024 * 1024,
  env: { ...process.env, FORCE_COLOR: '0', BASE_URL, DATABASE_URL },
});
const output = `${run.stdout}${run.stderr}`;
fs.writeFileSync(path.join(STATE_DIR, 'last-e2e.log'), output);
const code = run.status ?? 1;

const lines = output.split('\n');
const count = (re: RegExp) => Number(lines.map((l) => l.match(re)?.[1]).find(Boolean) ?? 0);
const passed = count(/^\s*(\d+) passed/);
const failed = count(/^\s*(\d+) failed/);
const skipped = count(/^\s*(\d+) (?:skipped|did not run)/);

if (code === 0) {
  console.log(`PASS (${label}): ${passed} e2e tests passed${skipped ? `, ${skipped} skipped` : ''}`);
  process.exit(0);
}
console.log(`FAIL (${label}): ${passed} passed, ${failed} failed${skipped ? `, ${skipped} skipped` : ''} (exit ${code})`);
const firstFailure = lines.findIndex((l) => /^\s+1\) /.test(l));
const shown = (firstFailure === -1 ? lines.slice(-40) : lines.slice(firstFailure)).filter((l) => !/^\s+at .*node_modules/.test(l));
console.log(shown.slice(0, MAX_LINES).join('\n'));
console.log(`(trimmed; full output: .verify/last-e2e.log, ${lines.length} lines)`);
process.exit(code);
