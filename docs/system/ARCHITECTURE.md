# Architecture rules

Layers, module boundaries, validation layers and code conventions of the starter kit. **This app's** module map, its events and its own traps are in [docs/app/architecture.md](../app/architecture.md).

## Architecture constraints

Layers, and the only direction dependencies may point (`infrastructure` → `application` → `domain`). The [standard module](standard-module/README.md) shows a file of each kind:

- `domain/` — pure TS models and value objects. Business rules and invariants live here. No framework imports.
- `application/services/` — orchestration: calls stores, enforces ownership, composes domain operations.
- `infrastructure/controllers/` — one `<Model>ApiController` (JSON) and one `<Model>WebController` (`@RenderX`) per model. Thin: validate, delegate, respond.
- `infrastructure/stores/` — Drizzle queries and row → model mapping. Nothing else talks to the database.
- `views/` — `.hbs`, shared by the SSR and HTMX render paths.

Cross-cutting code belongs in `src/shared/` (`auth/`, `persistence/`, `ui/`, `events/`, `errors/`, `forms/`), not duplicated per module.

**Modules are bounded contexts, and they only talk through `<module>/public.ts` and events** — never another module's `domain/`, services, stores or entities. `npm run check:boundaries` enforces it; see [Module boundaries](#module-boundaries) below. This app's module map is in [docs/app/architecture.md](../app/architecture.md); read it before adding a module or a cross-module call.

## Module boundaries

1. **Public surface.** Each module that others use has a `public.ts`. It re-exports only what other modules may use: query classes, read DTO types (`*View`), narrow commands, ports, and event types. A file in module X may import from module Y **only through `../Y/public`**. The one exception is a `*Module.ts` at the module root, which may import another module's root `*Module` for Nest wiring.
2. **No foreign entities.** Anything exported to another module returns plain read DTOs, not domain models (for example `type PageView = ReturnType<Page['toJSON']>`). A module never imports another module's `domain/` or `infrastructure/`.
3. **Events, not reach-in.** State changes other modules may care about are published on the in-process `EventBus` (`src/shared/events/EventBus.ts`, global). Handlers run after the publisher's write, and a failing handler is logged, never thrown at the publisher. `publish` awaits every handler in turn, so **a handler must stay fast**: work that takes real time (an LLM call, a PDF, anything calling a vendor) goes into the job queue, which the handler only enqueues into (see [Background jobs](#background-jobs)). To subscribe, inject `EventBus` and call `bus.on<E>(TYPE, handler)` in `onModuleInit`, importing the constant and type from the publisher's `public.ts`. List every event in [docs/app/architecture.md](../app/architecture.md).
4. **Crossing a boundary the other way.** When a lower module needs something only a higher one knows, the lower module owns a port (an interface plus a registry, exported from its `public.ts`) and the higher module registers an implementation in `onModuleInit`. `WebErrorRealms` (`src/shared/ui/errors`) is the kit's example: a module with its own layout or login registers a realm.
5. **Enforced.** `npm run check:boundaries` fails on any violation of rule 1. Run it with `typecheck` and `test`.

### Adding a module

1. Write the models, run `npm run generate -- <name>`, and write the other files after the [standard module](standard-module/README.md), as in [WORKFLOW.md](WORKFLOW.md). `drizzle.config.ts` picks up every module's `infrastructure/schemas/*.ts` by glob.
2. Register the module in `src/AppModule.ts`. Add `public.ts` with only what others need, when others need something.
3. Add a nav link in `src/shared/ui/views/components/nav.hbs`, and a row to the module map in [docs/app/architecture.md](../app/architecture.md).
4. Run `npm run check:boundaries`.

## Background jobs

`src/shared/jobs/` is a database-backed queue (tables `jobs` and `job_schedules`, global `JobsModule`). A module registers a handler per job type in `onModuleInit` (`JobRegistry.register`), enqueues with `JobQueue.enqueue({ type, payload, runAt?, uniqueKey? })`, and sets recurring schedules (every N minutes, or daily at a local time in a timezone) with `JobScheduler.set`, in `onApplicationBootstrap`, once every type is registered. The worker runs in the web process unless `JOBS_WORKER=off`; any process can enqueue. A failed job is retried up to 8 times with growing delays, then marked dead; a handler throws `PermanentJobError` to skip the retries. Dead jobs are listed and retried with `npm run -s jobs -- dead` and `-- retry`. While no type is registered the worker does nothing.

Rules for every job type:

- **Handlers must be idempotent**: a job can run more than once (a worker that died, or lost the database, is replaced and the job runs again).
- **Payloads, keys and error messages hold ids only**: finished and dead rows are kept forever, so never put texts or secrets in them. An app with frequent schedules should add a job that deletes old `succeeded` rows.
- **The unique key must determine the work**: while a job with the key is waiting, a second one is not added and its payload and run time are dropped.
- **There is no time limit per job**: every outside call (HTTP, LLM) needs its own timeout.
- **A frequent schedule should set a low `maxAttempts`**, as the next run comes soon anyway.
- **Something to undo or record when a job dies** goes in `onDead`: `register(type, handler, { onDead })` calls it with `{ id, payload }` when a job of the type dies (last try, `PermanentJobError`, or a worker that stopped on the last try). It must be idempotent; a failing hook is logged and not retried. Build an error that must hold no row values with `safeJobError(what, error)`.
- **Enqueuing is not part of the caller's transaction.** Work that involves money or syncing with an outside system also needs a reconciliation pass.
- Tests of other modules use `RecordingJobQueue` and `RecordingJobScheduler` (`src/shared/jobs/tests/`).

## Validation: two distinct layers

Conflating these is the most common mistake in this codebase:

- **Structural validation** — "is `age` a number", "is `title` a non-empty string ≤ 255 chars". Zod schemas in controllers, via `.safeParse(body)` in the handler. Keep them dumb: shapes and types only. They are generated (`<Model>.generated.ts`, next to the controllers); extend them for a field that isn't on the model, don't rewrite them.
- **Business rule validation** — "a user must be 18+", "a page can't be published without a `publishedAt`". Belongs in the domain model (or the service orchestrating it), so it holds regardless of entry point.

There is deliberately no global `ValidationPipe` and no `class-validator`: Web controllers return `422` with `{ errors }` so a form can re-render inline, while API controllers throw `BadRequestException` for a standard `400`. Per-handler `safeParse` keeps that branch explicit. Don't add DTO classes or a global pipe.

## Code conventions

- ESM (`"type": "module"`), TypeScript, 2-space indent, single quotes.
- `PascalCase.ts` for classes (`BookmarkService.ts`). A Drizzle schema file is named after its table and exports that same name: `order_items.generated.ts` for `@table(order_items)`, or `order_items.ts` when hand-written.
- `*.generated.ts` belongs to the generator: never edit one, never give a file of your own that name.
- swc compiles; there is no `ts-node` or webpack. `tsx` runs one-off scripts.
- Don't add a frontend build step, a bundler, or a second template engine — the no-bundler constraint is deliberate (see [ADR.md](ADR.md)).
