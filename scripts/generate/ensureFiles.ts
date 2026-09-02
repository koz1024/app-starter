import type { ModuleNames } from '../scaffold/naming';
import { renderTemplateIfMissing } from '../scaffold/render';

/**
 * Every per-model file `scaffold module` would have created, other than
 * `domain/models/<Model>.ts` (the model itself, which is the input to
 * `generate`, never an output) and the Drizzle schema (always rewritten in
 * full by `emitDrizzleSchema`, never templated).
 */
const PER_MODEL_TEMPLATES = [
  'application/services/__Model__Service.ts.tpl',
  'infrastructure/controllers/__Model__ApiController.ts.tpl',
  'infrastructure/controllers/__Model__WebController.ts.tpl',
  'infrastructure/stores/__Model__Store.ts.tpl',
  'tests/application/__Model__Service.test.ts.tpl',
  'tests/domain/__Model__.test.ts.tpl',
  'views/__model__Detail.hbs.tpl',
  'views/__model__Edit.hbs.tpl',
  'views/__model__List.hbs.tpl',
  'views/__model__New.hbs.tpl',
];

export interface EnsureFilesResult {
  created: string[];
}

/**
 * Creates whichever of a model's controller/service/store/view/test files
 * don't exist yet, rendered from `scripts/templates/module/` — the same
 * templates `scaffold module` uses. Files that already exist (hand-written
 * or from a previous `generate` run) are left untouched; only their
 * regenerated *blocks* are later spliced in by `splice.ts`.
 */
export function ensureModelFiles(templatesRoot: string, targetRoot: string, names: ModuleNames): EnsureFilesResult {
  const created: string[] = [];
  for (const relative of PER_MODEL_TEMPLATES) {
    const target = renderTemplateIfMissing(templatesRoot, targetRoot, names, relative);
    if (target) created.push(target);
  }
  return { created };
}
