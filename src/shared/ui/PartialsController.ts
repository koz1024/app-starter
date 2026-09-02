import { Controller, Get } from '@nestjs/common';
import fs from 'fs/promises';
import path from 'path';
import { Roles } from '../auth/Roles.decorator';

/**
 * Exposes HBS partials as JSON so web/js/app.js can register them
 * with Handlebars.registerPartial before the hybrid-render extension runs.
 */
@Controller('_partials')
export class PartialsController {
  @Get()
  @Roles('all')
  async getPartials(): Promise<Record<string, string>> {
    const dir = path.join(import.meta.dirname, 'views', 'components');
    let entries: string[] = [];
    try {
      entries = await fs.readdir(dir);
    } catch {
      return {};
    }

    const partials: Record<string, string> = {};
    await Promise.all(
      entries
        .filter((f) => f.endsWith('.hbs'))
        .map(async (f) => {
          const name = f.replace(/\.hbs$/, '');
          partials[name] = await fs.readFile(path.join(dir, f), 'utf8');
        }),
    );
    return partials;
  }
}
