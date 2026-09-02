import fs from 'fs';
import path from 'path';
import { deriveModelNamesForModule } from '../scaffold/naming';
import { parseModelFile } from './parseModel';
import { ensureModelFiles } from './ensureFiles';
import { emitDrizzleSchema } from './emit/drizzle';
import { emitZodSchemas, ControllerKind, TO_BOOLEAN_HELPER } from './emit/zod';
import { emitDtoInterfaces } from './emit/dto';
import { emitFixtures } from './emit/fixtures';
import { emitToModelMethod, emitSearchByMethod, findExistingSearchMethodName } from './emit/store';
import { spliceDeclarations, SpliceRequest } from './splice';
import { registerModelInModule } from './registerModel';
import type { ModelIR } from './types';

export interface GenerateOptions {
  dryRun?: boolean;
}

export interface GenerateReport {
  model: string;
  filesCreated: string[];
  filesWritten: string[];
  splicesApplied: string[];
  splicesMissing: { file: string; name: string }[];
  registered: boolean;
  warnings: string[];
}

function listModelFiles(modelsDir: string): string[] {
  if (!fs.existsSync(modelsDir)) return [];
  return fs
    .readdirSync(modelsDir)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => path.join(modelsDir, f));
}

/**
 * Regenerates the Drizzle table, both controllers' Zod schemas, the
 * service's DTOs, the store's `toModel`/`searchBy*` methods and the test
 * fixtures for every `domain/models/*.ts` file in `<moduleDir>`. Files a
 * model doesn't have yet (because it's a second model added to an existing
 * module) are created from `scripts/templates/module/` first.
 */
export function generateModule(projectRoot: string, moduleDir: string, options: GenerateOptions = {}): GenerateReport[] {
  const templatesRoot = path.join(projectRoot, 'scripts', 'templates', 'module');
  const targetRoot = path.join(projectRoot, 'src', 'modules', moduleDir);
  const modelsDir = path.join(targetRoot, 'domain', 'models');

  const modelFiles = listModelFiles(modelsDir);
  if (modelFiles.length === 0) {
    throw new Error(`No domain models found under ${path.relative(projectRoot, modelsDir)}`);
  }

  return modelFiles.map((modelFile) => generateForModel(projectRoot, templatesRoot, targetRoot, moduleDir, modelFile, options));
}

function generateForModel(
  projectRoot: string,
  templatesRoot: string,
  targetRoot: string,
  moduleDir: string,
  modelFile: string,
  options: GenerateOptions,
): GenerateReport {
  const ir = parseModelFile(modelFile);
  const names = deriveModelNamesForModule(ir.Model, moduleDir);

  const warnings: string[] = [];
  const filesCreated: string[] = [];
  const filesWritten: string[] = [];
  const splicesApplied: string[] = [];
  const splicesMissing: { file: string; name: string }[] = [];

  const rel = (p: string) => path.relative(projectRoot, p);

  if (!options.dryRun) {
    const ensured = ensureModelFiles(templatesRoot, targetRoot, names);
    filesCreated.push(...ensured.created);
  }

  // 1. Drizzle schema — whole file, always rewritten.
  const schemaPath = path.join(targetRoot, 'infrastructure', 'schemas', `${ir.table}.ts`);
  const schemaContent = emitDrizzleSchema(ir);
  writeFile(schemaPath, schemaContent, options.dryRun);
  filesWritten.push(schemaPath);

  // 2. Create/Update Zod schemas, spliced into both controllers.
  const apiControllerPath = path.join(targetRoot, 'infrastructure', 'controllers', `${ir.Model}ApiController.ts`);
  const webControllerPath = path.join(targetRoot, 'infrastructure', 'controllers', `${ir.Model}WebController.ts`);
  const controllerTargets: [string, ControllerKind][] = [
    [apiControllerPath, 'api'],
    [webControllerPath, 'web'],
  ];

  for (const [controllerPath, kind] of controllerTargets) {
    if (!fs.existsSync(controllerPath)) {
      warnings.push(`${rel(controllerPath)} does not exist — skipped Zod schema splice`);
      continue;
    }
    if (kind === 'web' && !options.dryRun) {
      ensureToBooleanHelper(controllerPath, ir);
    }
    const { createDecl, updateDecl } = emitZodSchemas(ir, kind);
    const requests: SpliceRequest[] = [
      { kind: 'const', name: `Create${ir.Model}Schema`, newText: createDecl },
      { kind: 'const', name: `Update${ir.Model}Schema`, newText: updateDecl },
    ];
    applySplices(controllerPath, requests, options.dryRun, splicesApplied, splicesMissing);
  }

  // 3. Create/Update DTOs, spliced into the service.
  const servicePath = path.join(targetRoot, 'application', 'services', `${ir.Model}Service.ts`);
  if (!fs.existsSync(servicePath)) {
    warnings.push(`${rel(servicePath)} does not exist — skipped DTO splice`);
  } else {
    const { createDecl, updateDecl } = emitDtoInterfaces(ir);
    const requests: SpliceRequest[] = [
      { kind: 'interface', name: `Create${ir.Model}Dto`, newText: createDecl },
      { kind: 'interface', name: `Update${ir.Model}Dto`, newText: updateDecl },
    ];
    applySplices(servicePath, requests, options.dryRun, splicesApplied, splicesMissing);
  }

  // 4. Store: the toModel projection, and searchBy<Field> if the model declares a @search field.
  const storePath = path.join(targetRoot, 'infrastructure', 'stores', `${ir.Model}Store.ts`);
  if (!fs.existsSync(storePath)) {
    warnings.push(`${rel(storePath)} does not exist — skipped store splice`);
  } else {
    const storeClassName = `${ir.Model}Store`;
    const requests: SpliceRequest[] = [
      { kind: 'method', name: 'toModel', className: storeClassName, newText: emitToModelMethod(ir) },
    ];
    if (ir.searchFields.length > 0) {
      const existingSearchMethod = findExistingSearchMethodName(storePath, storeClassName);
      if (existingSearchMethod) {
        requests.push({ kind: 'method', name: existingSearchMethod, className: storeClassName, newText: emitSearchByMethod(ir) });
      } else {
        warnings.push(`${rel(storePath)} has no searchBy* method to replace for @search field "${ir.searchFields[0]}"`);
      }
    }
    applySplices(storePath, requests, options.dryRun, splicesApplied, splicesMissing);
  }

  // 5. Test fixtures — whole file, always rewritten.
  const fixturesPath = path.join(targetRoot, 'tests', 'fixtures', `${ir.Model}.generated.ts`);
  writeFile(fixturesPath, emitFixtures(ir), options.dryRun);
  filesWritten.push(fixturesPath);

  // 6. Register the model's controllers/service/store in the module class, if not already.
  const moduleClassPath = path.join(targetRoot, `${names.ModuleClass}.ts`);
  let registered = false;
  if (!options.dryRun && fs.existsSync(moduleClassPath)) {
    const result = registerModelInModule(moduleClassPath, names);
    registered = result.registered;
    if (result.reason) warnings.push(`${rel(moduleClassPath)}: ${result.reason}`);
  } else if (!fs.existsSync(moduleClassPath)) {
    warnings.push(`${rel(moduleClassPath)} does not exist — skipped module registration`);
  }

  return { model: ir.Model, filesCreated, filesWritten, splicesApplied, splicesMissing, registered, warnings };
}

/** Inserts the `toBoolean` preprocessor ahead of the schema consts if the model has a boolean field and the file doesn't already define one. */
function ensureToBooleanHelper(controllerPath: string, ir: ModelIR): void {
  const needsHelper = ir.fields.some((f) => f.tsType === 'boolean');
  if (!needsHelper) return;

  const text = fs.readFileSync(controllerPath, 'utf8');
  if (text.includes('function toBoolean')) return;

  const marker = `const Create${ir.Model}Schema`;
  const idx = text.indexOf(marker);
  if (idx === -1) return; // schema not found yet — the splice step will warn separately

  const updated = `${text.slice(0, idx)}${TO_BOOLEAN_HELPER}\n\n${text.slice(idx)}`;
  fs.writeFileSync(controllerPath, updated, 'utf8');
}

function writeFile(targetPath: string, content: string, dryRun?: boolean): void {
  if (dryRun) return;
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, content, 'utf8');
}

function applySplices(
  filePath: string,
  requests: SpliceRequest[],
  dryRun: boolean | undefined,
  applied: string[],
  missing: { file: string; name: string }[],
): void {
  const label = path.basename(filePath);
  if (dryRun) {
    applied.push(...requests.map((r) => `${label}: ${r.name}`));
    return;
  }
  const result = spliceDeclarations(filePath, requests);
  applied.push(...result.applied.map((n) => `${label}: ${n}`));
  missing.push(...result.missing.map((n) => ({ file: filePath, name: n })));
}
