# AGENTS.md

Guidance for AI agents working in this repository.

This is a **NestJS 12 + Drizzle (MySQL) + hbs/HTMX/Alpine** application template with clean-architecture modules and a code generator driven by annotated domain models.

Reference docs — read them before making non-trivial changes:

- [docs/system/README.md](docs/system/README.md) — stack, folder structure, scripts, auth and rendering models
- [docs/system/ANNOTATIONS.md](docs/system/ANNOTATIONS.md) — the model annotation vocabulary the generator consumes, and which files it owns
- [docs/system/ADR.md](docs/system/ADR.md) — original design rationale

## The one rule that matters

**The domain model is the source of truth. You write models and value objects; the generator writes the plumbing.**

Before hand-writing a Drizzle table, a Zod schema, a DTO or a test fixture, stop: `scaffold generate` produces all four from the model. Adding a field means editing `domain/models/<Model>.ts` and re-running `generate` — not touching five files by hand.

## Workflow

### 1. Scaffold the module

```bash
npm run scaffold module <modulename>     # e.g. product, blogPost, blog-post
```

Accepts camelCase, kebab-case or snake_case and normalises the names itself. Generates a complete working CRUD module at `src/modules/<name>/` (domain model, Drizzle schema, store, service, API + Web controllers, four `.hbs` views, tests) and registers it in `src/AppModule.ts`.

Flags: `--force` to overwrite an existing module folder, `--no-register` to skip the `AppModule.ts` edit.

**Passing flags requires the `--` separator or the wrapper script** — `npm run` consumes `--`-prefixed arguments itself, so `npm run scaffold module x --force` silently drops `--force`. Positional arguments forward fine either way. Use one of:

```bash
npm run scaffold -- module <name> --force
./scaffold module <name> --force
```

### 2. Write models and value objects — **only** them

This is the step where the thinking happens, and the only step where you should be authoring code by hand at this stage.

- `src/modules/<name>/domain/models/<Model>.ts` — fields (with JSDoc annotations) plus the business logic and invariants that belong to the entity.
- `src/modules/<name>/domain/valueObjects/<Name>.ts` — hand-written, never generated or modified. Follow the `Slug` convention: private constructor, a `create(raw)` factory that validates, a `fromExisting(value)` that wraps a trusted stored value, and `toString()`.

Both layers stay **pure TypeScript — no imports from NestJS, Drizzle, zod or anything in `infrastructure/`**.

Do not edit controllers, services, stores, schemas, views or fixtures yet. `generate` will create or update them, and editing them first just means resolving churn later.

Rules for the model itself:

- Declare `id`, `createdAt` and `updatedAt` in the field list and constructor params; the generator supplies their columns without needing a tag. Never declare `deletedAt` — it's infrastructure, and the store filters on it.
- Annotate fields with JSDoc tags for anything plain TS can't express: `@unique`, `@length(n)`, `@text`, `@default(v)`, `@column(name)`, `@min`/`@max`, `@pattern`, `@owner`, `@derive(from, Factory.method)`, `@input(mode)`, `@immutable`, `@search`, `@references(module.Model.field)`. Class-level: `@table`, `@no-timestamps`, `@no-soft-delete`, `@lookup(field)`. See [ANNOTATIONS.md](docs/system/ANNOTATIONS.md) for exact semantics.
- Supported field types are `string`, `number`, `boolean` and `Date` (plus value objects wrapping those). `float`, `decimal`, `json` and `enum` are a generator error, not a silent fallback.
- A field is treated as a value object when its declared class type differs from the constructor `params` type for that field (e.g. `readonly slug: Slug` with `slug: string` in params). The generator reads the underlying primitive from the value object's `fromExisting`.
- `src/modules/cms/domain/models/Page.ts` is the reference model; the annotated version of it is the worked example at the end of ANNOTATIONS.md.

### 3. Generate

```bash
npm run scaffold generate <modulename>
npm run scaffold -- generate <modulename> --dry-run     # preview, writes nothing
```

Runs over every `domain/models/*.ts` in the module. Use `--dry-run` first when regenerating a module that already has hand-written code.

Then apply the schema change and check the result:

```bash
npm run db:generate && npm run db:migrate
npm run typecheck && npm test
```

### 4. Adjust the UI

Views live in `src/modules/<name>/views/` as `<model>List.hbs`, `<model>Detail.hbs`, `<model>New.hbs`, `<model>Edit.hbs`. They are yours: created once from the templates, then never touched by `generate`. New fields do **not** appear in a view automatically — add them by hand.

- One template serves both render paths, so use plain Handlebars plus `hx-*` attributes and target `#main` for navigations. Don't introduce a second template language or a bundler.
- Shared components go in `src/shared/ui/views/components/` (registered as hbs partials for SSR, and served as JSON from `GET /_partials` so `web/js/app.js` can register them client-side).
- Add a nav link for the new module in `src/shared/ui/views/components/nav.hbs`.
- Static assets live in `web/` (served at `/static`) and are copied, not compiled.

### 5. Verify

```bash
npm run typecheck && npm test
npm run start:dev
```

## File ownership — do not hand-edit generated blocks

`generate` rewrites these without asking. Changes you make inside them are lost on the next run:

| Ownership | Files / blocks |
| --- | --- |
| **Rewritten in full, every run** | `infrastructure/schemas/<table>.ts`, `tests/fixtures/<Model>.generated.ts` |
| **Spliced in place, every run** | `Create<Model>Schema` / `Update<Model>Schema` in both controllers, `Create<Model>Dto` / `Update<Model>Dto` in the service, `<Model>Store.toModel` and its `searchBy<Field>` method |
| **Created if missing, then left alone** | domain models, value objects, controllers/services/stores outside the blocks above, views, hand-written tests |

Everything else in the module folder is untouched. If you need behaviour the generator doesn't produce, put it in the hand-owned part of the file (a new service method, a new store query) rather than editing a generated block.

## Architecture constraints

Layers, and the only direction dependencies may point (`infrastructure` → `application` → `domain`):

- `domain/` — pure TS models and value objects. Business rules and invariants live here. No framework imports.
- `application/services/` — orchestration: calls stores, enforces ownership, composes domain operations.
- `infrastructure/controllers/` — one `<Model>ApiController` (JSON) and one `<Model>WebController` (`@RenderX`) per model. Thin: validate, delegate, respond.
- `infrastructure/stores/` — Drizzle queries and row → model mapping. Nothing else talks to the database.
- `views/` — `.hbs`, shared by the SSR and HTMX render paths.

Cross-cutting code belongs in `src/shared/` (`auth/`, `persistence/`, `ui/`), not duplicated per module.

## Validation: two distinct layers

Conflating these is the most common mistake in this codebase:

- **Structural validation** — "is `age` a number", "is `title` a non-empty string ≤ 255 chars". Zod schemas in controllers, via `.safeParse(body)` in the handler. Keep them dumb: shapes and types only. These are generated; don't hand-write them.
- **Business rule validation** — "a user must be 18+", "a page can't be published without a `publishedAt`". Belongs in the domain model (or the service orchestrating it), so it holds regardless of entry point.

There is deliberately no global `ValidationPipe` and no `class-validator`: Web controllers return `422` with `{ errors }` so a form can re-render inline, while API controllers throw `BadRequestException` for a standard `400`. Per-handler `safeParse` keeps that branch explicit. Don't add DTO classes or a global pipe.

## Rendering: `@RenderX`, one template, two paths

`@RenderX('module/views/template')` on a Web controller handler branches on the `hx-request` header:

- no header → renders the `.hbs` server-side through `hbs`, wrapped in `layouts/main`, returns HTML
- `hx-request: true` → returns `{ template, data }` as JSON; the `hybrid-render` HTMX extension in `web/js/app.js` compiles it client-side with Handlebars

Consequence: a handler's return value is the template's data context in both paths. Don't add a second rendering mechanism, and don't put SSR-only constructs in a view.

## Auth

`RolesGuard` is global (`APP_GUARD`). It reads `Authorization: Bearer <token>`, falling back to the `access_token` cookie, and always attempts to parse so `req.user` (and `user.isAdmin` in views) is populated even on public routes.

`@Roles(...)` on a handler: `all` (anyone, including anonymous), `authenticated`, `owner` (checked in the service — see `assertOwnerOrAdmin`), or any role string matched against `user.role` (e.g. `admin`). Missing token → `401` unless the route allows `all`; wrong role → `403`.

Use `@CurrentUser()` to reach the JWT user. An `@owner` field is assigned from `user.sub` on create and is never accepted from a request body.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run scaffold module <name>` | Create a new module and register it in `AppModule.ts` |
| `npm run scaffold generate [<module>…]` | Regenerate schema, Zod schemas, DTOs, store mapping and fixtures from models (all modules if none named) |
| `npm run scaffold -- <cmd> … --<flag>` | Same, when passing flags (`--force`, `--no-register`, `--dry-run`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` / `npm run test:watch` | Node's built-in test runner over `src/modules/**/tests/**/*.test.ts` |
| `npm run db:generate` / `db:migrate` | Diff schemas into a SQL migration in `drizzle/` / apply pending migrations |
| `npm run db:push` | Push schema without a migration — prototyping only |
| `npm run db:studio` | Drizzle Studio |
| `npm run db:seed` | Create the admin user from `ADMIN_EMAIL` / `ADMIN_PASSWORD` |
| `npm run start:dev` | swc watch build + `node --watch` |
| `npm run build` / `npm start` | Compile to `dist` / run the compiled app |

## Migration hazards

`drizzle-kit` diffs the regenerated schema against the last snapshot in `drizzle/`, so:

- **Renaming a field** reads as a drop plus an add, and takes the data with it. Keep the column and rename only the property: change the field name and pin `@column` to the old column name.
- **Removing a field** is likewise destructive.
- Always read the generated SQL in `drizzle/` before running `db:migrate`.

## Conventions

- ESM (`"type": "module"`), TypeScript, 2-space indent, single quotes.
- `PascalCase.ts` for classes (`PageService.ts`), `camelCase.ts` for Drizzle schema files named after the table.
- swc compiles; there is no `ts-node` or webpack. `tsx` runs one-off scripts.
- Don't add a frontend build step, a bundler, or a second template engine — the no-bundler constraint is deliberate (see [ADR.md](docs/system/ADR.md)).
- Don't edit `docs/system/*` to describe app-specific features; app documentation goes in `docs/app/`.
- Prefer declarative changes (annotate the model, re-run `generate`) over imperative ones (hand-writing the code the generator would emit).
