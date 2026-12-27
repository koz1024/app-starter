
## The What

> The original design, kept as the record of why. Superseded since: the `scaffold module` / `scaffold generate` scripts and their templates described here were replaced in 3.0.0 by `npm run generate` ([GENERATOR.md](GENERATOR.md)) and the [standard module](standard-module/README.md); [CHANGELOG.md](CHANGELOG.md) says why.

1. NestJS as a backend
2. Drizzle as a query builder
3. SSR/CSR mixed approach: HBS, HTMX with extension, Nest's interceptor (see below)
4. Alpine+HTMX as a frontend ?
5. A script that creates a module structure: `scaffold module <name>`
6. A script that moves pure model to a drizzle table definition & creates boilerplate (CRUD): `scaffold generate <modulename>`
7. A skill that generates feature or module (preferably, separate skills)

### Folder structure

```
modules/
 <name>/
  infrastructure/
   controllers/
    ModelNameApiController.ts # NestJS
    ModelNameWebController.ts # NestJS
   schemas/
    tableName.ts # drizzle
   stores/
    tableName.ts # drizzle to Entity
  application/
   services/
    serviceName.ts # called by a controller, calls store (in most cases). Boilerplate for CRUD
   queries/
   commands/
   ports/ # interfaces of other modules queries and commands
   dtos/ # remove it. user-input-to-controller should be as NestJS pipes
  views/
   viewName.html # HBS+HTMX+Alpine or pure HTML. This is passed by controllers
  domain/
   models/
    modelName.ts # pure TS – no dependencies. Fields, and business logic (core one)
   valueObjects/
    voName.ts # pure TS – no dependencies.
shared/
 auth/ # auth-related (common guard)
 persistence/ # drizzle init
 services/ # shared services
 providers/ # shared providers (such as StripeProvider, or OpenRouterProvider)
 ui/ # shared ui
  components/
  templates/
../web/ # (out of src) – static files
 /css/
 /js/
  app.js # extension for HTMX is here
 /imgs/ 
```

### CSR/SSR mixed approach

#### Nest's interceptor:

```typescript
import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { map } from 'rxjs/operators';
import { Response, Request } from 'express';
import * as fs from 'fs/promises';
import * as path from 'path';

// Pass the relative path, e.g., 'posts/views/index'
export function RenderX(templatePath: string) {
  @Injectable()
  class HybridRenderInterceptor implements NestInterceptor {
    async intercept(context: ExecutionContext, next: CallHandler) {
      const ctx = context.switchToHttp();
      const request = ctx.getRequest<Request>();
      const response = ctx.getResponse<Response>();

      const isHtmx = request.headers['hx-request'] === 'true';

      return next.handle().pipe(
        map(async (data) => {
          if (isHtmx) {
            // Read the raw HBS file from the specific module's view folder
            const fullPath = path.join(
              process.cwd(),
              'src',
              'modules',
              `${templatePath}.hbs`
            );
            const template = await fs.readFile(fullPath, 'utf8');

            return { template, data };
          } else {
            // Normal browser visit: Render full HTML page
            return response.render(templatePath, data);
          }
        })
      );
    }
  }
  return UseInterceptors(HybridRenderInterceptor);
}
```

#### HTMX's extension

!!! Instead of mustache – use Handlebars:
```html
<script src="https://cdn.jsdelivr.net/npm/handlebars@latest/dist/handlebars.min.js"></script>
<script>
    //...
    const template = Handlebars.compile(payload.template);
    return template(payload.data);
    //..
</script>
```

```javascript
<!-- Load HTMX and Mustache -->
<script src="https://unpkg.com/htmx.org@1.9.10"></script>
<script src="https://unpkg.com/mustache@latest"></script> <!-- use handlebars instead ! -->

<script>
  htmx.defineExtension('hybrid-render', {
    transformResponse: function (text, xhr, elt) {
      try {
        // Attempt to parse the response as JSON
        const payload = JSON.parse(text);

        // Check if it matches our custom NestJS structure
        if (payload && payload.template && payload.data) {
          // Render the raw template string with the data
          return Mustache.render(payload.template, payload.data); // use handlebars instead !
        }
      } catch (e) {
        // If it's not JSON, or parsing fails, just return the raw text.
        // This allows standard HTML responses to still work normally.
      }
      return text;
    },
  });
</script>
```

Why this is a great setup:
 - Frontend purity: Your HTML remains entirely declarative (hx-get, hx-target). You don't have to write manual event listeners or fetch wrappers.
 - Backend purity: Your controller logic remains simple (@RenderX('posts')). The backend doesn't need to know about partials versus layouts.
 - Graceful degradation: If a user opens /posts in a new tab (without HTMX), the hx-request header won't be there, and NestJS will serve the fully rendered HTML page securely and predictably.

**Open question**: shared components. If Server-side rendered, HBS can "bundle" them, but what about Client-side render?

### shared

#### persistence

```typescript
import mysql from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
const connection = mysql.createPool(process.env.DATABASE_URL!);
export const db = drizzle(connection);
export type AppDb = typeof db;
```

#### auth (example)

```typescript
//guard:
import {
  Injectable, CanActivate, ExecutionContext, UnauthorizedException, ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ROLES_KEY } from './Roles.decorator';
import type { JwtUser } from './JwtUser';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector, private jwtService: JwtService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const requiredRoles: string[] = this.reflector.getAllAndOverride(ROLES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]) ?? ['all'];

    const req = ctx.switchToHttp().getRequest();

    if (requiredRoles.includes('all')) return true;

    const auth = req.headers?.authorization ?? '';
    if (!auth.startsWith('Bearer ')) {
      if (requiredRoles.includes('authenticated') || requiredRoles.includes('owner')) {
        throw new UnauthorizedException('Authentication required');
      }
      return true;
    }

    try {
      const user: JwtUser = await this.jwtService.verifyAsync(auth.slice(7));
      req.user = user;
    } catch {
      throw new UnauthorizedException('Invalid token');
    }

    if (requiredRoles.includes('authenticated')) return true;

    const user: JwtUser = req.user;
    if (requiredRoles.includes('owner')) return true; // owner check happens in the service

    if (!requiredRoles.includes(user.role ?? '')) {
      throw new ForbiddenException('Insufficient permissions');
    }
    return true;
  }
}

// decorator:
import { SetMetadata } from '@nestjs/common';
export const ROLES_KEY = 'roles';
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
```

### scripts

```shell
#!/usr/bin/env bash
npm run scriptname
```
and `package.json`:
```json
{
  "scripts": {
    "scriptname": "node scripts/scriptname.js"
  }
}
```

#### scaffold module <name>

Should only create folder&file structure for the module, and create CRUD: controllers (both API and Web), service, model (empty), store, and templates – all named as module name.

#### scaffold generate <name>

Should take domain models, analyze them, and generate CRUD: controllers, services, stores, and templates. If some file already exists – ask user: regenerate or skip.
Per model:
 - one service
 - one store
 - Web and Api controller
 - templates: list, single, edit, new

#### other

Add to the `package.json`:
- work with drizzle migrations