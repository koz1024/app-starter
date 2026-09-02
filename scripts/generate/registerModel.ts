import fs from 'fs';
import type { ModuleNames } from '../scaffold/naming';

export interface RegisterModelResult {
  registered: boolean;
  reason?: string;
}

interface Addition {
  importLine: string;
  symbol: string;
  arrayKey: 'controllers' | 'providers';
}

function additionsFor(names: ModuleNames): Addition[] {
  return [
    {
      importLine: `import { ${names.Model}ApiController } from './infrastructure/controllers/${names.Model}ApiController';`,
      symbol: `${names.Model}ApiController`,
      arrayKey: 'controllers',
    },
    {
      importLine: `import { ${names.Model}WebController } from './infrastructure/controllers/${names.Model}WebController';`,
      symbol: `${names.Model}WebController`,
      arrayKey: 'controllers',
    },
    {
      importLine: `import { ${names.Model}Service } from './application/services/${names.Model}Service';`,
      symbol: `${names.Model}Service`,
      arrayKey: 'providers',
    },
    {
      importLine: `import { ${names.Model}Store } from './infrastructure/stores/${names.Model}Store';`,
      symbol: `${names.Model}Store`,
      arrayKey: 'providers',
    },
  ];
}

/**
 * Patches an existing `@Module({ controllers: [...], providers: [...] })`
 * class to wire in a model's controllers, service and store. Idempotent —
 * symbols already present (in an import or either array) are skipped.
 * Never throws; a shape it doesn't recognise is reported as a `reason` so
 * the caller can print a "wire it up by hand" warning instead of leaving
 * the file half-edited, mirroring `registerModule.ts`.
 */
export function registerModelInModule(moduleFilePath: string, names: ModuleNames): RegisterModelResult {
  if (!fs.existsSync(moduleFilePath)) {
    return { registered: false, reason: `${moduleFilePath} not found` };
  }

  let content = fs.readFileSync(moduleFilePath, 'utf8');
  let changed = false;

  for (const addition of additionsFor(names)) {
    if (content.includes(addition.symbol)) continue;

    const allImportRegex = /^import .+;$/gm;
    const importMatches = [...content.matchAll(allImportRegex)];
    if (importMatches.length === 0) {
      return { registered: changed, reason: `could not find an import statement to anchor on in ${moduleFilePath}` };
    }
    const lastImport = importMatches[importMatches.length - 1];
    const insertAt = lastImport.index! + lastImport[0].length;
    content = content.slice(0, insertAt) + '\n' + addition.importLine + content.slice(insertAt);

    const arrayRegex = new RegExp(`${addition.arrayKey}:\\s*\\[([\\s\\S]*?)\\]`);
    const arrayMatch = content.match(arrayRegex);
    if (!arrayMatch) {
      return { registered: changed, reason: `could not find "${addition.arrayKey}: [...]" in ${moduleFilePath}` };
    }
    const body = arrayMatch[1].replace(/\s+$/, '');
    const needsComma = body.trim().length > 0 && !body.trimEnd().endsWith(',');
    const newBody = `${body}${needsComma ? ',' : ''}\n    ${addition.symbol},\n  `;
    content = content.replace(arrayRegex, `${addition.arrayKey}: [${newBody}]`);
    changed = true;
  }

  if (changed) fs.writeFileSync(moduleFilePath, content, 'utf8');
  return { registered: changed };
}
