import fs from 'fs';
import type { ModuleNames } from './naming';

export interface RegisterResult {
  registered: boolean;
  reason?: string;
}

/**
 * Patches src/AppModule.ts to import and register the newly scaffolded
 * module. Idempotent: if the module is already imported, this is a no-op.
 * Never throws — if the file doesn't match the expected shape, it returns
 * a reason string so the caller can print a "register it by hand" warning
 * instead of leaving AppModule.ts half-edited.
 */
export function registerModule(appModulePath: string, names: ModuleNames): RegisterResult {
  if (!fs.existsSync(appModulePath)) {
    return { registered: false, reason: `${appModulePath} not found` };
  }

  let content = fs.readFileSync(appModulePath, 'utf8');

  if (content.includes(`./modules/${names.moduleDir}/${names.ModuleClass}`)) {
    return { registered: false, reason: `${names.ModuleClass} is already imported` };
  }

  const importLine = `import { ${names.ModuleClass} } from './modules/${names.moduleDir}/${names.ModuleClass}';`;

  const moduleImportRegex = /^import \{ \w+ \} from '\.\/modules\/[^']+';$/gm;
  const moduleImportMatches = [...content.matchAll(moduleImportRegex)];

  if (moduleImportMatches.length > 0) {
    const lastMatch = moduleImportMatches[moduleImportMatches.length - 1];
    const insertAt = lastMatch.index! + lastMatch[0].length;
    content = content.slice(0, insertAt) + '\n' + importLine + content.slice(insertAt);
  } else {
    // Fall back to appending after the last import statement in the file.
    const allImportRegex = /^import .+;$/gm;
    const allImportMatches = [...content.matchAll(allImportRegex)];
    if (allImportMatches.length === 0) {
      return { registered: false, reason: 'could not find an import statement to anchor on' };
    }
    const lastMatch = allImportMatches[allImportMatches.length - 1];
    const insertAt = lastMatch.index! + lastMatch[0].length;
    content = content.slice(0, insertAt) + '\n' + importLine + content.slice(insertAt);
  }

  const importsArrayRegex = /imports:\s*\[([\s\S]*?)\]/;
  const importsMatch = content.match(importsArrayRegex);
  if (!importsMatch) {
    return { registered: false, reason: `could not find "imports: [...]" in ${appModulePath}` };
  }

  const arrayBody = importsMatch[1];
  const trimmedBody = arrayBody.replace(/\s+$/, '');
  const needsComma = trimmedBody.trim().length > 0 && !trimmedBody.trimEnd().endsWith(',');
  const newBody = `${trimmedBody}${needsComma ? ',' : ''}\n    ${names.ModuleClass},\n  `;
  content = content.replace(importsArrayRegex, `imports: [${newBody}]`);

  fs.writeFileSync(appModulePath, content, 'utf8');
  return { registered: true };
}
