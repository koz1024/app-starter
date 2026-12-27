import fs from 'node:fs';
import path from 'node:path';
import { emitDto } from './emit/dto';
import { emitFixture } from './emit/fixture';
import { emitMapper } from './emit/mapper';
import { emitSchema } from './emit/schema';
import { HEADER_MARK } from './emit/text';
import { emitZod } from './emit/zod';
import { parseModelFile } from './parseModel';
import type { GeneratedFile, ModelIR } from './types';

const SUFFIX = '.generated.ts';

export interface ModuleResult {
  /** Models under the generator (they carry `@table`). */
  models: string[];
  written: string[];
  removed: string[];
  unchanged: number;
  /** `*.generated.ts` files without our header: not ours to delete. */
  foreign: string[];
}

/** Every file generated for one model. Pure: nothing is read or written. */
export function filesFor(ir: ModelIR): GeneratedFile[] {
  return [
    { path: `infrastructure/schemas/${ir.table}${SUFFIX}`, content: emitSchema(ir) },
    { path: `infrastructure/stores/${ir.Model}${SUFFIX}`, content: emitMapper(ir) },
    ...(ir.internal
      ? []
      : [
          { path: `application/dto/${ir.Model}${SUFFIX}`, content: emitDto(ir) },
          { path: `infrastructure/controllers/${ir.Model}${SUFFIX}`, content: emitZod(ir) },
        ]),
    { path: `tests/fixtures/${ir.Model}${SUFFIX}`, content: emitFixture(ir) },
  ];
}

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/**
 * Brings a module's `*.generated.ts` files in line with its models: writes those that differ and
 * removes those whose model (or table name) is gone. It never touches any other file. With
 * `dryRun` it only reports.
 */
export function generateModule(moduleDir: string, options: { dryRun?: boolean } = {}): ModuleResult {
  const modelsDir = path.join(moduleDir, 'domain/models');
  const modelFiles = fs.existsSync(modelsDir) ? fs.readdirSync(modelsDir).filter((f) => f.endsWith('.ts')).sort() : [];
  // Parse everything first, so an error in one model leaves the module untouched.
  const irs = modelFiles.map((f) => parseModelFile(path.join(modelsDir, f))).filter((ir): ir is ModelIR => ir !== null);
  const files = irs.flatMap(filesFor);

  const expected = new Set<string>();
  for (const file of files) {
    if (expected.has(file.path)) throw new Error(`Two models generate ${file.path}; give them different @table names.`);
    expected.add(file.path);
  }

  const result: ModuleResult = { models: irs.map((ir) => ir.Model), written: [], removed: [], unchanged: 0, foreign: [] };
  for (const file of files) {
    const target = path.join(moduleDir, file.path);
    if (fs.existsSync(target) && fs.readFileSync(target, 'utf8') === file.content) {
      result.unchanged++;
      continue;
    }
    result.written.push(file.path);
    if (options.dryRun) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }

  for (const full of walk(moduleDir).filter((f) => f.endsWith(SUFFIX))) {
    const relative = path.relative(moduleDir, full).split(path.sep).join('/');
    if (expected.has(relative)) continue;
    if (!fs.readFileSync(full, 'utf8').includes(HEADER_MARK)) {
      result.foreign.push(relative);
      continue;
    }
    result.removed.push(relative);
    if (!options.dryRun) fs.rmSync(full);
  }
  return result;
}
