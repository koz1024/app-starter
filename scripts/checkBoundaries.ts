/**
 * Module boundary check.
 *
 * A file in src/modules/<x>/ may import from another module <y> only through
 * `<y>/public`. The one exception is a `*Module.ts` at the root of a module,
 * which may import another module's root `*Module` so Nest can wire them together.
 *
 * Usage: npm run check:boundaries          (exit 1 on violations)
 *        npm run check:boundaries -- --report   (list violations, exit 0)
 */
import fs from 'node:fs';
import path from 'node:path';

const modulesDir = path.resolve('src/modules');
const reportOnly = process.argv.includes('--report');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

/** `<x>/<Something>Module.ts`, at the root of the module folder. */
const isModuleFile = (file: string, module: string) => path.dirname(file) === path.join(modulesDir, module) && file.endsWith('Module.ts');
const importRe = /(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]*)['"]/g;

const violations: string[] = [];

for (const file of walk(modulesDir)) {
  const [from] = path.relative(modulesDir, file).split(path.sep);
  const source = fs.readFileSync(file, 'utf8');

  for (const match of source.matchAll(importRe)) {
    const target = path.resolve(path.dirname(file), match[1]);
    const rel = path.relative(modulesDir, target);
    if (rel.startsWith('..')) continue; // shared/ etc.
    const [to, ...rest] = rel.split(path.sep);
    if (to === from) continue;

    const inner = rest.join('/').replace(/\.(js|ts)$/, '');
    const isPublic = inner === 'public';
    const isModuleWiring = isModuleFile(file, from) && /^[A-Za-z]+Module$/.test(inner);
    if (isPublic || isModuleWiring) continue;

    violations.push(`${path.relative(process.cwd(), file)}: ${match[1]}  (${from} -> ${to}/${inner})`);
  }
}

if (violations.length === 0) {
  console.log('Module boundaries: OK');
} else {
  console.log(`Module boundaries: ${violations.length} violation(s)\n${violations.map((v) => `  ${v}`).join('\n')}`);
  if (!reportOnly) process.exit(1);
}
