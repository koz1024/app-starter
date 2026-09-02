import fs from 'fs';
import path from 'path';
import { assertValidModuleInput, deriveNames } from './scaffold/naming';
import { renderModuleTemplates } from './scaffold/render';
import { registerModule } from './scaffold/registerModule';
import { generateModule } from './generate/index';

function printUsage(): void {
  console.log(`Usage:
  npm run scaffold -- module <name> [--force] [--no-register]
  npm run scaffold -- generate [<module> ...] [--dry-run]

Examples:
  npm run scaffold -- module product
  npm run scaffold -- module blogPost
  npm run scaffold -- module blog-post --force
  npm run scaffold -- generate product
  npm run scaffold -- generate --dry-run          # every module under src/modules`);
}

function main(): void {
  const args = process.argv.slice(2);
  const command = args[0];

  if (command === 'module') {
    moduleCommand(args.slice(1));
    return;
  }

  if (command === 'generate') {
    generateCommand(args.slice(1));
    return;
  }

  printUsage();
  process.exit(command ? 1 : 0);
}

function moduleCommand(args: string[]): void {
  const positional = args.filter((a) => !a.startsWith('--'));
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const name = positional[0];

  if (!name) {
    console.error('Error: missing module name.\n');
    printUsage();
    process.exit(1);
  }

  try {
    assertValidModuleInput(name);
  } catch (err) {
    console.error(`Error: ${(err as Error).message}`);
    process.exit(1);
  }

  const names = deriveNames(name);
  const projectRoot = path.resolve(import.meta.dirname, '..');
  const templatesRoot = path.join(projectRoot, 'scripts', 'templates', 'module');
  const targetRoot = path.join(projectRoot, 'src', 'modules', names.moduleDir);

  let created: string[];
  try {
    const result = renderModuleTemplates(templatesRoot, targetRoot, names, { force: flags.has('--force') });
    created = result.created;
  } catch (err) {
    console.error(`Error: ${(err as Error).message}`);
    process.exit(1);
  }

  console.log(`Created ${names.ModuleClass} at src/modules/${names.moduleDir}:`);
  for (const file of created) {
    console.log(`  ${path.relative(projectRoot, file)}`);
  }

  if (!flags.has('--no-register')) {
    const appModulePath = path.join(projectRoot, 'src', 'AppModule.ts');
    const result = registerModule(appModulePath, names);
    if (result.registered) {
      console.log(`\nRegistered ${names.ModuleClass} in src/AppModule.ts.`);
    } else {
      console.warn(`\nCould not automatically register ${names.ModuleClass} in src/AppModule.ts (${result.reason}).`);
      console.warn(`Add it by hand:\n  import { ${names.ModuleClass} } from './modules/${names.moduleDir}/${names.ModuleClass}';\n  // ...and add ${names.ModuleClass} to the "imports" array.`);
    }
  }

  console.log(`\nNext steps:
  1. npm run db:generate && npm run db:migrate   # create the "${names.table}" table
  2. Add a nav link in src/shared/ui/views/components/nav.hbs (e.g. "/${names.routePrefix}")
  3. Adjust the fields in src/modules/${names.moduleDir}/domain/models/${names.Model}.ts (see ANNOTATIONS.md), then run: npm run scaffold -- generate ${names.moduleDir}
  4. npm run typecheck && npm test`);
}

function listAllModuleDirs(projectRoot: string): string[] {
  const modulesRoot = path.join(projectRoot, 'src', 'modules');
  if (!fs.existsSync(modulesRoot)) return [];
  return fs
    .readdirSync(modulesRoot, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
}

function generateCommand(args: string[]): void {
  const positional = args.filter((a) => !a.startsWith('--'));
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const dryRun = flags.has('--dry-run');
  const projectRoot = path.resolve(import.meta.dirname, '..');

  const moduleDirs = positional.length > 0 ? positional : listAllModuleDirs(projectRoot);
  if (moduleDirs.length === 0) {
    console.error('Error: no modules found under src/modules.');
    process.exit(1);
  }

  let hadWarnings = false;
  let hadErrors = false;

  for (const moduleDir of moduleDirs) {
    console.log(`\n${moduleDir}:`);

    let reports;
    try {
      reports = generateModule(projectRoot, moduleDir, { dryRun });
    } catch (err) {
      console.error(`  Error: ${(err as Error).message}`);
      hadErrors = true;
      continue;
    }

    for (const report of reports) {
      console.log(`  ${report.model}:`);
      for (const file of report.filesCreated) {
        console.log(`    created ${path.relative(projectRoot, file)}`);
      }
      for (const file of report.filesWritten) {
        console.log(`    ${dryRun ? 'would write' : 'wrote'} ${path.relative(projectRoot, file)}`);
      }
      for (const splice of report.splicesApplied) {
        console.log(`    ${dryRun ? 'would splice' : 'spliced'} ${splice}`);
      }
      for (const missing of report.splicesMissing) {
        console.warn(`    ! could not find "${missing.name}" in ${path.relative(projectRoot, missing.file)} — left untouched`);
        hadWarnings = true;
      }
      for (const warning of report.warnings) {
        console.warn(`    ! ${warning}`);
        hadWarnings = true;
      }
      if (report.registered) {
        console.log('    registered in module class');
      }
    }
  }

  if (dryRun) console.log('\nDry run — no files were written.');
  if (hadWarnings) console.log('\nCompleted with warnings — review the lines above.');
  if (hadErrors) process.exit(1);
}

main();
