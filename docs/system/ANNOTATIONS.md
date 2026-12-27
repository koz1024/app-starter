# Model annotations reference

`npm run generate` reads `domain/models/*.ts` and writes the code that repeats their fields. The domain model, a plain TypeScript class with no framework dependencies, is the single source of truth; what TypeScript can't say about a field is said by a JSDoc tag on it. Which files are written, and the rules a model must follow, are in [GENERATOR.md](GENERATOR.md).

Contents:

- [Why the model, not a schema file](#why-the-model-not-a-schema-file)
- [What the generator can infer on its own](#what-the-generator-can-infer-on-its-own)
- [Field tags](#field-tags)
- [Class tags](#class-tags)
- [Field types](#field-types)
- [Implicit fields](#implicit-fields)
- [Value objects](#value-objects)
- [Worked example](#worked-example)

## Why the model, not a schema file

A domain model already states a field's name, its TypeScript type, and — via the constructor parameter list — whether it's optional. That covers most of what codegen needs. What plain TS *can't* express is the handful of things that are infrastructure metadata, not business shape: a `UNIQUE` constraint, a `varchar` length, a column name that differs from the property name, or "this field is computed, never submitted by the client." Those become JSDoc tags on the field, right where the field is declared, instead of a parallel file that can drift out of sync with the class it describes.

## What the generator can infer on its own

Nothing below needs a tag:

- **TS type and nullability** — read from the model's constructor `params` object type, e.g. `title: string` vs. `description: string | null`.
- **Column name** — snake_case of the property name (`authorId` → `author_id`), unless overridden with `@column`.
- **`id`, `createdAt`, `updatedAt`, `deletedAt`** — their columns; see [Implicit fields](#implicit-fields).
- **Value-object wrapping** — see [Value objects](#value-objects).

## Field tags

Written as JSDoc directly above the field declaration, with every argument in parentheses. Text around the tags is fine. An unknown tag, or a tag without its argument, is an error.

```ts
/** Shown in lists. @min(1) @length(255) @search */
readonly title: string;
```

| Tag | Argument | Effect |
| --- | --- | --- |
| `@length(n)` | number | `varchar(n)`; also the Zod `.max(n)`. `string` fields only; default `255`. |
| `@text` / `@mediumtext` | — | `text` (64 KB) or `mediumtext` (16 MB) instead of `varchar`; no Zod cap unless `@max` gives one. |
| `@datetime` | — | `datetime` instead of `timestamp`, for a `Date` that may lie beyond 2038 or before 1970. |
| `@unique` | — | `UNIQUE` index on the column. The service turns a collision into a `409` (`isDuplicateKeyError`). |
| `@index` | — | Plain index on the column. |
| `@default(v)` | value | Column default. Makes the field optional on create, and is its fixture value. Read as the field's own type: `@default(0.00)` on a string is `'0.00'`. |
| `@sample(v)` | value | Fixture value of a required field, for one whose value object refuses `'sample-<field>'`. Affects tests only. |
| `@column(name)` | identifier | Explicit column name. Use it to rename a property without a destructive migration. |
| `@min(n)` / `@max(n)` | number | Zod `.min(n)` / `.max(n)`: length of a `string`, value of a `number`. |
| `@pattern(re)` | regex source | Zod `.regex(re)`. Groups and commas are fine: `@pattern(^(ab){1,3}$)`. |
| `@owner` | — | The id of the entity's owner: set from `user.sub` on create, never accepted from a request. The fake store's methods take `ownerId?`. |
| `@derive(from, Factory.method)` | source field, factory | Documents that the service computes the value; it is never accepted from a request. |
| `@input(mode)` | `both` \| `create` \| `update` \| `none` | Which request bodies (DTO and Zod) have the field. Default `both`. `@owner` and `@derive` imply `none`. |
| `@immutable` | — | Shorthand for `@input(create)`. |
| `@search` | — | Adds `searchBy<Field>` to the fake store, to match the one you write in the store. |
| `@references(module.Model.field)` | dotted path | Documents which record a plain id points at. Generates nothing. |

## Class tags

Written as JSDoc above the class declaration:

```ts
/** @table(subscriptions) @internal @unique(ownerId, productId) */
export class Subscription { ... }
```

| Tag | Argument | Effect |
| --- | --- | --- |
| `@table(name)` | identifier | **Puts the model under the generator**, and names the MySQL table and the Drizzle export. Without it the model is hand-written and the generator skips it. |
| `@internal` | — | Never written from a request: no DTO and no Zod schemas. |
| `@unique(a, b)` | two or more fields | Composite unique index. May be repeated. |
| `@index(a, b)` | two or more fields | Composite index. May be repeated. |
| `@no-timestamps` | — | No `createdAt` / `updatedAt` columns. |
| `@no-soft-delete` | — | No `deletedAt` column; the fake store gets `delete` instead of `softDelete`. |
| `@lookup(field)` | a `@unique` field | Adds `findBy<Field>` to the fake store, for a model that routes find by something other than `:id`. |

## Field types

| TS type on the model | Drizzle column | `…Schema` (JSON) | `…FormSchema` (forms) |
| --- | --- | --- | --- |
| `string` (default) | `varchar(length)` | `z.string().max(length)` | same |
| `string` + `@text` / `@mediumtext` | `text` / `mediumtext` | `z.string()` | same |
| `number` | `int` | `z.number()` | `z.coerce.number()` |
| `boolean` | `boolean` | `z.boolean()` | `z.preprocess(toBoolean, z.boolean())` |
| `Date` | `timestamp`, or `datetime` with `@datetime` | `z.coerce.date()` | same |

There are two sets because a form posts only strings while JSON has types. `toBoolean` (`src/shared/forms/formParse.ts`) also handles the hidden input that tells an unticked checkbox from an absent field.

### Nullable fields

Append `| null` to a field's type in **both** the class field and the constructor param (identical text in both places, so it isn't mistaken for a value object) to make a column nullable:

```ts
readonly slug: string | null;
// ...
constructor(params: { slug: string | null; /* ... */ }) { ... }
```

Effects: the column omits `.notNull()`; the Zod schemas get `.nullable()`; the field is optional on create; the fixture value is `null`. A form posts `''` for a blank input, so the web controller turns it into `null` before `safeParse`: `emptyToNull` on create, `blankToNullIfPresent` on update. Without them a blank number input becomes `0`.

## Implicit fields

The generator supplies these columns:

| Field | Column | Added when | Definition |
| --- | --- | --- | --- |
| `id` | `id` | always | `int().autoincrement().primaryKey()` |
| `createdAt` | `created_at` | no `@no-timestamps` | `timestamp().notNull().defaultNow()` |
| `updatedAt` | `updated_at` | no `@no-timestamps` | `timestamp().notNull().defaultNow().onUpdateNow()` |
| `deletedAt` | `deleted_at` | no `@no-soft-delete` | `timestamp()` (nullable) |

Declare `id`, `createdAt` and `updatedAt` on the class and in the constructor, without tags. `deletedAt` never appears on the model; the store filters on it. With `@no-timestamps`, leave the two dates out, or declare one as an ordinary field if the model needs it.

## Value objects

A field is a value object when its type on the class differs from its type in the constructor params:

```ts
export class Bookmark {
  readonly url: WebAddress;
  constructor(params: { url: string; /* ... */ }) {
    this.url = WebAddress.fromExisting(params.url);
  }
}
```

The column, the Zod schema and the DTO use the type from the params. The fake store reads it back with `toString()` (for a string) or `valueOf()`, so the value object must have it. The generator never writes a value object.

## Worked example

The standard module's [`Bookmark`](standard-module/modules/bookmark/domain/models/Bookmark.ts), with the [table](standard-module/modules/bookmark/infrastructure/schemas/bookmarks.generated.ts), [Zod schemas](standard-module/modules/bookmark/infrastructure/controllers/Bookmark.generated.ts), [DTOs](standard-module/modules/bookmark/application/dto/Bookmark.generated.ts), [mapping](standard-module/modules/bookmark/infrastructure/stores/Bookmark.generated.ts) and [fixtures](standard-module/modules/bookmark/tests/fixtures/Bookmark.generated.ts) generated from it.
