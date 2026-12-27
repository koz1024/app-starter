# Rendering and auth

How a web handler turns data into HTML or a JSON template, and how access is decided. Read it before writing or testing a controller or a view. The [standard module](standard-module/README.md) has a web controller and its four views.

## Rendering: `@RenderX`, one template, two paths

`@RenderX(templatePath, title?, layoutPath?)` on a Web controller handler branches on the `hx-request` header — `templatePath` is relative to `src/modules/`, e.g. `'cms/views/pageList'`; `title` defaults to `''` and becomes `pageTitle` in the view data, and may interpolate the handler's returned data with `${path.to.value}` (e.g. `'${page.title}'`); `layoutPath` defaults to `'layouts/main'` and is only used for the full-page path:

- no header → renders the `.hbs` server-side through `hbs`, wrapped in the layout, returns HTML
- `hx-request: true` → returns `{ template, data }` as JSON; the `hybrid-render` HTMX extension in `web/js/app.js` compiles it client-side with Handlebars (the layout is skipped — HTMX is swapping into an already-rendered page)

On the client, `app.js` runs once per page load even though htmx re-executes body scripts on Back/Forward; a script you add at the end of a layout must tolerate that too (start with an "already loaded" check if it adds listeners; an element's `id` is also a `window` property, so check for a function, not for the name). A `GET` answered before the partials are loaded is sent again once they are; another verb is not, so its handler should answer with `HX-Location` or an event rather than content to swap. A page missing from htmx's history cache is loaded in full (`refreshOnHistoryMiss` in the layout; a layout of your own needs the same `htmx-config` meta).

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

## The settings page

`/settings` shows one tab per group (`/settings#<key>`; no tab row while there is only one). The kit registers `account`: name, timezone, email, password, "Sign out other devices" (JSON: `/api/account`). A module adds its own from `onModuleInit`, with `SettingsGroups` from `auth/public.ts`:

```ts
this.groups.register({ key: 'tags', title: 'Tags', order: 40, view: 'tag/views/settingsTags', data: (user) => this.tagSettings.forUser(user) });
```

The view is a fragment without an `<h1>`, always rendered on the server. Its ids are shared with the other groups, so start them with the key. A form in it saves in place: `hx-swap="none"`, `triggerEvents(res, ['tags-saved'], 'Tags saved.')`, and a block that re-reads itself on that event, as `auth/views/settingsAccount.hbs` does.

## Popups and confirmations

One `<dialog id="popup">` (`components/popup.hbs`, scripts `popup-core.js`, `popup.js`) shows any page of the app. The server does not know about popups: a page opened in one is the same `@RenderX` response as for HTMX. The same address opened directly shows the full page.

| Response to a request made inside the popup | Meaning |
| --- | --- |
| Non-GET, 2xx, with `HX-Location` | Finished: go back to the previous content, or close |
| Non-GET, 2xx, without `HX-Location` | In-place edit: the popup stays open |
| GET with `HX-Location` (`RenderRedirect`) | Load that path in the popup, same level |
| 4xx, 5xx | Painted in the form's slots; a toast for elements without slots |
| 401 | `HX-Redirect`: login, then back to the page behind |

| Markup | Effect |
| --- | --- |
| `<a href="/x" data-popup>` (no `hx-*`) | Opens `/x` in the popup; inside a popup, as nested content. Ctrl, Cmd, Shift or middle click opens the full page |
| `<button type="button" data-popup="/x">` | The same for a button |
| `<a href="/x" data-popup-close>` on a Cancel link (no `hx-*`) | In a popup: Back or close, asking first. On a full page: an ordinary link |
| `data-autosave` on a form | Never counts as unsaved input |
| `hx-get="..." hx-trigger="item-changed from:body"` on a block of the page | The block refreshes itself when that event arrives. It targets itself, not an `#id` |

- Any other link inside a popup, or any GET that targets `#main`, leaves the popup for that full page, asking first. A part that updates in place inside a popup targets its own block.
- A view shown in a popup has no inline `<script>`. Behaviour goes in an Alpine component with `destroy()`.
- Changed, unsaved input (forms with `hx-post|put|patch|delete`, without `data-autosave`) is guarded by "Discard changes?" on every way out.
- Saves: `sendSaved(res, { path, message?, events? })` from `src/shared/ui/hxResponses.ts` answers `HX-Location` plus `HX-Trigger` (`app:saved` message and `<model>-changed` events). An event is a name, or `{ name, detail }` (type `TriggerEvent`) when its listeners need data; `detail` arrives as `event.detail`. A full page ignores the message. `triggerEvents(res, events, notice?)` is for in-place edits; `notice` shows as a toast (`app:notice`). Event names are `<model>-changed`, kebab case.
- `window.toast.success(message)` / `.error(message)`; the toast region moves into the topmost open dialog.
- Confirmations: write `hx-confirm="…?"`, never `confirm()`. Every `hx-confirm` opens the app's own dialog (`confirm-dialog.js`, `window.confirmDialog.ask(...)`). The confirm button has the pressed button's text, or "OK"; focus starts on Cancel.
- `navigateOnSuccess` inside a popup finishes it (`popup.done`) instead of navigating.

## Designing the interface

For every page a feature adds or changes, whether or not its doc mentions it. This is about doing what the doc asks well; it is not a licence to add features.

**Use knowledge of human psychology.** Design for how people see, decide and remember, not for how the data is stored. People scan instead of reading, remember little from one screen to the next, choose slower the more options they get, expect things to work as elsewhere, and hate losing work.

1. **Start from the person's task.** Before the markup, answer: what did they come here to do, what must they see first, what do they do next? Lay the page out in that order, and make the frequent action the shortest one. A page is not a dump of the model's fields.
2. **One main action per view.** One `.btn--primary`; the rest are `.btn--ghost`. A destructive action is set apart from the everyday ones. Rarely used actions go in a `.menu`, frequent ones stay visible.
3. **Group and rank.** Related things sit close together, unrelated ones apart. Size, weight and colour follow importance: what is urgent looks urgent, and what isn't doesn't compete with it.
4. **Less to choose, less to remember.** Ask only for what is needed now, prefill what the app knows, and pick sensible defaults. Show names, never ids. Keep the chosen filter, tab and open state after a save, a reload and Back.
5. **Every action answers.** The result shows where the person is looking, or in a toast. A slow action shows that it is working and can't be sent twice.
6. **Every state is designed:** empty (`.empty-state`: what will be here and the button to add the first one; a different text when a filter hides everything), a single item, very many, very long text, an error, no permission.
7. **Errors prevent and repair.** Limits are visible before submitting. A message says what happened and how to fix it, next to the field, and what was typed is still there. A disabled control says why, and the reason is true.
8. **Losing is hard, undoing is easy.** Confirm only what can't be undone, and name the thing and the consequence. Don't confirm harmless actions: people learn to click through.
9. **Words of the user, not of the code.** Buttons are verbs that name the result ("Publish page", not "Submit"), and one thing has one name everywhere.
10. **Same as the rest of the app.** Reuse the classes and components of `web/css/app.css` and the existing views before adding any. Colours, radii and shadows come from its variables: no hard-coded colours or `style="…"` for looks.
11. **Works for everyone.** Semantic HTML (`button` acts, `a` navigates, every input has a `label`); an icon-only button has an `aria-label` and a tooltip; everything is reachable by keyboard with a visible focus; text contrast is at least 4.5:1; colour is never the only signal; nothing important appears on hover only.
12. **Works on a phone.** At 390px nothing overflows or overlaps, and touch targets are about 44px.

Before you hand a page over, walk through it as a first-time user in a hurry, and again as someone who does this fifty times a day. Fix what makes either of them stop and think.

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

A changed password and "Sign out other devices" bump `users.session_version`, which ends every earlier session; a plain logout only clears this browser's cookie. Hash and check passwords with `PasswordHasher` only. The session cookie is written and cleared only through `src/shared/auth/authCookie.ts`.

`RolesGuard` is global (`APP_GUARD`). It reads `Authorization: Bearer <token>`, falling back to the `access_token` cookie, and always attempts to authenticate so `req.user` (and `user.isAdmin` in views) is populated even on public routes.

`@Roles(...)` on a handler: `all` (anyone, including anonymous), `authenticated` (any logged-in user), `owner` (any authenticated user at the guard — the real check is `ownerId` in the service/store; `src/shared/auth/assertOwnerOrAdmin.ts` is the 403 variant with an admin bypass, `assertOwner.ts` is the strict owner-only variant), or any role string matched against `user.role` (e.g. `admin`). Missing token → `401` unless the route allows `all`; wrong role → `403`.

**Timezone.** `user.timezone` is an IANA name or `null`. The login and register forms send the browser's zone (`<input data-browser-timezone>`), which fills a missing one and never replaces a known one. Don't format a date with the server's or the browser's own zone.

**Sessions** (`src/shared/auth/Sessions.ts`). A token holds the user id and `users.session_version`, nothing else. Every request loads the user through the loader the `auth` module registers, so a changed role or a removed user counts from the next request. `UserStore.endSessions(id)` bumps the version, which signs the user out everywhere. Call it when an account is blocked. A plain logout only clears that browser's cookie. A database failure during the lookup is a 500, not a sign-out.

Use `@CurrentUser()` to reach the signed-in user. An `@owner` field is assigned from `user.sub` on create and is never accepted from a request body.

Service and store methods on an owned model take an optional `ownerId`, as in the [standard module](standard-module/README.md). When it is passed, list/search are filtered to that owner and get/update/delete return 404 if the row is not theirs. Omit it for unscoped access (public resources, or an admin). Controllers pass `ownerScope(user)` from `src/shared/auth/ownerScope.ts` — `undefined` for admins, `user.sub` otherwise.
