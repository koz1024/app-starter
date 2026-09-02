import fs from 'fs';
import path from 'path';
import type { ModuleNames } from './naming';

const TOKEN_ORDER: (keyof ModuleNames)[] = [
  'ModuleClass',
  'TitlePlural',
  'Title',
  'Model',
  'models',
  'model',
  'table',
  'moduleDir',
  'routePrefix',
];

export function applyTokens(input: string, names: ModuleNames): string {
  let result = input;
  for (const key of TOKEN_ORDER) {
    result = result.split(`__${key}__`).join(names[key]);
  }
  return result;
}

function walk(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(fullPath));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

export interface RenderResult {
  created: string[];
}

/**
 * Renders every `*.tpl` file under `templatesRoot` into `targetRoot`,
 * substituting `__Token__` placeholders (see naming.ts) in both file/folder
 * names and file contents, and stripping the trailing `.tpl` extension.
 */
export function renderModuleTemplates(
  templatesRoot: string,
  targetRoot: string,
  names: ModuleNames,
  options: { force?: boolean } = {},
): RenderResult {
  if (!fs.existsSync(templatesRoot)) {
    throw new Error(`Templates directory not found: ${templatesRoot}`);
  }

  if (fs.existsSync(targetRoot)) {
    if (!options.force) {
      throw new Error(
        `Target directory already exists: ${targetRoot}\nPass --force to overwrite, or pick a different module name.`,
      );
    }
  } else {
    fs.mkdirSync(targetRoot, { recursive: true });
  }

  const templateFiles = walk(templatesRoot).filter((f) => f.endsWith('.tpl'));
  const created: string[] = [];

  for (const templateFile of templateFiles) {
    const relative = path.relative(templatesRoot, templateFile);
    const renderedRelative = applyTokens(relative, names).replace(/\.tpl$/, '');
    const targetPath = path.join(targetRoot, renderedRelative);

    const content = fs.readFileSync(templateFile, 'utf8');
    const renderedContent = applyTokens(content, names);

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, renderedContent, 'utf8');
    created.push(targetPath);
  }

  return { created };
}

/**
 * Renders one `*.tpl` file (given a path relative to `templatesRoot`) into
 * `targetRoot`, but only if the rendered target doesn't already exist.
 * Used by `scaffold generate` to fill in a model's missing controller,
 * service, store, view or test files without disturbing anything that's
 * already there — unlike `renderModuleTemplates`, this never overwrites.
 */
export function renderTemplateIfMissing(
  templatesRoot: string,
  targetRoot: string,
  names: ModuleNames,
  relativeTemplatePath: string,
): string | null {
  const templateFile = path.join(templatesRoot, relativeTemplatePath);
  if (!fs.existsSync(templateFile)) {
    throw new Error(`Template not found: ${templateFile}`);
  }

  const renderedRelative = applyTokens(relativeTemplatePath, names).replace(/\.tpl$/, '');
  const targetPath = path.join(targetRoot, renderedRelative);
  if (fs.existsSync(targetPath)) return null;

  const content = fs.readFileSync(templateFile, 'utf8');
  const renderedContent = applyTokens(content, names);

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, renderedContent, 'utf8');
  return targetPath;
}
