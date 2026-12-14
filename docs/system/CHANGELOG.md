# Changelog

## [Unreleased]

### Breaking

- Scaffolded list and search pages are no longer public: they need a logged-in user and show only that user's rows (admins see every row).
- New UI shell: a sidebar (`components/nav.hbs`, with sections and nested links), a topbar with breadcrumbs built from the sidebar, the Inter font and Lucide icons. Logged-out visitors get a public header instead. Apps that edited `layouts/main.hbs`, `components/nav.hbs` or `web/css/app.css` need to merge.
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

### Changed

- `npm test` also runs tests under `src/shared`.
- Delete buttons (cms and the scaffold template) leave the page only when the delete succeeded.
- Scaffold naming: an irregular-plural exception for one word ending in a single `z`.

## [1.0.0] - 2026-09-02

Initial release
