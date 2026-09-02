import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './AppModule';
import cookieParser from 'cookie-parser';
import hbs from 'hbs';
import path from 'path';
import { existsSync } from 'fs';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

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

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`App running on http://localhost:${port}`);
}

bootstrap();
