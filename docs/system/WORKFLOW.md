# Building a feature

The step-by-step procedure for adding or changing a module. It is for whoever writes the code (a developer, or an agent acting as one). What each file looks like is in the [standard module](standard-module/README.md); the rules are in [GENERATOR.md](GENERATOR.md) (what is generated, migration hazards), [ARCHITECTURE.md](ARCHITECTURE.md) (layers, module boundaries, validation), [WEB.md](WEB.md) (rendering, auth) and [CONVENTIONS.md](CONVENTIONS.md) (forms, errors, references). For **this app**, see also [docs/app/architecture.md](../app/architecture.md) and [docs/app/conventions.md](../app/conventions.md).

## Workflow

1. **Write the model(s)** and value objects: `src/modules/<module>/domain/models/<Model>.ts`, tagged `@table(…)` ([model rules](GENERATOR.md#model-rules), [tags](ANNOTATIONS.md)). For a new module, create the folder.
2. **Generate**: `npm run generate -- <module>`. It writes the `*.generated.ts` files (table, row mapping, DTOs, Zod schemas, fixtures) and touches nothing else, so run it after every model change.
3. **Make the migration**: `npm run db:generate`, and read the SQL in `drizzle/` before `npm run db:migrate` ([migration hazards](GENERATOR.md#migration-hazards)). A new module's schemas are found by the glob in `drizzle.config.ts`.
4. **Write the rest by hand**, each file after its counterpart in the [standard module](standard-module/README.md#the-files): store → service → controllers → views → `<Name>Module.ts`. Create only the files the feature needs.
5. **Wire a new module**: register it in `src/AppModule.ts`, add a link to `src/shared/ui/views/components/nav.hbs`, add `public.ts` if other modules use it.
6. **Write the unit tests** (domain and application) on the generated `make<Model>()` and `Fake<Model>Store`.
7. **Verify**: `npm run typecheck && npm run check:boundaries && npm run check:generated && npm test`, then `npm run start:dev` for a manual look. `npm test` builds services by hand with fakes, so it cannot catch a missing provider or a DI cycle; only booting the compiled app does. (In the agent workflow the developer stops after the first four, running only the touched modules' tests with `npm run test:changed`; the tester runs the whole unit suite, boots the app with `npm run verify:up`, and checks the acceptance criteria with Playwright specs: `npm run e2e`.)

### Adding a field to an existing model

Add it to the class and the constructor params, with its tags, and run `generate`: the table, mapping, DTOs, Zod schemas and fixtures have it. By hand: the model's own methods (`prepare`, `withUpdates`, `toJSON`), the service's `update` call, the views, the tests. Then steps 3 and 7.

## Fixtures and fakes

`tests/fixtures/<Model>.generated.ts` has `make<Model>(overrides)` and `Fake<Model>Store`, an in-memory store with the basic methods of the standard store.

- A required value-object field defaults to `'sample-<field>'`, which a validating constructor refuses. Give it a valid one with `@sample(…)` on the field.
- Queries your store has beyond the basic ones go in a subclass of the fake, in a file you own beside it (`tests/fixtures/<name>.ts`).

## Commands

| Command | Purpose |
| --- | --- |
| `npm run generate [-- <module>…]` | Write the `*.generated.ts` files from the models (every module if none named) |
| `npm run check:generated` | Fail when a generated file is out of date, edited by hand, or left over from a deleted model |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run check:boundaries` | Fail on any import that crosses a module boundary other than through `public.ts` |
| `npm test` / `npm run test:watch` | Node's built-in test runner over every `tests/**/*.test.ts` in `src/`, `scripts/` and the standard module |
| `npm run test:changed` / `npm run test:scoped [-- <module>… \| shared \| scripts]` | The same tests, scoped to the modules with uncommitted changes or to the modules you name, with a one-line result and only the failing tests printed (the whole suite when no module is named). Add `-s` to drop npm's banner. Full output: `.verify/last-test.log` |
| `npm run verify:up` / `verify:down` / `verify:status` | A throwaway verification environment: MySQL container on 3307 (`VERIFY_DB_PORT`), migrated (or, with no migrations in `drizzle/`, schema-pushed) and seeded, plus the compiled app on 3999 (`VERIFY_APP_PORT`). Prints the base URL, `DATABASE_URL` and the admin login. Never touches port 3306 or `.env`. Logs in `.verify/` |
| `npm run e2e [-- <module>… \| --changed \| --feature NNN]` | Playwright end-to-end specs (`src/modules/<module>/tests/e2e/*.e2e.ts`, tagged `@NNN` per feature, helpers in `src/shared/tests/support/e2e.ts`) against the environment `verify:up` started; it never starts or stops it. One line when green, only the failures otherwise. Full output: `.verify/last-e2e.log`, traces in `.verify/playwright/` |
| `npm run usage [-- <session-id>]` | Token usage per run (main session and each subagent) of the latest Claude Code session in this repo |
| `npm run db:generate` / `db:migrate` | Diff schemas into a SQL migration in `drizzle/` / apply pending migrations |
| `npm run db:push` | Push schema without a migration — prototyping only |
| `npm run db:studio` | Drizzle Studio |
| `npm run db:seed` | Create the admin user from `ADMIN_EMAIL` / `ADMIN_PASSWORD` |
| `npm run start:dev` | swc watch build + `node --watch` |
| `npm run build` / `npm start` | Compile to `dist` / run the compiled app |
