# NestJS + Drizzle + HTMX App Template

A NestJS application template with clean-architecture modules, Drizzle ORM on MySQL, and a mixed SSR/CSR frontend built with Handlebars, HTMX and Alpine — no bundler required. See [ADR.md](ADR.md) for the original design rationale and [ANNOTATIONS.md](ANNOTATIONS.md) for the domain model annotation format `scaffold generate` consumes.

## Stack

- **NestJS 12** — controllers, guards, interceptors, DI
- **Drizzle ORM 0.45** (+ `drizzle-kit` 0.31) on **mysql2**
- **hbs** 4.3 as the Express view engine (server-side rendering)
- **HTMX 2** + **Alpine 3** + **Handlebars 4.7** (compiler build) from CDN for the client-side render path
- **@nestjs/jwt** + **bcryptjs** for auth, **zod 4** for input validation in pipes/controllers
- **swc** for compilation (no `ts-node`/webpack), **tsx** for one-off scripts

## Folder structure

```
src/
  shared/
    auth/         # RolesGuard, @Roles, @CurrentUser, JwtUser type
    persistence/  # Drizzle pool + PersistenceModule (global), SQL helpers
    events/       # in-process EventBus (global)
    errors/       # asBadRequest, requireText
    forms/        # form-parsing helpers for web controllers
    tests/support # helpers for the Playwright e2e specs
    ui/           # RenderX interceptor, error filter, layouts, shared components, /_partials
  modules/
    <name>/
      domain/           # Pure TS models + value objects (no framework deps)
      application/      # Services (business orchestration)
      infrastructure/   # Controllers (API + Web), stores, Drizzle schemas
      views/            # .hbs templates, shared by SSR and HTMX render paths
      <Name>Module.ts
web/                # served at /static — outside src, no compilation needed
  css/app.css
  js/app.js         # registers shared partials + the HTMX hybrid-render extension
scripts/
  seed.ts           # creates the admin user from ADMIN_EMAIL / ADMIN_PASSWORD
  scaffold.ts       # `npm run scaffold -- module <name>` — generates a new module (see below)
  templates/module/ # placeholder templates scaffold.ts renders
  checkBoundaries.ts, verify.ts, test.ts, e2e.ts, usage.ts  # see the scripts table
drizzle/            # generated SQL migrations + snapshots
.claude/            # the agents and the groom-feature / implement-feature skills (see AGENTS.md)
docs/system/        # the kit's docs; docs/app/ is the app's
```

Two modules exist today: `auth` (users, JWT login/register) and `cms` (a `Page` entity, publicly readable, changed by its author or an admin). `cms` is the worked example: [docs/app/features/000-cms.md](../app/features/000-cms.md) describes it as a feature, and its e2e spec is the model for new ones. Generated modules differ from it in one way: they are owner-scoped (logged-in only, each user sees their own rows).

## Prerequisites

- Node.js 20+
- Docker (for the bundled MySQL) — or any reachable MySQL 8 instance

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy the env file and fill in secrets:

   ```bash
   cp .env.example .env
   ```

3. Start MySQL:

   ```bash
   docker compose up -d
   ```

4. Generate and apply migrations:

   ```bash
   npm run db:generate   # reads every modules/**/infrastructure/schemas/*.ts, writes SQL into drizzle/
   npm run db:migrate    # applies pending migrations to the database
   ```

5. Seed the admin user:

   ```bash
   npm run db:seed       # creates ADMIN_EMAIL / ADMIN_PASSWORD as role "admin" (no-op if it already exists)
   ```

6. Run the app:

   ```bash
   npm run start:dev     # builds with swc in watch mode + runs with --watch
   ```

   The app listens on `http://localhost:<PORT>` (default `3000`). Visit `/pages` (public) or `/login` to sign in as the seeded admin and manage pages at `/pages/new`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `development` / `production` |
| `PORT` | HTTP port the Nest app listens on |
| `DATABASE_URL` | mysql2 connection string, e.g. `mysql://root:password@localhost:3306/appdb` |
| `JWT_SECRET` | Signing secret for access tokens — set a long random value outside of dev |
| `JWT_EXPIRES_IN` | Token lifetime, e.g. `7d` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Credentials `db:seed` uses to create the initial admin account |

## Scripts

| Command | Description |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Compiles `src` with swc to `dist`, copies `.hbs` assets |
| `npm run start` | Runs the compiled app from `dist` |
| `npm run start:dev` | Build + run in watch mode (recompiles and restarts on change) |
| `npm run start:debug` | Same as `start:dev` with the Node inspector attached |
| `npm run db:generate` | Diff Drizzle schemas against the last snapshot, emit new SQL migration(s) |
| `npm run db:migrate` | Apply pending migrations to `DATABASE_URL` |
| `npm run db:push` | Push schema changes directly without generating a migration (prototyping only) |
| `npm run db:studio` | Open Drizzle Studio against the configured database |
| `npm run scaffold -- module <name>` | Generate a new module at `src/modules/<name>` and register it in `AppModule.ts` |
| `npm run scaffold -- generate <module>` | Regenerate the Drizzle schema, controller Zod schemas, service DTOs and test fixtures for every annotated model in a module |
| `npm run db:seed` | Create the admin user from `.env` if it doesn't already exist |
| `npm run check:boundaries` | Fail on an import that crosses a module boundary other than through `public.ts` |
| `npm test` / `npm run -s test:changed` / `npm run -s test:scoped -- <module>` | Unit tests: all, the modules with uncommitted changes, or the named ones |
| `npm run verify:up` / `verify:down` / `verify:status` | Throwaway MySQL container and compiled app for end-to-end checks (ports 3307 / 3999, `VERIFY_DB_PORT` / `VERIFY_APP_PORT`) |
| `npm run -s e2e [-- <module>… \| --feature NNN]` | Playwright specs against the verification environment |
| `npm run usage` | Token usage per run of the latest Claude Code session in this repo |

## Auth model

- `POST /api/auth/register`, `/login`, `/logout` — JSON API, `login` also sets an httpOnly `access_token` cookie
- `/login`, `/register` — matching web pages
- `RolesGuard` (global, via `APP_GUARD`) reads `Authorization: Bearer <token>` first, falling back to the `access_token` cookie, so SSR pages, HTMX fragments and pure API clients all authenticate the same way. It always attempts to parse the token so `req.user` (and therefore `user.isAdmin` in views) is populated even on public routes.
- `@Roles(...)` on a handler controls access:
  - no token → `401 Unauthorized` unless the route allows `all`
  - token present but wrong role → `403 Forbidden`
  - `all` → anyone, including anonymous
  - `authenticated` → any logged-in user
  - `owner` → any authenticated user at the guard; the real ownership check is the optional `ownerId` argument on generated service/store methods (see below)
  - any other string → must match `user.role` from the JWT (e.g. `admin`)

Generated CRUD (from `scaffold module` / `scaffold generate`) threads an optional `ownerId` through controller → service → store. When it is passed, list/search are filtered to that owner and get/update/delete 404 if the row is not theirs; omit it for unscoped access. Controllers pass `ownerScope(user)` (`src/shared/auth/ownerScope.ts`) — `undefined` for admins so they see every row, `user.sub` for everyone else. A model without `@owner` does not get the argument.

## Rendering model (SSR + HTMX from one template)

`@RenderX('module/views/template')` on a web controller handler does one of two things, based on the `hx-request` header:

- **Full navigation** (no header): renders the `.hbs` file server-side through `hbs`, wrapped in `layouts/main`, and returns HTML.
- **HTMX request** (`hx-request: true`): reads the same `.hbs` source as text and returns `{ template, data }` as JSON. `web/js/app.js` registers an HTMX `hybrid-render` extension that compiles that template client-side with Handlebars and swaps it in — no second template language, no duplicated markup.

Shared components (e.g. `nav.hbs`) live in `src/shared/ui/views/components/` and are registered as `hbs` partials for the server path. `GET /_partials` exposes the same sources as JSON so `app.js` can register them with `Handlebars.registerPartial` once on boot, keeping one source of truth for both render paths.

## Validation: Zod in controllers, not `class-validator`

Controllers validate input with plain Zod schemas and `.safeParse(body)` inside the handler (see `PageWebController`/`PageApiController`), instead of DTO classes + a global `ValidationPipe`. That's deliberate:

- No `class-validator`/`class-transformer` dependencies and no DTO-per-shape boilerplate class to keep in sync — a Zod schema is a plain object, and `z.infer<typeof Schema>` derives the TS type for free.
- Web and API controllers need different error responses on invalid input (Web returns `422` with `{ errors }` so the form can re-render inline; API throws `BadRequestException` for a standard `400` JSON error). A single global `ValidationPipe` forces one error shape everywhere; a `safeParse()` per handler makes that branch trivial and explicit.

### Two layers of validation (DDD / Clean Architecture)

This template distinguishes two different concerns that are easy to conflate:

- **Infrastructure-level (structural) validation** — "is `age` a number", "is `title` a non-empty string ≤ 255 chars". This is what the Zod schemas in controllers do. It only checks shape/type of the raw input, nothing about business meaning.
- **Domain-level (business rule) validation** — "a user must be 18+ to register", "a page can't be `published` without a `publishedAt`". These rules carry business meaning and belong in `domain/models/<Model>.ts` (or the service orchestrating it), not in a controller's Zod schema. A domain model should enforce its own invariants regardless of which entry point (Web controller, API controller, a future CLI or queue worker) constructs it.

Keep controller-level Zod schemas dumb (types/shapes only) and push "is this allowed" rules down into the domain layer.

## Adding a new module

Run the scaffolding script instead of boilderplainting or copying `src/modules/cms` by hand:

```bash
npm run scaffold module product      # or blogPost / blog-post / blog_post
```

This generates a complete, working module at `src/modules/<name>/` — domain model, Drizzle schema, store, service, API + Web controllers, all four `.hbs` views (`list`, `detail`, `new`, `edit`), and tests — with pagination, search, soft delete, `@RenderX`, `@Roles`, and owner-scoped CRUD (`ownerId?` on service/store methods, `ownerScope(user)` from the controllers). The placeholder model has a `name` field plus `@owner` `ownerId`. It also registers the new module in `src/AppModule.ts` automatically.

Flags: `--force` to overwrite an existing module folder, `--no-register` to skip the `AppModule.ts` edit.

After scaffolding:

1. `npm run db:generate && npm run db:migrate` — create the new table.
2. Add a nav link in `src/shared/ui/views/components/nav.hbs`.
3. Adjust fields in `domain/models/<Model>.ts`, annotating them per [ANNOTATIONS.md](ANNOTATIONS.md), then run `npm run scaffold -- generate <name>` to regenerate the Drizzle schema, store, controllers, service DTOs and test fixtures.
4. `npm run typecheck && npm test`.

The templates the script renders from live in `scripts/templates/module/` (`.tpl` files, so `tsc` doesn't try to typecheck their `__Token__` placeholders); the CLI itself is `scripts/scaffold.ts` plus `scripts/scaffold/*.ts` (naming, rendering, `AppModule.ts` registration) and `scripts/generate/*.ts` (model parsing, code emission, splicing).

## Generating code from a model (`scaffold generate`)

`npm run scaffold -- generate <module>` parses every `domain/models/*.ts` (and `domain/valueObjects/*.ts`) in a module and regenerates the code that mirrors its fields:

- `infrastructure/schemas/<table>.ts` — the whole Drizzle table file is rewritten.
- `Create<Model>Schema` / `Update<Model>Schema` in both `<Model>ApiController.ts` and `<Model>WebController.ts` — replaced in place.
- `Create<Model>Dto` / `Update<Model>Dto` in `<Model>Service.ts` — replaced in place.
- `tests/fixtures/<Model>.generated.ts` — a `make<Model>` factory and `Fake<Model>Store`, rewritten in full. When the model has `@owner`, the fake's query methods take `ownerId?` like the real store.
- `<Model>Store.searchBy<Field>` — spliced in place; takes `ownerId?` when the model has `@owner`.

If a model doesn't have a controller, service, store or view yet, `generate` creates them from `scripts/templates/module/` first, then splices in the model's fields.

See [ANNOTATIONS.md](ANNOTATIONS.md) for the JSDoc annotation vocabulary (`@unique`, `@column`, `@derive`, `@owner`, …) that drives generation, and for which files are regenerated on every run versus written once and left alone.

## License

The starter is licensed under the Apache License 2.0 — see [LICENSE](../../LICENSE) and [NOTICE](../../NOTICE). Applications built from it are yours; the license only asks that copies and derivatives of the template itself keep the license and notice files and state significant changes.
