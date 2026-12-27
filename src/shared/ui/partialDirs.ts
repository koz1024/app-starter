import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

/**
 * Folders whose `.hbs` files are Handlebars partials: the kit's `shared/ui/views/components`
 * plus every existing `modules/<module>/views/partials`. A partial's name is its file name.
 */
export function partialDirs(srcDir: string): string[] {
  const dirs = [path.join(srcDir, 'shared', 'ui', 'views', 'components')];
  const modulesDir = path.join(srcDir, 'modules');
  if (!existsSync(modulesDir)) return dirs;
  for (const entry of readdirSync(modulesDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(modulesDir, entry.name, 'views', 'partials');
    if (existsSync(dir)) dirs.push(dir);
  }
  return dirs;
}
