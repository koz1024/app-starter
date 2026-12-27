# Changelog

## [3.0.0] - 2026-12-25

This release changes how apps are built on the kit, and gives them much more to start from.

The scaffolding commands are gone. Code is written after the standard module, a complete, tested example, and the generator only keeps the files that follow from the models up to date. The agents and skills work the same way, take fewer runs to verify a feature, and now design and check the interface as well as the behaviour.

The kit itself covers more of what every app needs: background jobs, popups and confirmations, a landing page, account settings, timezones, and safe HTML from users. Sessions can be revoked, and a script injection hole in the `cms` module is closed.

Upgrading takes some work: everybody has to log in again, and the database gets new columns and tables. See [Upgrading an app](#upgrading-an-app).

### Breaking

- `npm run scaffold` (`module` and `generate`) and `scripts/templates/` are removed. `npm run generate [-- <module>…]` replaces `scaffold generate`; nothing replaces `scaffold module`.
- The generator writes only `*.generated.ts` files and never touches another file. The Zod schemas, DTOs and the row mapping, which used to be spliced into controllers, services and stores, are now files of their own that those import.
- Only models tagged `@table(…)` are generated. Without the tag a model is hand-written and skipped.
- An unknown tag, or a tag without its `(…)` argument, is an error. It used to be ignored.
- The generated table is exported under the table's name from `<table>.generated.ts` (in `payment`: `providers` is now `payment_providers`). Table names in the database are unchanged.
- `Fake<Model>Store.update()` clears a nullable field on `null`, and keeps the fields it isn't given.
- Sessions can be revoked. A token now holds only the user id and `users.session_version` (a new column), and every request loads the user (`src/shared/auth/Sessions.ts`). It used to hold the role for up to 7 days, so a demoted admin kept their access, and nothing could end a session. The cost is one lookup by primary key per signed-in request. Everybody has to log in again once. `RolesGuard` and `WebExceptionFilter` take `Sessions` instead of `JwtService`, and `new User(…)` takes `sessionVersion`.
- `users` has two more nullable columns, `name` and `timezone`, and `JwtUser` and the views' `user` carry them (views also get `user.label`: the name, else the email). Unit tests build a signed-in user with `jwtUser(…)` from `src/shared/tests/support/users.ts`.

### Added

- The standard module, `docs/system/standard-module/`: a complete example module (model, service, store, controllers, views, events, unit and e2e tests) that is typechecked and tested with the rest, with a README that says what to notice in each file and covers the common variations. It is the pattern for new code; modules in `src/modules` no longer are.
- `npm run check:generated`: fails when a generated file is out of date, edited by hand or left over. The unit tests check the same.
- Tags: `@index`, `@datetime`, `@mediumtext` and `@sample` on fields; `@internal`, `@unique(a, b)` and `@index(a, b)` on classes.
- `@pattern` may contain groups, and `@default` is read as the type of its field.
- Unit tests for the generator (`scripts/generate/tests`).
- `docs/app/e2e-known-failures.md`: a list, empty at first, of e2e tests that fail for reasons outside the feature being built. The `tester` doesn't count them against a feature, and `implement-feature` adds a test only with evidence, such as the same failure on the base commit.
- `toBoolean` in `src/shared/forms/formParse.ts`.
- `MEMBER_HOME` (`src/shared/auth/memberHome.ts`): where users land after login, and the home link of error pages. `/pages` was hardcoded in five places outside `cms`, so removing that module broke sign-in. `src/shared/auth/authCookie.ts` replaces two copies of the cookie code.
- `src/shared/time`: calendar dates (`todayIn`, `addDays`, `mondayOf`, labels) and local time in a timezone (`toLocalParts`, `fromLocalParts`, `dayStart`), correct across clock changes. Both apps built on the kit had written their own.
- A job queue in the database, `src/shared/jobs` (global `JobsModule`, tables `jobs` and `job_schedules`): `JobQueue.enqueue` with delays and unique keys, recurring schedules (every N minutes, or daily at a local time), retries with growing delays, `onDead` hooks, and safe takeover when a worker dies. Dead jobs are listed and retried with `npm run jobs`. It runs in the web process or in one of its own (`JOBS_*` in `.env.example`) and does nothing until a module registers a job type. See ARCHITECTURE.md, "Background jobs". `drizzle.config.ts` now also reads schemas under `src/shared`.
- Partials of a module's own, in `src/modules/<module>/views/partials/`; a dropdown menu (`.menu`, `web/js/menu.js`); CSV downloads that are safe to open in a spreadsheet (`src/shared/csv`); `allowLargeJson` for a larger JSON limit on chosen paths, which keeps the raw body the payment webhook needs.
- `src/shared/html`: allow-list cleaning of HTML from users (`cleanHtml`, `cleanBasicHtml`), plain text and previews of it (`htmlToText`, `excerpt`). New dependency: `sanitize-html`.
- `GET /`: a landing page for visitors, and for members a redirect to `MEMBER_HOME` or a page a module registers with `HomePages` (`auth/public.ts`). `RenderView` lets a `@RenderX` handler choose its template and title. `APP_NAME` now also names the layout, and `APP_TAGLINE` is new.
- **Popups:** any page can open in one shared window with `data-popup` on a link or button, with nested pages, a guard for unsaved input, and focus and Back handled. Saves answer with `sendSaved`, in-place edits with `triggerEvents` (`src/shared/ui/hxResponses.ts`); success toasts (`window.toast`). See WEB.md, "Popups and confirmations". No page of the kit opens in one yet.
- `/settings`, a page of tabs that modules add to with `SettingsGroups` (`auth/public.ts`), and its first tab, **Account**: name, timezone, email, password, and "Sign out other devices". A changed password ends every other session. The same over JSON under `/api/account`.

### Changed

- `payment` and `integration` use the generated files. Their behaviour and tables are the same.
- `npm test`, `test:scoped` and `test:changed` also cover `scripts/` and the standard module.
- The docs, `AGENTS.md`, the agents (`architect`, `developer`, `reviewer`, `tester`) and the skills follow the new flow: they work from the standard module, create only the files a feature needs, and run `check:generated` with the other checks.
- `implement-feature` writes deviations, unfixed findings, unverified items and flaky tests into the feature doc ("As built: deviations and minor findings") by itself. It used to only mention them in its report. When it closes a feature, it also ticks it off in `INDEX.md`, not only in `TODO.md`.
- `implement-feature` verifies with fewer agent runs. The main session runs the whole e2e suite once, in the background; the `tester` runs only the feature's specs and those of the changed modules, and may update an older spec where the feature deliberately changed what it checks (also as a mode of its own, `update-specs`). The main session re-checks fixes and corrects mistakes in the tester handoff itself, and the `reviewer` looks again only after a blocker or a large fix.
- The harness designs and checks the interface, not only the behaviour. WEB.md has a new section, "Designing the interface": twelve UX rules that start from human psychology. `groom-feature` walks through the flow with the user, the `architect` describes each page's task, main action and states, the `developer` applies the rules, the `reviewer` checks the views against them, and the `tester` looks at screenshots of every changed page, wide and at phone width, and reports what is broken or misleading.
- `test:scoped` takes `scripts` as a scope, next to `shared`. The `tester` may write integration tests for `src/shared/<area>` and for command-line tools in `scripts/<tool>`.
- `hx-confirm` opens the app's own dialog instead of the browser's. **An e2e spec that answers it with `page.on('dialog')` stops working:** use `confirmIn(page, buttonText)` from `src/shared/tests/support/e2e.ts`.
- The kit's controllers and the standard module answer saves with `sendSaved`; the responses are the same. All text inputs and selects share one style, inside a form group or not.

### Fixed

- `web/js/app.js`: a link clicked before `/_partials` had loaded did nothing (its swap was dropped); the request is now sent again when they are there. After Back/Forward, htmx ran `app.js` a second time and the second copy blocked every later swap; now only the first copy initialises. Back to a page missing from htmx's history cache showed the page's JSON; it is now loaded in full (`htmx-config` in `layouts/main.hbs`).
- Registering with an invalid email over the API was a 500; it is a 400 now, and an email over 255 characters is invalid. Two registrations of the same email at the same moment give the second one a 409.
- The login and register pages no longer hide or print a server error: a database failure at login used to read "Invalid credentials.", and one at registration showed the raw exception text. Both are the ordinary error page now.
- `{{date …}}` used the server's timezone on a full page load and the browser's after an HTMX swap, so the same date could change by hours. Both now use the signed-in user's timezone, which the login and register forms take from the browser.
- **Security:** a `cms` page's content was stored and shown as written, so any registered user could publish a page that runs a script in its readers' browsers. It is now cleaned on create and update. Pages saved before the upgrade are not changed: save them again, or clean them with a script.
- The logo in the navigation linked to `/`, which answered 404.

### Upgrading an app

1. Take over `scripts/`, `docs/system/`, `.claude/`, `AGENTS.md`, `src/shared/forms/formParse.ts`, `src/shared/tests/support/definedOnly.ts`, `docs/app/e2e-known-failures.md` (unless the app already has one), and the changed lines of `package.json` and `tsconfig.json`.
2. That alone changes nothing in your modules, unless a model has `@table(…)`: `generate` would write new files for it next to the old ones. Either remove the tag, and that model stays hand-written, or move the module over.
3. To move a module over: tag its models (`@table(…)`, with the parentheses, and `@internal` where no request writes them), add `@unique(a, b)` / `@index(a, b)` for composite indexes you had added to a schema by hand, delete `infrastructure/schemas/<table>.ts` and the old `tests/fixtures/<Model>.generated.ts`, run `npm run generate -- <module>`, and replace the inline schemas, DTOs and `toModel` with imports. Fix what `npm run typecheck` reports. Store queries you had added to a generated fake go into a subclass.
4. Run `npm run db:generate`: it must find no changes, except that a composite index may get a new name (`<table>_<columns>_unique` / `_idx`). Any other change means the model's tags don't describe your table yet.
5. Take over the rest of `src/shared`, `src/modules/auth`, `web/`, `drizzle.config.ts`, `scripts/jobs.ts`, the `JobsModule` line in `src/AppModule.ts`, `src/main.ts` and the new lines of `.env.example`, merging what your app changed there (most likely `nav.hbs`, `main.hbs` and `app.css`), and install `sanitize-html` with its types. Run `npm run db:generate`: it adds the `users` columns and the tables `jobs` and `job_schedules`; existing rows need nothing.
6. If the app has its own `GET /`, `/settings` or `/api/account`, keep one of the two. In your e2e specs, replace `page.on('dialog')` with `confirmIn`. If it keeps the `cms` module, clean the pages it already has (see **Security** above).

## [2.2.0] - 2026-12-14

### Added

- Module `payment` (Stripe): sellers connect their Stripe account and sell products and prices (one-off or recurring, with countdowns, trials and add-ons); they see, refund and cancel charges and subscriptions. Payers buy with `POST /api/payments/checkout` or `POST /api/payments/one-click`, and manage what they bought at `/purchases`. Stripe's webhooks settle charges, record refunds and follow subscriptions. The payer is the auth `User`. See `docs/app/features/002-payment.md`, which also says how to remove the module.
- Stripe keys are per seller, sealed with `SecretBox` and write-only; every key read goes through `ProviderCredentials`.
- `auth/public.ts` with `UserQuery`, so other modules can read user emails.
- The `stripe` dependency, and `rawBody: true` in `src/main.ts` for webhook signatures.
- `npm run -s e2e` passes `DATABASE_URL` to the specs, for specs that seed the verification database.
- Nav: a **Payments** section, and **Payment providers** under **Settings**.

## [2.1.0] - 2026-12-14

### Added

- Module `integration`: an owner connects their own LLM (OpenRouter) or email (Resend, Mailgun) provider, one per kind, with pages under `/integrations/llm` and `/integrations/email` and a JSON API under `/api/integrations`. Other modules call `LlmClient` and `EmailSender` from its `public.ts`. See `docs/app/features/001-integration.md`, which also says how to remove the module.
- `src/shared/crypto`: `SecretBox` (global `CryptoModule`) seals secrets at rest with AES-256-GCM under `SECRETS_KEY`.
- `.env.example`: `SECRETS_KEY`, `APP_NAME`, `PUBLIC_BASE_URL`, `LLM_TIMEOUT_MS`. The verification environment sets a throwaway `SECRETS_KEY` and `PUBLIC_BASE_URL`.
- Nav: a **Settings** section with the two provider pages.

## [2.0.0] - 2026-12-14

### Breaking

- Scaffolded list and search pages are no longer public: they need a logged-in user and show only that user's rows (admins see every row).
- New UI shell: a sidebar (`components/nav.hbs`, with sections and nested links), a topbar with breadcrumbs built from the sidebar, the Inter font and Lucide icons. Logged-out visitors get a public header instead. Apps that edited `layouts/main.hbs`, `components/nav.hbs` or `web/css/app.css` need to merge.
- AI harness: `AGENTS.md` now routes changes through two Claude Code skills, `groom-feature` and `implement-feature`, and a prompt that asks for a change without one of them is refused unless it explicitly overrides that rule. `CLAUDE.md` loads `AGENTS.md`.
- Generated service and store methods take an optional `ownerId`. When it is passed, reads and writes are scoped to that owner, and a row owned by someone else is a 404 instead of a 403. Controllers pass `ownerScope(user)`.

### Added

- `src/shared/events`: an in-process `EventBus` (`EventsModule`, global) with `RecordingEventBus` for tests.
- `src/shared/errors/domainErrors.ts`: `asBadRequest` and `requireText`.
- `src/shared/persistence`: `isDuplicateKeyError`, `toDateOrNull` and `latestDate`.
- `src/shared/auth`: `ownerScope` and `assertOwner`.
- `src/shared/forms/formParse.ts`: `emptyToNull`, `blankToNullIfPresent`, `parseIdList` and `parseOptionalId`.
- Generator: nullable fields (`T | null` in the model) and owner-scoped store, service, controller and fake-store methods.
- `eq`, `json` and `date` Handlebars helpers, registered on both render paths.
- `npm run check:boundaries`: a module may import another module only through its `public.ts`.
- Web error handling: a global `WebExceptionFilter` answers browser navigations with an HTML error page (`errors/error.hbs`) and a 401 with a redirect to `/login?reason=expired&returnTo=…`. `/api/*`, HTMX and non-HTML clients keep Nest's JSON. `WebErrorRealms` lets a module register its own login path and layout.
- `layouts/bare` and `layouts/plain`, and a `flash` partial.
- HTMX error feedback: forms with `data-error-for` slots paint errors inline, other elements show a toast (`web/js/error-feedback.js`). `navigateOnSuccess` for delete buttons.
- Login honours a same-origin `returnTo` and shows a notice when the session expired.
- `RenderRedirect`: return it from a `@RenderX` handler to redirect instead of render.
- `src/shared/auth`: `extractToken` and `returnTo` helpers.
- Shutdown hooks are enabled, so `OnApplicationShutdown` runs on SIGTERM and SIGINT.

- Verification environment: `npm run verify:up` starts a throwaway MySQL container and the compiled app (on ports 3307 and 3999 by default, set `VERIFY_DB_PORT` and `VERIFY_APP_PORT` to change them), never reading `.env`. It applies the migrations in `drizzle/`, or pushes the schema when there are none. `verify:status` and `verify:down` go with it.
- End-to-end tests with Playwright: `npm run -s e2e` runs `src/modules/*/tests/e2e/*.e2e.ts` against the verification environment. Specs for smoke, web errors, HTMX error feedback and the `cms` module (`000-cms.e2e.ts`, the model spec). Helpers in `src/shared/tests/support/e2e.ts`.
- `npm run -s test:changed` and `npm run -s test:scoped -- <module>`: quiet unit-test runs for the modules you touched.

- Agents `architect`, `developer`, `reviewer` and `tester` (`.claude/agents/`), and the skills `groom-feature` and `implement-feature` (`.claude/skills/`). They read the kit's rules from `docs/system/agent-brief.md`, plus `docs/app/agent-brief.md` when an app adds one.
- System docs: `WORKFLOW.md`, `GENERATOR.md` (with the generator's traps and known limitations), `ARCHITECTURE.md` (module boundaries, events, ports), `WEB.md`, `CONVENTIONS.md` (form parsing, errors and status codes, cross-entity checks, the local database) and `agent-brief.md`.
- App docs skeleton: `docs/app/README.md`, `architecture.md`, `conventions.md`, and `features/README.md` with `000-cms.md`, the `cms` module written up as a `DONE` feature. The next groomed feature is `001`.
- `npm run usage`: token usage per run of the latest Claude Code session.

### Changed

- `npm test` also runs tests under `src/shared`.
- `ANNOTATIONS.md` shows tag arguments in parentheses (`@table(pages)`); the form without them is silently ignored.
- The root README's dev flow describes the two skills; its licence links are fixed.
- Delete buttons (cms and the scaffold template) leave the page only when the delete succeeded.
- Scaffold naming: an irregular-plural exception for one word ending in a single `z`.

## [1.0.0] - 2026-09-02

Initial release
