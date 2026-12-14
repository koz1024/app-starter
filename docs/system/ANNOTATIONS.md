# Model annotations reference

`npm run scaffold -- generate <module>` reads `domain/models/*.ts` (and `domain/valueObjects/*.ts`) in a module and regenerates the code that mirrors their fields. The domain model — a plain TypeScript class, no framework dependencies — is the single source of truth. There is no separate schema file: what you annotate on the model is what gets generated.

Contents:

- [Why the model, not a schema file](#why-the-model-not-a-schema-file)
- [What the generator can infer on its own](#what-the-generator-can-infer-on-its-own)
- [Field tags](#field-tags)
- [Class tags](#class-tags)
- [Field types](#field-types)
- [Implicit fields](#implicit-fields)
- [Value objects](#value-objects)
- [What gets generated from what](#what-gets-generated-from-what)
- [File ownership: regenerated vs. once vs. never](#file-ownership-regenerated-vs-once-vs-never)
- [Worked example](#worked-example)

## Why the model, not a schema file

A domain model already states a field's name, its TypeScript type, and — via the constructor parameter list — whether it's optional. That covers most of what codegen needs. What plain TS *can't* express is the handful of things that are infrastructure metadata, not business shape: a `UNIQUE` constraint, a `varchar` length, a column name that differs from the property name, or "this field is computed, never submitted by the client." Those become JSDoc tags on the field, right where the field is declared, instead of a parallel file that can drift out of sync with the class it describes.

## What the generator can infer on its own

Nothing below needs a tag:

- **TS type and required/optional** — read from the model's constructor `params` object type, e.g. `title: string` vs. `content?: string`.
- **Column name** — snake_case of the property name (`authorId` → `author_id`), unless overridden with `@column`.
- **`id`, `createdAt`, `updatedAt`, `deletedAt`** — never declared on the model; see [Implicit fields](#implicit-fields).
- **Value-object wrapping** — see [Value objects](#value-objects).

## Field tags

Written as JSDoc directly above the field declaration:

```ts
/** @unique @length(255) @search */
readonly title: string;
```

| Tag | Argument | Effect |
| --- | --- | --- |
| `@unique` | — | `UNIQUE` constraint on the column; a create that collides is a `409 Conflict`. |
| `@length(n)` | number | `varchar(n)`; also the Zod `.max(n)`. `string` fields only; default `255`. |
| `@text` | — | Use `text` instead of `varchar` (no length cap). |
| `@default(v)` | scalar | Column default; also the fallback used when the field is absent from a create payload. Marks the field optional in `Create<Model>Dto`. |
| `@column(name)` | identifier | Explicit column name, overriding the derived snake_case one. Use it to rename a property without a destructive migration. |
| `@min(n)` / `@max(n)` | number | Zod `.min(n)` / `.max(n)`. For `string`, length bounds; for `number`, value bounds. |
| `@pattern(re)` | regex source | Zod `.regex(re)`. |
| `@owner` | — | This field holds the id of the entity's owner. Assigned from `user.sub` on create — never accepted from the request body. Generated service and store methods take optional `ownerId?`; when it is passed, reads and writes are scoped to that owner (a miss is a 404). Controllers pass `ownerScope(user)` (`undefined` for admins). |
| `@derive(from, Factory.method)` | source field, factory | The value is computed by calling `Factory.method(dto.<from>)`, never submitted by the client. `Factory` must be a value object or domain model with a static method of that name. |
| `@input(mode)` | `both` \| `create` \| `update` \| `none` | Where the field may come from the request. Default `both`. `@owner` and `@derive` imply `none`. |
| `@immutable` | — | Shorthand for `@input(create)`. |
| `@search` | — | Included in the `LIKE %q%` search handler. |
| `@references(module.Model.field)` | dotted path | Documents a scalar foreign key. Generates no SQL `REFERENCES` clause or join — recorded for the store's typing and for humans. |

## Class tags

Written as JSDoc above the class declaration. Every tag that takes an argument takes it in parentheses:

```ts
/** @table(pages) */
export class Page { ... }
```

| Tag | Argument | Default | Effect |
| --- | --- | --- | --- |
| `@table(name)` | identifier | snake_case plural of the class name | The MySQL table name and the Drizzle export name in `infrastructure/schemas/`. The parentheses are required: `@table pages` is silently ignored and the default name is used. |
| `@no-timestamps` | — | timestamps on | Omits `createdAt` / `updatedAt`. |
| `@no-soft-delete` | — | soft delete on | Omits `deletedAt`; `delete` becomes a hard `DELETE` instead of an `UPDATE`. |
| `@lookup(field)` | field name | `id` | Alternative unique key used by routes other than `:id` (`cms` uses `slug`). Must name a field tagged `@unique`. |

## Field types

| TS type on the model | Drizzle column | Zod (API controller) | Zod (Web controller) |
| --- | --- | --- | --- |
| `string` (default) | `varchar(length)` | `z.string().max(length)` | same |
| `string` + `@text` | `text` | `z.string()` | same |
| `number` | `int` | `z.number()` | `z.coerce.number()` |
| `boolean` | `boolean` | `z.boolean()` | `z.preprocess(toBoolean, z.boolean())` |
| `Date` | `timestamp` | `z.coerce.date()` | same |

The API/Web split exists because a Web controller receives form-encoded strings while an API controller receives JSON — see `PageWebController`'s `toBoolean` preprocessor, which also handles the hidden-input trick that makes an unchecked checkbox distinguishable from an absent field.

`float` / `decimal` / `json` / `enum` are not mapped to a column type yet. A model field of one of those shapes is a generator error until support is added. Model a fixed set of string literals as a plain `string` field with `@pattern`, and a JSON blob as a `@text` field wrapped in a value object that (de)serializes it (see [Value objects](#value-objects)).

### Nullable fields

Append `| null` to a field's type in **both** the class field and the constructor param (identical text in both places, so it isn't mistaken for a value object) to make a column nullable:

```ts
readonly slug: string | null;
// ...
constructor(params: { slug: string | null; /* ... */ }) { ... }
```

Effects: the Drizzle column omits `.notNull()`; the Zod schema gets `.nullable()` and, like a field with `@default`, becomes `.optional()` in both `Create`/`Update` schemas; `Create<Model>Dto`'s field is optional; the generated fixture defaults the field to `null`. A Web controller receiving `''` for an unset `<select>`/text input is responsible for normalizing that to `null` itself before `safeParse` — the generator doesn't do this, since it isn't visible from the model alone which fields need it. Use `emptyToNull` (create) and `blankToNullIfPresent` (update) from `src/shared/forms/formParse.ts`; without them a blank number input coerces to `0`.

## Implicit fields

Never declare these on the model — the generator adds them automatically:

| Field | Column | Added when | Definition |
| --- | --- | --- | --- |
| `id` | `id` | always | `int().autoincrement().primaryKey()` |
| `createdAt` | `created_at` | no `@no-timestamps` | `timestamp().notNull().defaultNow()` |
| `updatedAt` | `updated_at` | no `@no-timestamps` | `timestamp().notNull().defaultNow().onUpdateNow()` |
| `deletedAt` | `deleted_at` | no `@no-soft-delete` | `timestamp()` (nullable) |

`id`, `createdAt` and `updatedAt` still appear on the domain model's constructor and `toJSON()` — they're implicit only in the sense that codegen supplies them without a tag. `deletedAt` never appears on the domain model; it's infrastructure, and the store filters on it.

## Value objects

A field is a value object, not a raw scalar, when its declared TS type differs from the type accepted by the model's constructor `params` for that field — e.g. `Page.slug` is `Slug` on the class but `string` in the constructor params:

```ts
export class Page {
  readonly slug: Slug;
  constructor(params: { slug: string; /* ... */ }) {
    this.slug = Slug.fromExisting(params.slug);
  }
}
```

The generator resolves the underlying primitive from the value object's `fromExisting` (or equivalent single-argument wrapping) static method, and uses that primitive for the column type, the Zod schema, and the DTO. `domain/valueObjects/<Name>.ts` itself is never generated or modified — see [File ownership](#file-ownership-regenerated-vs-once-vs-never).

## What gets generated from what

| Source | Generated artifact |
| --- | --- |
| Model fields, `@table`, timestamps/soft-delete tags | `infrastructure/schemas/<table>.ts` (Drizzle table + `<Model>Row` / `New<Model>Row` types) — whole file rewritten |
| Model fields + `@input` rules + `@owner` + `@derive` | `Create<Model>Dto` / `Update<Model>Dto` in `application/services/<Model>Service.ts` — spliced in place |
| Model fields + `@input` rules + type table above | `Create<Model>Schema` / `Update<Model>Schema` in `infrastructure/controllers/<Model>ApiController.ts` and `<Model>WebController.ts` — spliced in place |
| Model fields + `@search` + `@owner` | `<Model>Store.searchBy<Field>` — spliced in place; takes `ownerId?` when the model has `@owner` |
| Model fields | `tests/fixtures/<Model>.generated.ts` — `make<Model>(overrides)`, `Fake<Model>Store` (also takes `ownerId?` when the model has `@owner`), `FIXTURE_OWNER_ID` — whole file rewritten |

## File ownership: regenerated vs. once vs. never

| Class | Files | Behaviour on `generate` |
| --- | --- | --- |
| **regenerated** | Drizzle schema file, the `Create`/`Update` Zod schemas and DTOs (by name, in place), `tests/fixtures/<Model>.generated.ts`, `<Model>Store.toModel` and its `searchBy<Field>` method name | Rewritten every run. Do not hand-edit these blocks — regeneration does not ask first. |
| **created if missing, then left alone** | domain model, value objects, controllers/service/store (everything outside the regenerated blocks above), views, hand-written tests | Rendered from `scripts/templates/module/` only if the file doesn't exist yet. An existing file's hand-written parts are never touched. |
| **never** | anything else in the module folder | Untouched. |

The workflow for adding a field to an existing model:

1. Add the field to the model's constructor params and field list, with whatever tags apply.
2. `npm run scaffold -- generate <module>` — the table, Zod schemas, DTOs and fixtures pick it up. Domain logic, views and hand-written tests do not, because they're yours.
3. Extend the hand-written files by hand where the new field needs to appear (e.g. a view).
4. `npm run db:generate && npm run db:migrate` — drizzle-kit diffs the regenerated schema against the last snapshot in `drizzle/` and emits the migration.
5. `npm run typecheck && npm test`.

Two things to watch, same as any Drizzle-backed schema change:

- **Renaming a field** is a drop plus an add as far as `drizzle-kit` is concerned, and takes the data with it. Keep the column and rename only the property: change the field name and pin `@column` to the old value.
- **Removing a field** is likewise destructive. Review the generated SQL in `drizzle/` before running `db:migrate`.

## Worked example

```ts
/** @table(pages) */
export class Page {
  readonly id: number;
  /** @unique @derive(title, Slug.create) */
  readonly slug: Slug;
  /** @min(1) @length(255) @search */
  readonly title: string;
  /** @text @min(1) */
  readonly content: string;
  /** @default(false) */
  readonly published: boolean;
  /** @owner @column(author_id) @references(auth.User.id) */
  readonly authorId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    slug: string;
    title: string;
    content: string;
    published: boolean;
    authorId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    // ...
  }
}
```

This is the annotated shape of the hand-built `src/modules/cms` module, kept here as a reference for the tag vocabulary — `generate` is not run against `cms` itself; see the module's own files for its (currently un-annotated) source of truth.
