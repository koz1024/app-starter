/**
 * Scoped, quiet unit-test runner. Prints a one-line result and, on failure, only the
 * failing tests (without Node-internal stack frames).
 *
 *   npm run -s test:changed             modules with uncommitted changes (everything if src/shared, scripts
 *                                       or the standard module changed)
 *   npm run -s test:scoped -- cms auth  those modules' tests (`shared` = src/shared, `scripts` = scripts/)
 *   npm run -s test:scoped              the whole suite (same files as `npm test`)
 *
 * Full output of the last run: .verify/last-test.log
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, STATE_DIR } from './lib/verifyEnv';

const MAX_LINES = 120;
/** Scopes that are not modules. */
const EXTRA: Record<string, string> = {
  shared: 'src/shared/**/tests/**/*.test.ts',
  scripts: 'scripts/**/tests/**/*.test.ts',
};
const WHOLE = [
  'src/{modules,shared}/**/tests/**/*.test.ts',
  EXTRA.scripts,
  'docs/system/standard-module/modules/**/tests/**/*.test.ts',
];
/** A change here can break any test. */
const COMMON = ['src/shared/', 'scripts/', 'docs/system/standard-module/'];
const modulesDir = path.join(ROOT, 'src/modules');
const modules = () => fs.readdirSync(modulesDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

/** Paths with uncommitted changes (modified, staged and untracked; the new side of a rename). */
function changedPaths(): string[] {
  const out = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: ROOT, encoding: 'utf8' }).stdout;
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3).replace(/.* -> /, '').replace(/"/g, ''));
}

function plan(args: string[]): { globs: string[]; label: string } | { error: string } | null {
  if (args.length === 0 || args[0] === '--all') return { globs: WHOLE, label: 'whole suite' };
  if (args[0] === '--changed') {
    const paths = changedPaths();
    const common = COMMON.find((dir) => paths.some((p) => p.startsWith(dir)));
    if (common) return { globs: WHOLE, label: `whole suite (${common.replace(/\/$/, '')} changed)` };
    const changed = [...new Set(paths.map((p) => p.match(/^src\/modules\/([^/]+)\//)?.[1]).filter((m): m is string => !!m))].sort();
    if (changed.length === 0) return null;
    return { globs: changed.map((m) => `src/modules/${m}/**/tests/**/*.test.ts`), label: `changed modules: ${changed.join(' ')}` };
  }
  const known = modules();
  const unknown = args.find((m) => !Object.hasOwn(EXTRA, m) && !known.includes(m));
  if (unknown) return { error: `Unknown module '${unknown}'. Modules: ${[...known, ...Object.keys(EXTRA)].join(' ')}` };
  return {
    globs: args.map((m) => EXTRA[m] ?? `src/modules/${m}/**/tests/**/*.test.ts`),
    label: `modules: ${args.join(' ')}`,
  };
}

const chosen = plan(process.argv.slice(2));
if (chosen === null) {
  console.log('No changed module under src/modules: nothing to run.');
  process.exit(0);
}
if ('error' in chosen) {
  console.error(chosen.error);
  process.exit(2);
}

fs.mkdirSync(STATE_DIR, { recursive: true });
const logFile = path.join(STATE_DIR, 'last-test.log');
const run = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-reporter=dot', ...chosen.globs], {
  cwd: ROOT,
  encoding: 'utf8',
  maxBuffer: 256 * 1024 * 1024,
});
const output = `${run.stdout}${run.stderr}`;
fs.writeFileSync(logFile, output);
const code = run.status ?? 1;

const lines = output.split('\n');
const failedAt = lines.findIndex((l) => l === 'Failed tests:');
const dots = lines
  .slice(0, failedAt === -1 ? undefined : failedAt)
  .filter((l) => /^[.X]+$/.test(l))
  .join('');
const passed = [...dots].filter((c) => c === '.').length;
const failed = [...dots].filter((c) => c === 'X').length;

if (code === 0) {
  console.log(`PASS (${chosen.label}): ${passed} tests passed`);
  process.exit(0);
}

console.log(`FAIL (${chosen.label}): ${passed} passed, ${failed} failed (exit ${code})`);
if (failedAt !== -1) {
  const trimmed = lines.slice(failedAt).filter((l) => !/^\s+at .*(node:|node_modules)/.test(l));
  console.log(trimmed.slice(0, MAX_LINES).join('\n'));
} else {
  // The run died before reporting tests (syntax or import error): show the tail.
  console.log(lines.slice(-40).join('\n'));
}
console.log(`(trimmed; full output: .verify/last-test.log, ${lines.length} lines)`);
process.exit(code);
