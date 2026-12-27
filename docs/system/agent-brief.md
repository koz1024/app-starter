# Agent brief

What the `architect`, `developer` and `tester` agents need from the starter kit's docs, in one place, so that no run reads all of `docs/system/*`. It condenses [WORKFLOW.md](WORKFLOW.md), [GENERATOR.md](GENERATOR.md), [ARCHITECTURE.md](ARCHITECTURE.md), [WEB.md](WEB.md) and [CONVENTIONS.md](CONVENTIONS.md). Those stay the authority: open **one section** of one when this brief points you there or doesn't settle a question. When one of them changes in a way an agent must know, update this file in the same commit. What code looks like is not here: it is in the [standard module](standard-module/README.md).

**This app's additions** (its module map, events, roles and traps) go in `docs/app/agent-brief.md`, in the same shape as this file. Read it after this one when it exists; where the two disagree, the app's brief wins.

## Reading rules (every role)

Every file you print stays in your context and is paid for again on every later turn, so read narrowly:

- Never `cat` a whole doc, and never `cat a.ts b.ts c.ts …` to "get a feel". Find with `grep -n` (or `Grep`), then read the range you need: `sed -n 40,90p file` or `Read` with `offset`/`limit`.
- Start from what is already written down: the feature doc's **Code map** (files, line anchors, signatures, verified when it was groomed), and for the tester the developer's **Tester handoff**. Open a file only for something they don't say, or when a check fails.
- Don't re-read a file you already have in context. Re-read only the lines that changed.
- Keep command output short: `| tail -n 20`, `| head`, `cut -c1-200`. The repo's scripts already print one line on success.
- Edit with `Edit`/`Write`. Don't print a file back after writing it.

## Rules every role relies on

**The pattern for code** is the standard module, `docs/system/standard-module/`: a complete, tested example (`modules/bookmark/`). Its `README.md` lists each file with what to notice in it, and has the **Variations** (unique fields, internal models, public pages, many-to-many, event handlers). Open the one file you need. Never take a module in `src/modules` as the pattern, unless the feature doc names it: those are changed, customised and deleted.

**Layers** (`infrastructure` → `application` → `domain`, never the other way): `domain/` is pure TS models and value objects, holding the business rules; `application/services/` orchestrates, enforces ownership; `infrastructure/controllers/` is thin (validate, delegate, respond), one `<Model>ApiController` and one `<Model>WebController` per model; `infrastructure/stores/` is the only code that talks to the database; `views/*.hbs` serve both render paths. Cross-cutting code lives in `src/shared/`.

**Modules** talk only through `<module>/public.ts` (queries, read DTOs `*View`, narrow commands, ports, event types) and `EventBus` events, never another module's `domain/`, services or stores. A `*Module.ts` may import another root `*Module` for Nest wiring. `npm run check:boundaries` enforces it. Who may import whom, and the event list: `docs/app/architecture.md`. A reverse-direction need goes through a port the lower module owns and the higher one registers in `onModuleInit` (the kit's example: `WebErrorRealms`). Event handlers must stay fast; slow work (LLM, PDF, email, HTTP) is enqueued in `src/shared/jobs` (`JobRegistry.register` in `onModuleInit`, `JobQueue.enqueue`, `JobScheduler.set` in `onApplicationBootstrap`; [ARCHITECTURE.md](ARCHITECTURE.md#background-jobs)). Never write a worker or a `setInterval` loop of your own. Handlers must be idempotent; payloads, keys and errors hold ids only. In unit tests use `RecordingJobQueue` and `RecordingJobScheduler` from `src/shared/jobs/tests/`.

**Two validation layers.** Structural: the generated Zod schemas (`…Schema` for JSON, `…FormSchema` for forms), `safeParse` per handler, extended when needed but never rewritten; no global pipe or DTO classes. Business rules: the domain model or the service.

**Generated code** ([GENERATOR.md](GENERATOR.md)). `npm run -s generate -- <module>` writes, for each model tagged `@table(name)`: `infrastructure/schemas/<table>.generated.ts`, `infrastructure/stores/<Model>.generated.ts` (`to<Model>`), `application/dto/<Model>.generated.ts`, `infrastructure/controllers/<Model>.generated.ts` (Zod) and `tests/fixtures/<Model>.generated.ts`. A `*.generated.ts` file is never edited, and the generator touches no other file. Extend from your own file: `.extend({…})`, `interface CreateXInput extends CreateXDto`, a subclass of the fake. `@internal` on the class: no DTO, no Zod. Field types: `string`, `number`, `boolean`, `Date`, or a value object over one; a fixed set is `string` + `@pattern(^(a|b)$)`, JSON is a `@text` value object. Nullable: `| null` on both the field and the constructor param. Renaming or removing a field is destructive: keep the column with `@column(old_name)`.

**Errors and status codes** ([CONVENTIONS.md](CONVENTIONS.md#errors-what-reaches-the-user)). `422 { errors: { field: [...] } }` structural (web controllers); `400 { message }` bad value, including a reference the caller can't see; `404` the URL's resource or parent missing or not the caller's; `409` business conflict. A plain `Error` from the domain is a `500`: wrap domain calls with `asBadRequest(…)` and blanks with `requireText(…)` (`src/shared/errors/domainErrors.ts`). Redirect targets from input go through `safeReturnTo`.

**Auth.** Global `RolesGuard`; it loads the user from the database on every request (`Sessions`), so never trust a role from anywhere else, and never put data in the token. `@Roles('authenticated' | 'owner')` admits any logged-in user; `all` is public; any other string is matched literally against `user.role` (`admin`). Users register with role `user`; the seeded account is `admin`. Owner scoping: controllers pass `ownerScope(user)` (undefined for admin); service and store take `ownerId?` and answer 404 for someone else's row. `assertOwnerOrAdmin` (403, admin bypass) and `assertOwner` (403, no bypass) are for hand-written checks. References are checked against `dto.ownerId` on create and `existing.ownerId` on update ([CONVENTIONS.md](CONVENTIONS.md#cross-entity-checks-and-ownership)).

**Rendering.** `@RenderX('<module>/views/<view>', title?, layout?)`: no `hx-request` → SSR HTML in the layout; `hx-request: true` → JSON `{ template, data }` rendered client-side. `user` is injected into the data. Only the helpers `eq`, `json`, `date` exist, registered in both `src/main.ts` and `web/js/app.js`; `date` uses the signed-in user's timezone (`user.timezone`, UTC when unknown), so never format a date with the server's or the browser's zone. Every `src/shared/ui/views/components/*.hbs` and `src/modules/<module>/views/partials/*.hbs` is a partial. **Popups:** `data-popup` on a link or button opens that page in the shared popup; end every save with `sendSaved(res, { path, message?, events? })` (`src/shared/ui/hxResponses.ts`), never a hand-written `HX-Location`; in-place edits use `triggerEvents(res, events, notice?)`. `hx-confirm` opens the app's own dialog; e2e specs answer it with `confirmIn(page, buttonText)`, not `page.on('dialog')`. WEB.md "Popups and confirmations". Dropdown: `.menu` + `x-data="menu"`. HTML from users is cleaned with `cleanHtml` or `cleanBasicHtml` (`src/shared/html`) in the service on every write; `{{{ }}}` prints nothing else. CSV: `sendCsv(res, name, toCsv(header, rows))` with a plain `<a download>`. A JSON body over 100 KB: `allowLargeJson` in `main.ts`. All in WEB.md. Return `new RenderRedirect(path)` from a `@RenderX` handler to redirect instead, or `new RenderView(template, data, title?)` to render another template. A member's page at `/`: `HomePages.use`; a tab of `/settings`: `SettingsGroups.register` (both from `auth/public.ts`; WEB.md). After an HTMX request navigate with `hx-on::after-request="navigateOnSuccess(event, '<path>')"`. Forms: `data-error-for="<field>"` slots, and `data-error-for="form"` for `{ message }`. New modules get a link in `components/nav.hbs`; breadcrumbs come from it.

**Interface quality.** Whoever designs, writes or checks a page first reads [WEB.md "Designing the interface"](WEB.md#designing-the-interface) in full (it is short). In a line: use knowledge of human psychology, start from the person's task, one main action, every state designed, every action answered, errors that help, usable by keyboard and at 390px. It is a convention of the kit, so following it is neither scope creep nor a decision to ask about; a new feature, field or action still is.

## Developer

**Order** (the feature doc's Technical design follows it): models and value objects → `npm run -s generate -- <module>` → `npm run -s db:generate` and **read the SQL** (never accept an unrequested drop) → store → service → controllers → views → events → unit tests → the docs the doc's **Docs** names. Write each file after its counterpart in the standard module, and **create only the files the feature needs**. Never run `db:migrate`/`db:push`, build, boot, Docker or a browser: that is the tester's.

**A new module** also needs: `<Name>Module.ts`, its line in `src/AppModule.ts`, a link in `components/nav.hbs`, and `public.ts` if others use it. `drizzle.config.ts` finds its schemas by glob.

**A new field** is generated everywhere but in the model's own methods (`prepare`, `withUpdates`, `toJSON`), the service's `update` call, the views and the tests: add it there by hand.

**Migrations:** `drizzle-kit` asks "created or renamed?" and needs a TTY; a rename is a `RENAME`, anything else is drop + add.

**Fixtures:** build on `make<Model>()` and `Fake<Model>Store`. A value object that refuses `'sample-<field>'` needs `@sample(…)` on the field. A store query beyond the basic ones goes in a subclass of the fake, in your own file in `tests/fixtures/`.

**Web forms** (`src/shared/forms/formParse.ts`): a blank input posts `''`, which the generated `…FormSchema` coerces to `0`. Before `safeParse`: `emptyToNull` on create, `blankToNullIfPresent` on update (never `emptyToNull` on update: it clears absent fields), `parseIdList` for multi-selects (absent = `[]` in the web controller, "leave alone" in the API one), `parseOptionalId` for query ids.

**Dates** (`src/shared/time`, CONVENTIONS.md "Dates and timezones"): a day without a time is a `YYYY-MM-DD` string, never a `Date`; today is `todayIn(user.timezone)`; one local day of rows is `dayStart(day, tz)` to `dayStart(addDays(day, 1), tz)`, never plus 24 hours.

**Other traps:** htmx runs scripts at the end of `<body>` again on Back/Forward, so one that adds listeners must skip its second run; an Alpine component must be registered before Alpine starts (load its script before Alpine in the layout); raw `sql` aggregates return timestamps as strings (`toDateOrNull`); a unique-index collision is `isDuplicateKeyError` → `409`.

**Checks:** `npm run -s typecheck`, `npm run -s check:boundaries`, `npm run -s check:generated`, `npm run -s test:changed` (or `test:scoped -- <module>`). Nothing heavier.

## Tester

**Environment:** `npm run -s verify:up` (throwaway MySQL on 3307, migrations or a schema push when there are none, seed, build, boot on 3999; prints `BASE_URL`, `DATABASE_URL`, admin login), `npm run -s verify:down` at the end, always. Never touch port 3306. Logs: `.verify/up.log`, `.verify/app.log`. Ports move with `VERIFY_DB_PORT` / `VERIFY_APP_PORT`.

**Runs:** `npm run -s test:scoped` (whole unit suite, once); `npm run -s e2e -- --feature NNN` while working; `npm run -s e2e -- --changed` (the touched modules' specs) **once**, at the end. Never the whole e2e suite: the orchestrator runs it in the background. Failures listed in `docs/app/e2e-known-failures.md` don't count against the feature. Another feature's spec may be updated only where the feature deliberately changed what it checks. Long commands go in `run_in_background`; never poll with `sleep`. Full output in `.verify/last-e2e.log`; grep it rather than re-running.

**Integration tests** (real database, `*.integration.ts`): in a module's or `src/shared/<area>`'s `tests/integration/`; a command-line tool's in `scripts/<tool>/tests/integration/`.

**Specs:** `src/modules/<module>/tests/e2e/<NNN>-<slug>.e2e.ts`, `test.describe('<NNN> <title>', { tag: '@<NNN>' }, …)`, test names start `C<n> …`. Model spec: `docs/system/standard-module/modules/bookmark/tests/e2e/000-bookmark.e2e.ts`; helpers in `src/shared/tests/support/e2e.ts`: `staffApi()` (the seeded admin), `userApi(timezone?)` (a new user; `.token` for a browser cookie, `.email`), `unique()`, `mainOf(html)`, `HX`. Each spec builds its own data through the JSON API. Use two `userApi()` clients for the foreign-owner case. Check both render paths of each page the feature changes.

## Architect

**What the generator can't express** (each is a design point, often a user decision): join tables (hand-written schema and store), `float`/`decimal`/`json`/`enum` columns, foreign keys (references are plain ids checked in services). Composite indexes it can: `@unique(a, b)`, `@index(a, b)` on the class. Tag vocabulary: [ANNOTATIONS.md](ANNOTATIONS.md), read only the tables for the tags you use.

**Where things are decided:** module ownership and allowed dependencies in `docs/app/architecture.md`; what earlier features built in their `DONE` docs (read their **Technical design** and **Code map**, not the whole doc). `docs/app/features/000-cms.md`, while it exists, is an example of a feature doc, not of code. **Design from the standard module:** say which of its files each new file follows, and spell out only where it differs.
