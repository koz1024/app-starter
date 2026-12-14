import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './AppModule';
import cookieParser from 'cookie-parser';
import hbs from 'hbs';
import path from 'path';
import { existsSync } from 'fs';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // The payment webhook verifies Stripe's signature over the exact bytes it received.
    rawBody: true,
  });

  // Lets OnApplicationShutdown hooks run on SIGTERM/SIGINT, so providers that hold
  // resources (a browser, a worker draining in-flight jobs) close them cleanly
  // instead of being cut off mid-request by a bare process exit.
  app.enableShutdownHooks();

  app.use(cookieParser());

  // import.meta.dirname = <root>/src in dev, <root>/dist in prod
  const dir = import.meta.dirname;
  const projectRoot = path.resolve(dir, '..');

  // "web" is copied next to the compiled output on build, so a distributed
  // "dist" folder is self-contained. Fall back to the project-root "web"
  // when running directly from source (no co-located "web" dir yet).
  const coLocatedWebDir = path.join(dir, 'web');
  const webDir = existsSync(coLocatedWebDir)
    ? coLocatedWebDir
    : path.join(projectRoot, 'web');

  app.useStaticAssets(webDir, { prefix: '/static' });

  app.setBaseViewsDir([
    path.join(dir, 'modules'),
    path.join(dir, 'shared', 'ui', 'views'),
  ]);
  app.setViewEngine('hbs');

  hbs.registerPartials(path.join(dir, 'shared', 'ui', 'views', 'components'));

  hbs.registerHelper('eq', (a: unknown, b: unknown) => a === b);
  hbs.registerHelper('json', (value: unknown) => JSON.stringify(value, null, 2));
  hbs.registerHelper('date', formatDate);

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`App running on http://localhost:${port}`);
}

// Keep in sync with the client-side copy in web/js/app.js.
function formatDate(value: unknown): string {
  if (value == null || value === '') return '';
  const date = new Date(value as string | number | Date);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

bootstrap();
