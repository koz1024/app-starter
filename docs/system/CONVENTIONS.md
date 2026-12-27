# Conventions and known traps

Rules a change to a controller or a service runs into: parsing forms, what an error looks like to the user, checking references between records, and running a database locally. **This app's** own conventions go in [docs/app/conventions.md](../app/conventions.md).

## Form parsing (`src/shared/forms/formParse.ts`)

A browser posts `''` for a blank `<select>` or text input, and the generated `…FormSchema`'s `z.coerce.number().nullable()` turns `''` into **`0`**, not `null`. A web controller with nullable fields therefore normalises them itself, *before* `safeParse`:

| Helper | Use it for |
| --- | --- |
| `emptyToNull(v)` | **create**: blank (or absent) → `null` |
| `blankToNullIfPresent(body, key)` | **update**: present-but-blank → `null`, absent key → `undefined` ("leave it alone") |
| `parseIdList(raw)` | a multi-select or checkbox group → `number[]` |
| `parseOptionalId(raw)` | a `?pageId=3` query value → number or `undefined` |

Checkboxes need nothing: put a hidden `false` before the box, and the generated schema reads the pair (`toBoolean`).

Why two blank helpers: `emptyToNull(undefined)` is `null`, so using it on a partial update silently clears every field the request didn't mention. Use `blankToNullIfPresent` there.

A multi-select with nothing ticked posts **nothing**. A form that edits the whole set must therefore treat an absent key as `[]` in the *web* controller, while the *API* controller treats an absent key as "leave the attached set alone".

Module-specific parsing (a composite field, a unit conversion) goes in the module's own `infrastructure/controllers/formParse.ts`, next to the controllers that use it.

## Errors: what reaches the user

A global `WebExceptionFilter` (`src/shared/ui/errors`) decides the response's *shape*, never its status, so a plain `Error` thrown by a domain model or value object is still a **500**:

- `/api/*`, HTMX requests and clients without `text/html` in `Accept` get Nest's JSON.
- A browser navigation gets the `errors/error` page (4xx: the server's message, or "Page not found." for an unmatched URL; 5xx: a generic text, never the exception's). A logged-in user sees it inside the shell, a visitor with the public header.
- Routes rendered with `layouts/bare` get `layouts/plain` (no header, link to `/`).
- A 401 goes to `/login?reason=expired&returnTo=…` (HTMX through `HX-Redirect`).
- A module with its own layout or login registers a `WebErrorRealm` (see [ARCHITECTURE.md](ARCHITECTURE.md#module-boundaries), rule 4).
- Every redirect target taken from input goes through `safeReturnTo` (`src/shared/auth/returnTo.ts`).

Inside services, run domain calls through the helpers in `src/shared/errors/domainErrors.ts`:

- `asBadRequest(() => model.withUpdates(…))` rethrows the domain's message as a `400`.
- `requireText(value, 'Title')` trims, and `400`s a blank (Zod's `.min(1)` counts whitespace as text).

Status codes:

| Status | Meaning |
| --- | --- |
| `422` `{ errors: { field: [...] } }` | structural failure from the generated Zod schema (web controllers) |
| `400` `{ message }` | a bad field value, including a reference to something the caller can't see ("Page #9 not found"); API controllers also use it for structural failures |
| `403` | the caller is logged in but has the wrong role, or (with `assertOwnerOrAdmin`) isn't the owner |
| `404` | the *resource in the URL* or its *parent* is missing or not the caller's (owner-scoped stores) |
| `409` | a business conflict (a duplicate, deleting something still in use) |
| `502` `{ message }` | a vendor refused the request; unlike other 5xx, an HTMX toast or form slot shows its message (an HTML error page still shows the generic text) |

The client (`web/js/app.js`) shows `422` per field, and everything else (`{ message }`) in the form's `data-error-for="form"` slot. A 5xx other than `502` is always the generic text, never the exception's. An HTMX error from an element without slots (a form without slots, a delete button, a link, a checkbox) shows as a toast; add slots to get per-field 422s. A 401 is never painted or toasted (`HX-Redirect`). Network failures and timeouts always toast.

A saved form answers with `sendSaved(res, { path, message?, events? })` (`src/shared/ui/hxResponses.ts`): a full page goes to `path`, a popup closes. See [WEB.md](WEB.md#popups-and-confirmations). For anything else, after an HTMX request navigate with `hx-on::after-request="navigateOnSuccess(event, '<path>')"`, never an unconditional `window.location`. `GENERIC_ERROR` in `web/js/error-feedback.js` must match `src/shared/ui/errors/messages.ts`.

## Dates and timezones (`src/shared/time`)

An instant (`createdAt`, a deadline with a time) is a `Date`, stored in UTC and shown with `{{date}}` in the user's timezone. A day without a time (a due date, a birthday) is a `YYYY-MM-DD` string that means the same day everywhere: never make a `Date` of it.

| Need | Helper |
| --- | --- |
| Today, for this user | `todayIn(user.timezone)` |
| Check, move or label a day | `isCalendarDate`, `addDays`, `mondayOf`, `calendarDateLabel`, `weekdayDateLabel`, `shortDateLabel` (`calendarDate.ts`) |
| The local date and time of an instant, and back | `toLocalParts`, `fromLocalParts` (`localTime.ts`) |
| All rows of one local day | `dayStart(day, tz)` up to, not including, `dayStart(addDays(day, 1), tz)`: a day has 23 or 25 hours when the clocks change, so never add 24 hours |

A missing or unknown zone means UTC everywhere. `localTimeToInstant` says what happens to a time the clock skips or repeats.

## Cross-entity checks and ownership

Records point at each other by plain id (no foreign keys), so the service layer checks that a referenced row exists and is visible to the right person:

- On **create** the caller is the owner, so references are checked against `dto.ownerId`.
- On **update/delete** they are checked against the *owner of the row being edited* (`existing.ownerId`), not the caller: an admin editing a user's record validates against that user's records, not their own.
- When several services check the same references, put the checks in one guard class rather than repeating them. Records owned by *another module* are checked through that module's public query, never its store. A guard that depends on stores only keeps the services free of dependency cycles.

## Other traps

- **Raw `sql` aggregates return timestamps as strings.** The driver hands `TIMESTAMP` columns back as `YYYY-MM-DD HH:MM:SS` (UTC) strings and drizzle decodes them only for real columns, so `max(created_at)` or a correlated subquery needs `toDateOrNull` (`src/shared/persistence/sqlDate.ts`).
- **A unique index collision** surfaces as a driver error; detect it with `isDuplicateKeyError` (`src/shared/persistence/isDuplicateKeyError.ts`) and answer `409`.
- **An Alpine component must be registered before Alpine starts.** The CDN build starts Alpine as soon as its script has run, so a script that calls `Alpine.data(...)` on `alpine:init` must be loaded (deferred) before the Alpine script in the layout.

## Local database

`docker-compose.yml` publishes MySQL on `3306`. If something else already listens there (another project's container, a Homebrew `mysqld`), the credentials in `.env` won't match it and `npm run db:migrate` fails with `Access denied for user 'root'`. Don't guess passwords and don't start the compose service on the same port. To verify database-backed work without touching that instance, use the throwaway environment:

```sh
npm run verify:up      # MySQL container on 3307, schema, seed, build, app on 3999
npm run verify:status
npm run verify:down    # stops the app and removes the container
```

It sets its own environment and never reads `.env`. The container and database are named after the `name` in `package.json`; set `VERIFY_DB_PORT` / `VERIFY_APP_PORT` when another project already uses 3307 or 3999. The end-to-end specs (`npm run e2e`) run against it.

Run the compiled app rather than a `tsx` script: `tsx` doesn't emit decorator metadata, so Nest's dependency injection only works from the swc build.
