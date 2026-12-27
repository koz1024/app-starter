# NestJS + Drizzle + HTMX App Template

A NestJS application template with clean-architecture modules, Drizzle ORM on MySQL, and a mixed SSR/CSR frontend built with Handlebars, HTMX and Alpine — no bundler required. See [ADR.md](ADR.md) for the original design rationale and [ANNOTATIONS.md](ANNOTATIONS.md) for the domain model tags `npm run generate` reads. What a module looks like is shown by the [standard module](standard-module/README.md).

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
    auth/         # RolesGuard, Sessions, @Roles, @CurrentUser, JwtUser type
    persistence/  # Drizzle pool + PersistenceModule (global), SQL helpers
    events/       # in-process EventBus (global)
    errors/       # asBadRequest, requireText
    forms/        # form-parsing helpers for web controllers
    tests/support # helpers for the Playwright e2e specs
    html/         # cleaning of HTML that users write
    csv/          # CSV text and downloads
    http/         # larger JSON bodies on chosen paths
    jobs/         # database-backed job queue, schedules and worker (global)
    time/         # calendar dates, local time in a timezone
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
  js/app.js         # registers shared partials + the HTMX hybrid-render extension; errors, toasts, navigation
  js/popup*.js, confirm-dialog.js, menu.js, settings-tabs.js  # see WEB.md
scripts/
  seed.ts           # creates the admin user from ADMIN_EMAIL / ADMIN_PASSWORD
  generate.ts       # `npm run generate` — writes the *.generated.ts files from the models (see below)
  generate/         # its implementation and tests
  checkBoundaries.ts, verify.ts, test.ts, e2e.ts, usage.ts, jobs.ts  # see the scripts table
drizzle/            # generated SQL migrations + snapshots
.claude/            # the agents and the groom-feature / implement-feature skills (see AGENTS.md)
docs/system/        # the kit's docs; docs/app/ is the app's
  standard-module/  # a complete example module, typechecked and tested: the pattern for new code
```

The modules today: `auth` (users, JWT login/register), `integration`, `payment` and `cms` (a `Page` entity, publicly readable, changed by its author or an admin). `integration` and `payment` are optional features ([001](../app/features/001-integration.md), [002](../app/features/002-payment.md) say how to remove them). `cms` is there to be used, changed or deleted; [000-cms.md](../app/features/000-cms.md) describes it, as an example of a feature doc. None of them is the pattern for new code: that is the [standard module](standard-module/README.md).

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
   npm run db:generate   # reads every src/{modules,shared}/**/infrastructure/schemas/*.ts, writes SQL into drizzle/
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

   The app listens on `http://localhost:<PORT>` (default `3000`). Visit `/` for the landing page, `/pages` (public) or `/login` to sign in as the seeded admin and manage pages at `/pages/new`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `development` / `production` |
| `PORT` | HTTP port the Nest app listens on |
| `APP_NAME` / `APP_TAGLINE` | The name shown in the navigation, on the landing page and to vendors (default "App"), and the optional line under it on the landing page |
| `DATABASE_URL` | mysql2 connection string, e.g. `mysql://root:password@localhost:3306/appdb` |
| `JWT_SECRET` | Signing secret for access tokens — set a long random value outside of dev |
| `JWT_EXPIRES_IN` | Token lifetime, e.g. `7d` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Credentials `db:seed` uses to create the initial admin account |
| `JOBS_WORKER` / `JOBS_CONCURRENCY` / `JOBS_POLL_MS` / `JOBS_LEASE_MS` / `JOBS_SHUTDOWN_MS` | Background jobs: worker `on` (default) or `off` for this process (it can still enqueue); jobs at once (5); poll wait (1000 ms); how long a dead worker's job stays claimed (60000 ms); how long shutdown waits for running jobs (25000 ms). The host's stop grace period must exceed `JOBS_SHUTDOWN_MS` (`docker stop` allows only 10 s by default). A separate worker is the same build with its own `PORT` and `JOBS_WORKER=on`, the web process set to `off`. |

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
| `npm run generate [-- <module>…]` | Write the `*.generated.ts` files (Drizzle schema, row mapping, DTOs, Zod schemas, test fixtures) from the models |
| `npm run check:generated` | Fail when a generated file is out of date or edited by hand |
| `npm run db:seed` | Create the admin user from `.env` if it doesn't already exist |
| `npm run check:boundaries` | Fail on an import that crosses a module boundary other than through `public.ts` |
| `npm test` / `npm run -s test:changed` / `npm run -s test:scoped -- <module>` | Unit tests: all, the modules with uncommitted changes, or the named ones |
| `npm run verify:up` / `verify:down` / `verify:status` | Throwaway MySQL container and compiled app for end-to-end checks (ports 3307 / 3999, `VERIFY_DB_PORT` / `VERIFY_APP_PORT`) |
| `npm run -s e2e [-- <module>… \| --feature NNN]` | Playwright specs against the verification environment |
| `npm run -s jobs -- dead [--type t] [--limit n]` / `-- retry <id>` / `-- retry --type t` | List dead background jobs, retry one or all of a type |
| `npm run usage` | Token usage per run of the latest Claude Code session in this repo |

## Auth model

- `POST /api/auth/register`, `/login`, `/logout` — JSON API, `login` also sets an httpOnly `access_token` cookie
- `/login`, `/register` — matching web pages
- `RolesGuard` (global, via `APP_GUARD`) reads `Authorization: Bearer <token>` first, falling back to the `access_token` cookie, so SSR pages, HTMX fragments and pure API clients all authenticate the same way. The token holds only the user id and a session version; the guard loads the user on every request (`Sessions`), so a changed role counts at once and a revoked session stops working. It always attempts this, so `req.user` (and therefore `user.isAdmin` in views) is populated even on public routes.
- `@Roles(...)` on a handler controls access:
  - no token → `401 Unauthorized` unless the route allows `all`
  - token present but wrong role → `403 Forbidden`
  - `all` → anyone, including anonymous
  - `authenticated` → any logged-in user
  - `owner` → any authenticated user at the guard; the real ownership check is the optional `ownerId` argument on service/store methods (see below)
  - any other string → must match `user.role` (e.g. `admin`)

Services and stores of an owned model take an optional `ownerId`, and controllers pass `ownerScope(user)` (`src/shared/auth/ownerScope.ts`): `undefined` for admins so they see every row, `user.sub` for everyone else. When it is passed, list/search are filtered to that owner and get/update/delete 404 if the row is not theirs.

## Rendering model (SSR + HTMX from one template)

`@RenderX('module/views/template')` on a web controller handler does one of two things, based on the `hx-request` header:

- **Full navigation** (no header): renders the `.hbs` file server-side through `hbs`, wrapped in `layouts/main`, and returns HTML.
- **HTMX request** (`hx-request: true`): reads the same `.hbs` source as text and returns `{ template, data }` as JSON. `web/js/app.js` registers an HTMX `hybrid-render` extension that compiles that template client-side with Handlebars and swaps it in — no second template language, no duplicated markup.

Shared components (e.g. `nav.hbs`) live in `src/shared/ui/views/components/` and are registered as `hbs` partials for the server path. `GET /_partials` exposes the same sources as JSON so `app.js` can register them with `Handlebars.registerPartial` once on boot, keeping one source of truth for both render paths.

## Validation: Zod in controllers, not `class-validator`

Controllers validate input with plain Zod schemas and `.safeParse(body)` inside the handler (see the standard module's controllers), instead of DTO classes + a global `ValidationPipe`. That's deliberate:

- No `class-validator`/`class-transformer` dependencies and no DTO-per-shape boilerplate class to keep in sync — a Zod schema is a plain object, and `z.infer<typeof Schema>` derives the TS type for free.
- Web and API controllers need different error responses on invalid input (Web returns `422` with `{ errors }` so the form can re-render inline; API throws `BadRequestException` for a standard `400` JSON error). A single global `ValidationPipe` forces one error shape everywhere; a `safeParse()` per handler makes that branch trivial and explicit.

### Two layers of validation (DDD / Clean Architecture)

This template distinguishes two different concerns that are easy to conflate:

- **Infrastructure-level (structural) validation** — "is `age` a number", "is `title` a non-empty string ≤ 255 chars". This is what the Zod schemas in controllers do. It only checks shape/type of the raw input, nothing about business meaning.
- **Domain-level (business rule) validation** — "a user must be 18+ to register", "a page can't be `published` without a `publishedAt`". These rules carry business meaning and belong in `domain/models/<Model>.ts` (or the service orchestrating it), not in a controller's Zod schema. A domain model should enforce its own invariants regardless of which entry point (Web controller, API controller, a future CLI or queue worker) constructs it.

Keep controller-level Zod schemas dumb (types/shapes only) and push "is this allowed" rules down into the domain layer.

## Adding a new module

Write it after the [standard module](standard-module/README.md): a complete example whose files are typechecked and tested with the rest of the repository. There is no command that creates a module; the code that only repeats a model's fields is generated, everything else is written for the feature. The steps are in [WORKFLOW.md](WORKFLOW.md):

1. Write `src/modules/<name>/domain/models/<Model>.ts`, tagged `@table(…)` ([ANNOTATIONS.md](ANNOTATIONS.md)).
2. `npm run generate -- <name>` writes the table, the row mapping, the DTOs, the Zod schemas and the test fixtures.
3. `npm run db:generate`, read the SQL, `npm run db:migrate`.
4. Write the store, service, controllers, views and tests the feature needs.
5. Register the module in `src/AppModule.ts` and add a nav link.
6. `npm run typecheck && npm run check:boundaries && npm run check:generated && npm test`.

## Generated code

A file named `*.generated.ts` belongs to the generator and is never edited; the generator never touches any other file. So `npm run generate` is safe to run at any time, and `npm run check:generated` can tell when somebody forgot to. The files, the rules for models and the limitations are in [GENERATOR.md](GENERATOR.md).

## License

The starter is licensed under the Apache License 2.0 — see [LICENSE](../../LICENSE) and [NOTICE](../../NOTICE). Applications built from it are yours; the license only asks that copies and derivatives of the template itself keep the license and notice files and state significant changes.
