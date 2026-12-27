# Rendering and auth

How a web handler turns data into HTML or a JSON template, and how access is decided. Read it before writing or testing a controller or a view. The [standard module](standard-module/README.md) has a web controller and its four views.

## Rendering: `@RenderX`, one template, two paths

`@RenderX(templatePath, title?, layoutPath?)` on a Web controller handler branches on the `hx-request` header — `templatePath` is relative to `src/modules/`, e.g. `'cms/views/pageList'`; `title` defaults to `''` and becomes `pageTitle` in the view data, and may interpolate the handler's returned data with `${path.to.value}` (e.g. `'${page.title}'`); `layoutPath` defaults to `'layouts/main'` and is only used for the full-page path:

- no header → renders the `.hbs` server-side through `hbs`, wrapped in the layout, returns HTML
- `hx-request: true` → returns `{ template, data }` as JSON; the `hybrid-render` HTMX extension in `web/js/app.js` compiles it client-side with Handlebars (the layout is skipped — HTMX is swapping into an already-rendered page)

On the client, `app.js` runs once per page load even though htmx re-executes body scripts on Back/Forward; a script you add at the end of a layout must tolerate that too (start with an "already loaded" check if it adds listeners). A `GET` answered before the partials are loaded is sent again once they are; another verb is not, so its handler should answer with `HX-Location` or an event rather than content to swap. A page missing from htmx's history cache is loaded in full (`refreshOnHistoryMiss` in the layout; a layout of your own needs the same `htmx-config` meta).

A handler may return `new RenderRedirect(path)` to redirect instead of rendering, or `new RenderView(template, data, title?)` to choose its own template and title. Both work on both paths.

Errors on web routes (HTML error pages, the 401 redirect) are handled by `WebExceptionFilter`; see [Errors: what reaches the user](CONVENTIONS.md#errors-what-reaches-the-user).

`user` (shrunk from the signed-in user: `id`, `email`, `role`, `isAdmin`, `timezone`, and `label`: the name, else the email) is injected into the view data automatically in both paths — handlers don't pass it themselves. Consequence: a handler's return value is the template's data context in both paths. Don't add a second rendering mechanism, and don't put SSR-only constructs in a view.

**Helpers and partials.** Only `eq`, `json` and `date` exist, and each is registered twice — in `src/main.ts` (SSR) and `web/js/app.js` (client) — so a new helper must be added to both. Every `.hbs` in `src/shared/ui/views/components/` is a partial named after its file (`{{> flash}}`, or `{{> myField name="x" value=y}}` with parameters), served to the client by `/_partials`. A module keeps its own partials in `src/modules/<module>/views/partials/`, named the same way; names are shared by the whole app, so start them with the module's name. `{{date value}}` shows a date and time in the signed-in user's timezone (UTC when unknown), the same on both paths; its two copies, `src/shared/ui/formatDate.ts` and `web/js/format-date.js`, are tested against each other. Pre-select an `<option>` with `{{#if (eq id ../model.field)}}selected{{/if}}`. Breadcrumbs are derived from `nav.hbs` by URL prefix, so a route with no nav link shows only its page heading.

**Dropdown menu.** `web/js/menu.js` is an Alpine component; Escape, a click outside or choosing an item closes it.

```html
<div class="menu" x-data="menu" @keydown.escape="onEscape($event)" @click.outside="close()">
  <button type="button" class="menu__button" :aria-expanded="open" @click="toggle()" aria-haspopup="true" aria-label="More"><i data-lucide="more-horizontal"></i></button>
  <div class="menu__items" x-show="open" x-cloak @click="onItem()">
    <a class="menu__item" href="/x">Open</a>
    <button type="button" class="menu__item menu__item--danger" hx-delete="/x/1">Delete</button>
  </div>
</div>
```

## HTML from users

A view that prints HTML with `{{{ }}}` may only print what was cleaned **when it was written**. In the service, `src/shared/html/richText.ts`:

| Need | Helper |
| --- | --- |
| An editor's or an import's output: headings, lists, tables, images, code, links | `cleanHtml` |
| Paragraphs, bold, italic, underline, lists, links | `cleanBasicHtml` |
| Plain text shown as HTML | `textToHtml` |
| A preview or a search text of cleaned HTML; is anything there | `excerpt`, `htmlToText`, `isBlankHtml` |

They are allow-lists: `id`, `class`, `hx-*`, `x-*`, `on*` and `javascript:` never survive, and links open in a new tab. Everything else is printed with `{{ }}`, which escapes.

## Downloads and large bodies

- **CSV:** build the text with `toCsv(header, rows)` and answer with `sendCsv(res, 'name.csv', body)` (`src/shared/csv`): UTF-8 with a byte order mark, quoting, and an apostrophe before a cell a spreadsheet would run as a formula. The handler takes `@Res() res` and returns nothing. Link to it with a plain `<a href download>`, not `hx-get`. The file name is never user input.
- **Large JSON bodies:** the limit is 100 KB. `allowLargeJson(app, ['/api/docs'], '4mb')` (`src/shared/http/largeJson.ts`), called in `main.ts` before `listen`, raises it under the given paths only. Don't call `useBodyParser` by hand: it drops the default parser.

## Auth

A signed-in user lands on `MEMBER_HOME` (`src/shared/auth/memberHome.ts`) after login and registration, and error pages link to it. It is `/pages`, the example `cms` module: point it at your own first page when you remove that module.

`GET /` shows visitors a landing page (`auth/views/landing.hbs`, with `APP_NAME` and `APP_TAGLINE`) and sends members to `MEMBER_HOME`. To show a member a page *at* `/`, register one from your module's `onModuleInit`: `homePages.use({ render: (user, query) => Promise<RenderView | RenderRedirect> })`, with `HomePages` from `auth/public.ts`; only then may `MEMBER_HOME` be `/`. `{{appName}}` is available in the layout and what it draws on a full page, not in views, which HTMX also renders in the browser: pass it in the data there.

The session cookie is written and cleared only through `src/shared/auth/authCookie.ts`.

`RolesGuard` is global (`APP_GUARD`). It reads `Authorization: Bearer <token>`, falling back to the `access_token` cookie, and always attempts to authenticate so `req.user` (and `user.isAdmin` in views) is populated even on public routes.

`@Roles(...)` on a handler: `all` (anyone, including anonymous), `authenticated` (any logged-in user), `owner` (any authenticated user at the guard — the real check is `ownerId` in the service/store; `src/shared/auth/assertOwnerOrAdmin.ts` is the 403 variant with an admin bypass, `assertOwner.ts` is the strict owner-only variant), or any role string matched against `user.role` (e.g. `admin`). Missing token → `401` unless the route allows `all`; wrong role → `403`.

**Timezone.** `user.timezone` is an IANA name or `null`. The login and register forms send the browser's zone (`<input data-browser-timezone>`), which fills a missing one and never replaces a known one. Don't format a date with the server's or the browser's own zone.

**Sessions** (`src/shared/auth/Sessions.ts`). A token holds the user id and `users.session_version`, nothing else. Every request loads the user through the loader the `auth` module registers, so a changed role or a removed user counts from the next request. `UserStore.endSessions(id)` bumps the version, which signs the user out everywhere. Call it when an account is blocked. A plain logout only clears that browser's cookie. A database failure during the lookup is a 500, not a sign-out.

Use `@CurrentUser()` to reach the signed-in user. An `@owner` field is assigned from `user.sub` on create and is never accepted from a request body.

Service and store methods on an owned model take an optional `ownerId`, as in the [standard module](standard-module/README.md). When it is passed, list/search are filtered to that owner and get/update/delete return 404 if the row is not theirs. Omit it for unscoped access (public resources, or an admin). Controllers pass `ownerScope(user)` from `src/shared/auth/ownerScope.ts` — `undefined` for admins, `user.sub` otherwise.
