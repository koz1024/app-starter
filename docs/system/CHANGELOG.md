# Changelog

## [Unreleased]

### Breaking

- Scaffolded list and search pages are no longer public: they need a logged-in user and show only that user's rows (admins see every row).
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
- Shutdown hooks are enabled, so `OnApplicationShutdown` runs on SIGTERM and SIGINT.

### Changed

- `npm test` also runs tests under `src/shared`.
- Scaffold naming: an irregular-plural exception for one word ending in a single `z`.

## [1.0.0] - 2026-09-02

Initial release
