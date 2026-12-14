# Building a feature with the generator

The step-by-step procedure for adding or changing a module with `scaffold` / `generate`, and the traps in the files it creates. It is for whoever writes the code (a developer, or an agent acting as one). Architects and reviewers need the *rules* instead: [GENERATOR.md](GENERATOR.md) (file ownership, migration hazards), [ARCHITECTURE.md](ARCHITECTURE.md) (layers, module boundaries, validation) and [WEB.md](WEB.md) (rendering, auth).

Also read the rules above, [ANNOTATIONS.md](ANNOTATIONS.md) for the tag vocabulary, [CONVENTIONS.md](CONVENTIONS.md) for forms, errors and references, and, for **this app**, [docs/app/architecture.md](../app/architecture.md) and [docs/app/conventions.md](../app/conventions.md).

## Workflow

1. **Scaffold the module**: `npm run scaffold -- module <name>` (camelCase/kebab-case/snake_case all accepted). Creates `src/modules/<name>/` with a placeholder model and registers it in `AppModule.ts`. Flags need the `--` separator: `--force` overwrites an existing module folder, `--no-register` skips the `AppModule.ts` edit.
2. **Write the model(s)**: hand-write `domain/models/<Model>.ts` and any `domain/valueObjects/<Name>.ts`. This is the only step where you author code by hand at this stage — do not touch controllers, services, stores, schemas, or views yet; `generate` creates or updates them next, and editing them first just means resolving churn later. Tag vocabulary and the rules a model must follow are in [GENERATOR.md](GENERATOR.md#model-rules) and [ANNOTATIONS.md](ANNOTATIONS.md).
3. **Generate**: `npm run scaffold -- generate <name>` (add `--dry-run` first, especially when a module already has hand-written code — but it only lists the files and blocks it would touch, not what it would change inside them). It takes modules, not single models, so **every** model in the module is re-spliced, including ones you didn't touch. Safe to rerun after every model edit only if nothing hand-written lives inside a generated block — see [File ownership](GENERATOR.md#file-ownership--do-not-hand-edit-generated-blocks).
4. **Migrate**: `npm run db:generate && npm run db:migrate` — read the emitted SQL in `drizzle/` first (see [Migration hazards](GENERATOR.md#migration-hazards)). A new module's schemas are picked up by the glob in `drizzle.config.ts`; nothing to add there.
5. **Adjust the UI**: hand-edit the four `.hbs` views in `views/` (created once, never touched by `generate` again) and add a nav link in `src/shared/ui/views/components/nav.hbs`. New model fields do not appear in a view automatically. The views are not the only placeholders — see [After `generate`](#after-generate-placeholders-you-must-rewrite) below.
6. **Verify**: `npm run typecheck && npm run check:boundaries && npm test`, then `npm run start:dev` to sanity-check manually. `npm test` builds services and stores by hand with fakes, so it cannot catch a missing provider or a DI cycle — only booting the compiled app does (`npm run build`, then start it). (In the agent workflow of this repo the developer stops after the first three, running only the touched modules' tests with `npm run test:changed`; the tester runs the whole suite, builds and boots the app with `npm run verify:up`, and checks the acceptance criteria with Playwright specs: `npm run e2e`.)

## After `generate`: placeholders you must rewrite

The created-once files come from a template built around a single `name` field, so they compile against the placeholder model, not yours. Expect `tsc` to fail until you have replaced:

- **`<Model>Service`** — `create` passes only `name`/`ownerId` to the store and `update` calls a placeholder `rename()`. Rewrite both bodies (the DTO block above them is already correct); business rules go here.
- **Web controllers** — `newForm()` returns `{}` (no options for foreign-key `<select>`s), `detail`/`editForm` return only the model, and the `@RenderX` titles interpolate `'${model.name}'`; point them at the model's display field.
- **All four views**, including the card title in the list.
- **The placeholder tests** (`tests/application/<Model>Service.test.ts`, `tests/domain/<Model>.test.ts`), which build the model from `name` alone.

## Fixtures and fakes

`tests/fixtures/<Model>.generated.ts` is rewritten every run, so never edit it — work around it in a hand-owned file beside it (for example `tests/fixtures/<model>Harness.ts`, which wraps `make<Model>()` with valid defaults or subclasses the fake store). Two traps:

- A value-object field without `@default` is filled with `'sample-<field>'`. If the value object validates (JSON, a format, a fixed set), `make<Model>()` throws; pass a valid value at every call or wrap the factory.
- `Fake<Model>Store.update()` resolves fields with `data.x ?? existing.x`, so it cannot clear a nullable field back to `null`. Subclass the fake and delegate to the model's `withUpdates`.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run scaffold module <name>` | Create a new module and register it in `AppModule.ts` |
| `npm run scaffold generate [<module>…]` | Regenerate schema, Zod schemas, DTOs, store mapping and fixtures from models (all modules if none named) |
| `npm run scaffold -- <cmd> … --<flag>` | Same, when passing flags (`--force`, `--no-register`, `--dry-run`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run check:boundaries` | Fail on any import that crosses a module boundary other than through `public.ts` |
| `npm test` / `npm run test:watch` | Node's built-in test runner over `src/{modules,shared}/**/tests/**/*.test.ts` |
| `npm run test:changed` / `npm run test:scoped [-- <module>… \| shared]` | The same tests, scoped to the modules with uncommitted changes or to the modules you name, with a one-line result and only the failing tests printed (the whole suite when no module is named). Add `-s` to drop npm's banner. Full output: `.verify/last-test.log` |
| `npm run verify:up` / `verify:down` / `verify:status` | A throwaway verification environment: MySQL container on 3307 (`VERIFY_DB_PORT`), migrated (or, with no migrations in `drizzle/`, schema-pushed) and seeded, plus the compiled app on 3999 (`VERIFY_APP_PORT`). Prints the base URL, `DATABASE_URL` and the admin login. Never touches port 3306 or `.env`. Logs in `.verify/` |
| `npm run e2e [-- <module>… \| --changed \| --feature NNN]` | Playwright end-to-end specs (`src/modules/<module>/tests/e2e/*.e2e.ts`, tagged `@NNN` per feature, helpers in `src/shared/tests/support/e2e.ts`) against the environment `verify:up` started; it never starts or stops it. One line when green, only the failures otherwise. Full output: `.verify/last-e2e.log`, traces in `.verify/playwright/` |
| `npm run usage [-- <session-id>]` | Token usage per run (main session and each subagent) of the latest Claude Code session in this repo |
| `npm run db:generate` / `db:migrate` | Diff schemas into a SQL migration in `drizzle/` / apply pending migrations |
| `npm run db:push` | Push schema without a migration — prototyping only |
| `npm run db:studio` | Drizzle Studio |
| `npm run db:seed` | Create the admin user from `ADMIN_EMAIL` / `ADMIN_PASSWORD` |
| `npm run start:dev` | swc watch build + `node --watch` |
| `npm run build` / `npm start` | Compile to `dist` / run the compiled app |
