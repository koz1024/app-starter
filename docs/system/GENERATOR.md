# Generator rules

What `npm run generate` writes, the rules a domain model must follow to be read by it, and what a migration can destroy. For the step-by-step procedure see [WORKFLOW.md](WORKFLOW.md); for the tags and the type mapping, [ANNOTATIONS.md](ANNOTATIONS.md).

## What it does

It reads the fields of each model and writes the code that only repeats them. That code is worth generating because it must agree in five places at once. Everything that holds a decision (services, stores' queries, controllers, views, tests) is written by hand, after the [standard module](standard-module/README.md).

**One rule of ownership: a file named `*.generated.ts` belongs to the generator, every other file is yours.** The generator never edits, creates or deletes any other file, and nobody edits a generated one. So it is always safe to run.

| Generated file | Content |
| --- | --- |
| `infrastructure/schemas/<table>.generated.ts` | The Drizzle table (exported under the table's name), `<Model>Row`, `New<Model>Row` |
| `infrastructure/stores/<Model>.generated.ts` | `to<Model>(row)`, the row → model mapping |
| `application/dto/<Model>.generated.ts` | `Create<Model>Dto`, `Update<Model>Dto` |
| `infrastructure/controllers/<Model>.generated.ts` | Zod: `Create/Update<Model>Schema` for JSON bodies, `Create/Update<Model>FormSchema` for posted forms |
| `tests/fixtures/<Model>.generated.ts` | `make<Model>()`, `Fake<Model>Store`, `FIXTURE_OWNER_ID` |

- **Only models tagged `@table(…)` are generated.** A model without the tag is hand-written throughout, schema included (`infrastructure/schemas/<table>.ts`).
- A model tagged `@internal` gets no DTO and no Zod schemas.
- When a model is deleted, or its table renamed, the files it left behind are removed.
- `npm run check:generated` fails when a file is out of date or edited by hand. The unit tests check it too.

**To add to generated code, extend it from your own file:** `CreateBookmarkFormSchema.extend({ … })`, `interface CreateBookmarkInput extends CreateBookmarkDto { … }`, `class FakeStore extends FakeBookmarkStore { … }`. If a generated file is wrong for your case, change the model's tags; if no tag can say it, drop `@table` and write that model's files by hand.

## Model rules

- The constructor takes one inline object type, `constructor(params: { … })`, with a param for every field.
- Declare `id`, `createdAt` and `updatedAt` on the class and in the params, without tags. Never declare `deletedAt`: soft delete belongs to the store.
- Field types: `string`, `number`, `boolean`, `Date`, or a value object over one of them. Anything else is an error. A fixed set of strings is a `string` with `@pattern(^(a|b)$)`; money is a value object over a `string`; JSON is a `@text` value object that parses and prints it.
- A field is a value object when its class type differs from its param type (`readonly url: WebAddress`, `url: string`). It must give the primitive back from `toString()` (or `valueOf()` for a number, boolean or date).
- Nullable: write `| null` on both the class field and the param.
- A many-to-many link is not a model: hand-write `infrastructure/schemas/<table>.ts` and a store.

A mistake is an error that names the field, not a silent fallback: an unknown tag, a tag without its `(…)`, a field missing from the constructor. When one model is wrong, nothing in its module is written.

## Migration hazards

`drizzle-kit` diffs the schemas against the last snapshot in `drizzle/`, so:

- **Renaming a field** reads as a drop plus an add, and takes the data with it. Keep the column and rename only the property: change the field name and pin `@column` to the old column name.
- **Removing a field** is likewise destructive.
- **"Created or renamed?"**: `drizzle-kit generate` asks this when something disappears while something else appears, and it needs a TTY to ask. Answer "create" (the default) and read the SQL: a rename is a `RENAME`, anything else is a drop plus an add. To keep data across a real change, hand-add a backfill to the migration before the drop.
- Always read the generated SQL in `drizzle/` before running `db:migrate`.

## Limitations

- No `float`, `decimal`, `json` or `enum` columns, no join tables, no foreign keys (references are plain ids, checked in services).
- An index has no sort direction or prefix length.
- `@search` adds a `searchBy<Field>` to the fake store only; the real query is yours, in the store.
