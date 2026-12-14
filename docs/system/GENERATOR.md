# Generator rules

What `scaffold generate` owns and what you may touch, the rules a domain model must follow to be readable by it, and what a migration can destroy. For the step-by-step procedure see [WORKFLOW.md](WORKFLOW.md); for the tag vocabulary and type mapping see [ANNOTATIONS.md](ANNOTATIONS.md).

## Model rules

Rules the domain model must follow so that `generate` can read it:

- Declare `id`, `createdAt`, `updatedAt` in the field list and constructor params; the generator supplies their columns without needing a tag. Never declare `deletedAt` — it's infrastructure, and the store filters on it.
- Supported field types: `string`, `number`, `boolean`, `Date`, or a value object wrapping one of those. `float`, `decimal`, `json` and `enum` are a generator error, not a silent fallback — model a fixed set of string literals as `string` + `@pattern`, and a JSON blob as a `@text` field wrapped in a value object that (de)serializes it.
- A field is a value object when its declared class type differs from the constructor `params` type for that field (e.g. `readonly slug: Slug` with `slug: string` in params). The generator reads the underlying primitive from the value object's `fromExisting`.
- Append `| null` identically to both the class field and the constructor param to make a column nullable (e.g. `readonly slug: string | null;` in both places — identical text, so it isn't mistaken for a value object).
- `src/modules/cms/domain/models/Page.ts` is the reference model; ANNOTATIONS.md's worked example is its fully-annotated form.
- A many-to-many link is not a model — the generator has no join-table support. Hand-write `infrastructure/schemas/<table>.ts` and a store beside the generated ones (hard delete, a unique index on the pair) and add the store to the module's `providers` yourself. `generate` leaves files that have no model alone.

The tag vocabulary — field tags (`@unique`, `@length`, `@text`, `@default`, `@column`, `@min`/`@max`, `@pattern`, `@owner`, `@derive`, `@input`, `@immutable`, `@search`, `@references`) and class tags (`@table`, `@no-timestamps`, `@no-soft-delete`, `@lookup`), their effects, the type-to-column/Zod mapping and the worked example — is in [ANNOTATIONS.md](ANNOTATIONS.md). Read it before annotating a model.

## File ownership — do not hand-edit generated blocks

`generate` rewrites these without asking. Changes you make inside them are lost on the next run:

| Ownership | Files / blocks | Command that writes it |
| --- | --- | --- |
| **Rewritten in full, every run** | `infrastructure/schemas/<table>.ts`, `tests/fixtures/<Model>.generated.ts` | `scaffold generate` |
| **Spliced in place, every run** | `Create<Model>Schema` / `Update<Model>Schema` in both controllers, `Create<Model>Dto` / `Update<Model>Dto` in the service, `<Model>Store.toModel` and its `searchBy<Field>` method | `scaffold generate` |
| **Created once, then left alone** | domain model + value objects, `Module.ts`, and (from `scripts/templates/module/`) controllers/services/stores/views/tests outside the blocks above | `scaffold module <name>` renders the whole placeholder module, including a placeholder domain model, in one shot; `scaffold generate` additionally renders any of the per-model files above from the same templates if they don't exist yet (e.g. you added a second model's `.ts` file to `domain/models/` by hand without re-scaffolding) |

Everything else in the module folder is untouched by either command. If you need behaviour the generator doesn't produce, put it in the hand-owned part of the file (a new service method, a new store query) rather than editing a generated block.

**Consequence for sequencing**: because the spliced blocks are rewritten on *every* `generate` run — regardless of which model actually changed — finish annotating and generating **all** models in a module before hand-writing any controller/service/store logic for it. Hand-writing `PageService` and then running `generate` again (even for an unrelated model in the same module) silently reverts any customization you made inside `PageService`'s spliced `CreatePageDto`/`UpdatePageDto` block.

### Never add fields inside a generated block

The splice replaces `Create<Model>Dto` / `Update<Model>Dto`, the Zod schemas, `toModel` and `searchBy<Field>` **by name, wholesale**. A field you added inside one is deleted on the next run — for every model in the module, not just the one you changed — and `--dry-run` won't warn you (it prints `would splice ProductService.ts: CreateProductDto`, nothing more).

- Put extras outside the block: `export interface CreateProductInput extends CreateProductDto { tagIds?: number[] }`, and have the service and controller take the `…Input` type.
- Before running `generate` in a module that already has hand-written code, commit (or copy `src/` aside), and diff afterwards. Apart from the models you meant to add and the module's registration lines, nothing should have changed.

## Migration hazards

`drizzle-kit` diffs the regenerated schema against the last snapshot in `drizzle/`, so:

- **Renaming a field** reads as a drop plus an add, and takes the data with it. Keep the column and rename only the property: change the field name and pin `@column` to the old column name.
- **Removing a field** is likewise destructive.
- Always read the generated SQL in `drizzle/` before running `db:migrate`.

## Traps when running `generate`

- **Tag arguments need parentheses.** The generator reads a tag's argument from `(...)`, so `@table order_items` is silently ignored and the table falls back to the default name; write `@table(order_items)`. The same goes for every tag that takes an argument.
- **`@pattern` is cut at the first `)`**, so `@pattern(^(a|b)$)` becomes a broken regex in the generated Zod schema. Write it without groups: `@pattern(^a$|^b$)`.
- **Value-object fixtures default to `'sample-<field>'`**, which throws for a value object that validates (JSON, a format, a fixed set). Wrap `make<Model>()` in a hand-owned fixture with valid defaults.
- **It scaffolds controllers and views for internal models.** `generate` renders the placeholder store, service, both controllers and four views for every model that has none, and registers them in the module, including models that are only ever written by a service or an event handler. Delete the files and the added `*Module.ts` lines again after each run, and keep your hand-written store and service.
- **It rewrites hand-tuned files.** Anything you changed inside a generated block (a schema file, a spliced `toModel` or `searchBy<Field>`, a fixture) is put back. Run `generate` on a clean tree, diff, and revert what isn't yours.
- **`drizzle-kit generate` asks "created or renamed?"** when a table or column disappears while another appears, and it needs a TTY to ask. Answer "create" (the default) and read the SQL: a rename is a `RENAME`, anything else is a drop plus an add. To keep data across a real change, hand-add a backfill to the migration before the drop.

## Known limitations

These are generator limitations, not conventions; work around them as described above until the generator is fixed.

- `@pattern` is cut at the first `)`, so patterns can't contain groups.
- `generate` scaffolds controllers and views for internal models that don't want them.
- `generate` rewrites hand-tuned files inside its blocks.
- `Fake<Model>Store.update()` resolves fields with `data.x ?? existing.x`, so it can't clear a nullable field back to `null`. Subclass the fake and delegate to the model's update method.

## Prefer declarative changes

Prefer declarative changes (annotate the model, re-run `generate`) over imperative ones (hand-writing the code the generator would emit).
