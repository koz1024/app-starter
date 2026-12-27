# The standard module

What a module of this kit looks like. `modules/bookmark/` is a complete, working one: links a user saves for themselves, with a JSON API, web pages, events and tests. **Write new code the way it is written here.**

Real modules in `src/modules` are not the pattern: apps change, extend and delete them, and each has its own reasons for what it does. Copy from one only when a feature doc names it.

It is code, not a sketch: it is typechecked, its unit tests run with `npm test`, and `npm run generate` keeps its generated files current. It is not part of the app: nothing in `src/` imports it, and it isn't built. (`shared` here is a link to `src/shared`, so the imports read exactly as they do in `src/modules/<name>/`.)

## How to use it

1. Work out which files the feature needs. **Create only those**: a model that only an event handler writes needs no controller, no views and no `public.ts`.
2. For each, open the file below that does the same job and write yours like it, with your names, fields and rules. Read one file at a time; you rarely need them all.
3. Never copy a `*.generated.ts` file. Write the model and run `npm run generate -- <module>`.

## The files

Paths are relative to [`modules/bookmark/`](modules/bookmark/). "Gen" files are written by the generator ([GENERATOR.md](../GENERATOR.md)).

| File | Its job, and what to notice |
| --- | --- |
| [`domain/models/Bookmark.ts`](modules/bookmark/domain/models/Bookmark.ts) | Fields with their tags, and every business rule. `prepare()` applies the rules to new input, `withUpdates()` to a change (`undefined` = leave alone, `null` = clear) and returns a new instance. Throws plain `Error`s. No framework imports. |
| [`domain/valueObjects/WebAddress.ts`](modules/bookmark/domain/valueObjects/WebAddress.ts) | A value with its own rules. `create()` checks new input; `fromExisting()` trusts a stored value, so tightening a rule never makes old rows unreadable. |
| Gen `application/dto/Bookmark.generated.ts` | What the service takes. |
| [`application/services/BookmarkService.ts`](modules/bookmark/application/services/BookmarkService.ts) | Orchestration: the 404, `asBadRequest` around the model, the event after the write. Every method on existing rows takes `ownerId?`. |
| [`application/queries/BookmarkQuery.ts`](modules/bookmark/application/queries/BookmarkQuery.ts) | What other modules may read. Returns a plain `BookmarkView`, never the model. Only when another module needs it. |
| [`application/events/BookmarkEvents.ts`](modules/bookmark/application/events/BookmarkEvents.ts) | Event name, payload type and factory. Only when someone else may react. |
| Gen `infrastructure/schemas/bookmarks.generated.ts` | The Drizzle table and its row types. |
| Gen `infrastructure/stores/Bookmark.generated.ts` | `toBookmark(row)`. |
| [`infrastructure/stores/BookmarkStore.ts`](modules/bookmark/infrastructure/stores/BookmarkStore.ts) | All SQL. Every query goes through `visible()`, so the soft-delete and owner filters can't be forgotten. Write only the queries something calls. |
| Gen `infrastructure/controllers/Bookmark.generated.ts` | Zod: `…Schema` for JSON, `…FormSchema` for posted forms. |
| [`infrastructure/controllers/BookmarkApiController.ts`](modules/bookmark/infrastructure/controllers/BookmarkApiController.ts) | JSON: `safeParse` → 400, delegate, `toJSON()`. |
| [`infrastructure/controllers/BookmarkWebController.ts`](modules/bookmark/infrastructure/controllers/BookmarkWebController.ts) | Pages and forms: `@RenderX`, `safeParse` → 422, blank inputs to `null` *before* parsing, `sendSaved` after a save. |
| [`views/`](modules/bookmark/views/) | `bookmarkList`, `bookmarkDetail`, `bookmarkNew`, `bookmarkEdit`: error slots, the checkbox pair, empty states, delete in a list and on a page, a Cancel link that also works in a popup. |
| [`BookmarkModule.ts`](modules/bookmark/BookmarkModule.ts), [`public.ts`](modules/bookmark/public.ts) | Nest wiring; the only file other modules import. |
| Gen `tests/fixtures/Bookmark.generated.ts` | `makeBookmark()` and `FakeBookmarkStore`. |
| [`tests/domain/`](modules/bookmark/tests/domain/Bookmark.test.ts), [`tests/application/`](modules/bookmark/tests/application/BookmarkService.test.ts) | Unit tests: rules on the model, orchestration on the fake store. |
| [`tests/e2e/000-bookmark.e2e.ts`](modules/bookmark/tests/e2e/000-bookmark.e2e.ts) | The model e2e spec. Not run here (the app has no bookmarks); its comment says what a spec covers. |

## After the files: wiring

- Register the module in `src/AppModule.ts` (import, and a line in `imports`).
- Add a link to `src/shared/ui/views/components/nav.hbs`; breadcrumbs come from it.
- `npm run db:generate`, and read the SQL.
- Add the module, and its events, to `docs/app/architecture.md`.

## Variations

**The field must be unique.** Tag it `@unique`, or the class `@unique(ownerId, title)` for "unique per owner". Check first for a good message, and let the index decide a race:

```ts
try {
  return await this.bookmarkStore.create(row);
} catch (e) {
  if (isDuplicateKeyError(e)) throw new ConflictException('You already have a bookmark with this title');
  throw e;
}
```

A soft-deleted row still holds its unique value. If the value must be free again after a delete, tag the class `@no-soft-delete`.

**The model is internal** (written by a service or an event handler, never from a request). Tag the class `@internal`: it gets a table, a mapping and fixtures, but no DTO and no Zod. Write the model, the store and the service, and no controller or views.

**The form has a field that is not on the model** (a secret, a list of ids). Extend the generated schema and DTO; don't replace them:

```ts
const CreateRequest = CreateBookmarkFormSchema.extend({ tagIds: z.array(z.coerce.number()).optional() });
export interface CreateBookmarkInput extends CreateBookmarkDto { tagIds?: number[] }
```

**Anyone may read it.** `@Roles('all')` on the read routes, and no `ownerId` in those calls. Writes stay as they are. `user` is null in the view for a visitor: pass a `canEdit` from the handler and wrap the edit controls in `{{#if canEdit}}`.

**Admins only.** `@Roles('admin')` on the routes, no `ownerId`.

**It points at another record** (`folderId`). `@references(bookmark.Folder.id)` on the field documents it; there is no foreign key. The service checks that the row exists and belongs to the right owner: `dto.ownerId` on create, `existing.ownerId` on update ([CONVENTIONS.md](../CONVENTIONS.md#cross-entity-checks-and-ownership)). A record in another module is checked through that module's query.

**Many-to-many.** Hand-write `infrastructure/schemas/<table>.ts` (no `.generated`), with a unique index on the pair, and a store beside it. Delete links for real.

**It reacts to another module's event.** Subscribe in `onModuleInit`; keep the handler fast:

```ts
@Injectable()
export class BookmarkCleanup implements OnModuleInit {
  constructor(private readonly eventBus: EventBus, private readonly bookmarkStore: BookmarkStore) {}

  onModuleInit(): void {
    this.eventBus.on<FolderDeleted>(FOLDER_DELETED, ({ payload }) => this.bookmarkStore.clearFolder(payload.folderId));
  }
}
```

**The store has queries of its own.** Add them to a subclass of the fake, in a file you own (`tests/fixtures/<name>.ts`): `class FakeStore extends FakeBookmarkStore { … }`.

## Changing it

Change it when a convention changes, together with the doc that states the convention. Keep it small: it shows how things are done, not everything that can be done.
