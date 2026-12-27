import { Controller, Get } from '@nestjs/common';
import fs from 'fs/promises';
import path from 'path';
import { Roles } from '../auth/Roles.decorator';
import { partialDirs } from './partialDirs';

/**
 * Exposes HBS partials (the kit's and every module's) as JSON so web/js/app.js can register them
 * with Handlebars.registerPartial before the hybrid-render extension runs.
 */
@Controller('_partials')
export class PartialsController {
  @Get()
  @Roles('all')
  async getPartials(): Promise<Record<string, string>> {
    const partials: Record<string, string> = {};
    for (const dir of partialDirs(path.resolve(import.meta.dirname, '..', '..'))) {
      let entries: string[] = [];
      try {
        entries = await fs.readdir(dir);
      } catch {
        continue;
      }
      await Promise.all(
        entries
          .filter((f) => f.endsWith('.hbs'))
          .map(async (f) => {
            const name = f.replace(/\.hbs$/, '');
            partials[name] = await fs.readFile(path.join(dir, f), 'utf8');
          }),
      );
    }
    return partials;
  }
}
