/**
 * Writes the `*.generated.ts` files of every model tagged `@table(…)` (docs/system/GENERATOR.md).
 *
 *   npm run -s generate                  every module, and the standard module in docs/system
 *   npm run -s generate -- cms billing   those modules
 *   npm run -s generate -- --check       write nothing; exit 1 when a generated file is out of date
 */
import fs from 'node:fs';
import path from 'node:path';
import { generateModule } from './generate/module';

const ROOT = path.resolve(import.meta.dirname, '..');
const MODULE_ROOTS = ['src/modules', 'docs/system/standard-module/modules'];

const args = process.argv.slice(2);
const check = args.includes('--check');
const names = args.filter((a) => !a.startsWith('-'));
const unknownFlag = args.find((a) => a.startsWith('-') && a !== '--check');
if (unknownFlag) {
  console.error(`Unknown option ${unknownFlag}. Usage: npm run -s generate -- [<module>…] [--check]`);
  process.exit(2);
}

const modules = new Map<string, string>();
for (const root of MODULE_ROOTS) {
  const dir = path.join(ROOT, root);
  if (!fs.existsSync(dir)) continue;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && !modules.has(entry.name)) modules.set(entry.name, path.join(dir, entry.name));
  }
}
const unknown = names.find((n) => !modules.has(n));
if (unknown) {
  console.error(`Unknown module '${unknown}'. Modules: ${[...modules.keys()].join(' ')}`);
  process.exit(2);
}

let changes = 0;
let unchanged = 0;
let failed = false;
for (const name of names.length > 0 ? names : modules.keys()) {
  const dir = modules.get(name)!;
  const show = (file: string) => path.relative(ROOT, path.join(dir, file));
  try {
    const result = generateModule(dir, { dryRun: check });
    changes += result.written.length + result.removed.length;
    unchanged += result.unchanged;
    for (const file of result.written) console.log(`${check ? 'out of date' : 'wrote'}  ${show(file)}`);
    for (const file of result.removed) console.log(`${check ? 'orphaned' : 'removed'}  ${show(file)}`);
    for (const file of result.foreign) console.log(`warning: ${show(file)} is named *.generated.ts but was not written by this generator`);
    if (names.length > 0 && result.models.length === 0) console.log(`${name}: no model tagged @table(…), nothing to generate`);
  } catch (e) {
    console.error(`${name}: ${(e as Error).message}`);
    failed = true;
  }
}

if (failed) process.exit(1);
if (check && changes > 0) {
  console.log(`Generated files: ${changes} out of date. Run npm run generate; never edit *.generated.ts by hand.`);
  process.exit(1);
}
console.log(check ? 'Generated files: OK' : `Generated files: ${changes} changed, ${unchanged} already up to date`);
