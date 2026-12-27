import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseTags } from '../annotations';
import { emitDto } from '../emit/dto';
import { emitFixture } from '../emit/fixture';
import { emitSchema } from '../emit/schema';
import { emitZod } from '../emit/zod';
import { generateModule } from '../module';
import { pluralCamel } from '../naming';
import { parseModelFile } from '../parseModel';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'generate-test-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

let n = 0;
/** A module folder with one model. `fields` are `[tags, name, type, constructor type?]`. */
function moduleWith(classDoc: string, fields: [string, string, string, string?][], Model = 'Thing'): string {
  const dir = path.join(tmp, `module${++n}`);
  writeModel(dir, classDoc, fields, Model);
  return dir;
}
function writeModel(dir: string, classDoc: string, fields: [string, string, string, string?][], Model = 'Thing'): void {
  fs.mkdirSync(path.join(dir, 'domain/models'), { recursive: true });
  fs.writeFileSync(path.join(dir, `domain/models/${Model}.ts`), `${classDoc}
export class ${Model} {
  readonly id: number;
${fields.map(([tags, name, type]) => `${tags ? `  /** ${tags} */\n` : ''}  readonly ${name}: ${type};`).join('\n')}
  constructor(params: { id: number; ${fields.map(([, name, type, param]) => `${name}: ${param ?? type};`).join(' ')} }) {}
}
`);
}
function parse(classDoc: string, fields: [string, string, string, string?][]) {
  const ir = parseModelFile(path.join(moduleWith(classDoc, fields), 'domain/models/Thing.ts'));
  assert.ok(ir);
  return ir;
}
const T = '/** @table(things) */';

describe('parseTags', () => {
  it('keeps nested brackets, escapes and commas in an argument', () => {
    assert.deepEqual(parseTags('/** @pattern(^(a|b)[)]\\)$) @default(a, b) @unique */'), [
      { name: 'pattern', arg: '^(a|b)[)]\\)$' }, { name: 'default', arg: 'a, b' }, { name: 'unique' },
    ]);
  });
  it('ignores emails and inline links', () => {
    assert.deepEqual(parseTags('/** Ask me@example.com, see {@link Foo}. */'), []);
  });
});

describe('parseModelFile', () => {
  it('skips a model without @table, whatever its JSDoc says', () => {
    const dir = moduleWith('/** @anything goes */', [['@whatever', 'name', 'string']]);
    assert.equal(parseModelFile(path.join(dir, 'domain/models/Thing.ts')), null);
  });
  it('rejects mistakes that would otherwise be ignored', () => {
    const cases: [string, [string, string, string, string?][], RegExp][] = [
      ['/** @table things */', [], /@table needs its argument in parentheses/],
      [T, [['@uniqe', 'name', 'string']], /Thing\.name: unknown tag @uniqe/],
      [T, [['@length', 'name', 'string']], /@length needs its argument/],
      [T, [['', 'price', 'Decimal', 'Decimal']], /unsupported type "Decimal"/],
      [T, [['', 'name', 'string', 'string | null']], /"\| null" on both or neither/],
      [T, [['', 'deletedAt', 'Date']], /never declare deletedAt/],
      [T, [['@pattern([a)', 'name', 'string']], /no closing parenthesis/],
      [T, [['@text', 'count', 'number']], /are for string fields/],
      ['/** @table(things) @unique(a, b) */', [['', 'a', 'string']], /names "b", which is not a field/],
      ['/** @table(things) @lookup(a) */', [['', 'a', 'string']], /must name a @unique field/],
    ];
    for (const [doc, fields, message] of cases) assert.throws(() => parse(doc, fields), message);
  });
  it('reads the doc block even with a line comment under it', () => {
    assert.equal(parse('/** @table(things) @internal */\n// a note', []).internal, true);
  });
  it('reads @default as the type of the field', () => {
    const ir = parse(T, [['@default(0.00)', 'amount', 'Money', 'string'], ['@default(3)', 'count', 'number'], ['@default(true)', 'on', 'boolean']]);
    assert.deepEqual(ir.fields.map((f) => f.default), ['0.00', 3, true]);
    assert.equal(ir.fields[0].valueObject, 'Money');
  });
});

describe('emitters', () => {
  it('schema: column types, single and composite indexes', () => {
    const out = emitSchema(parse('/** @table(things) @unique(ownerId, key) @index(ownerId, at) @no-timestamps @no-soft-delete */', [
      ['@owner', 'ownerId', 'number'], ['@column(old_key) @index', 'key', 'string'], ['@datetime', 'at', 'Date | null'], ['@mediumtext', 'body', 'string'],
    ]));
    assert.match(out, /key: +varchar\('old_key', \{ length: 255 \}\)\.notNull\(\)/);
    assert.match(out, /at: +datetime\('at', \{ mode: 'date' \}\),/);
    assert.match(out, /body: +mediumtext\('body'\)\.notNull\(\)/);
    assert.match(out, /uniqueIndex\('things_owner_id_old_key_unique'\)\.on\(t\.ownerId, t\.key\)/);
    assert.match(out, /index\('things_old_key_idx'\)\.on\(t\.key\)/);
    assert.match(out, /index\('things_owner_id_at_idx'\)\.on\(t\.ownerId, t\.at\)/);
    assert.doesNotMatch(out, /createdAt|deletedAt|timestamp/);
  });
  it('schema: an index name never exceeds the 64 characters MySQL allows', () => {
    const [a, b] = ['a'.repeat(40), 'b'.repeat(40)];
    const name = /uniqueIndex\('([^']+)'\)/.exec(emitSchema(parse(`/** @table(things) @unique(${a}, ${b}) */`, [['', a, 'string'], ['', b, 'string']])))![1];
    assert.equal(name.length, 64);
  });
  it('zod: forms coerce, JSON does not; a pattern may have groups', () => {
    const out = emitZod(parse(T, [['@min(1)', 'count', 'number'], ['', 'on', 'boolean'], ['@pattern(^(a|b)$)', 'kind', 'string'], ['@owner', 'ownerId', 'number']]));
    assert.match(out, /CreateThingSchema = z\.object\(\{\n  count: z\.number\(\)\.min\(1\),\n  on:    z\.boolean\(\)/);
    assert.match(out, /CreateThingFormSchema = z\.object\(\{\n  count: z\.coerce\.number\(\)\.min\(1\),\n  on:    z\.preprocess\(toBoolean/);
    assert.match(out, /\.regex\(\/\^\(a\|b\)\$\/\)/);
    assert.doesNotMatch(out, /ownerId/);
  });
  it('dto: the owner is set on create only; @input decides the rest', () => {
    const out = emitDto(parse(T, [['@owner', 'ownerId', 'number'], ['@immutable', 'kind', 'string'], ['@input(none)', 'secret', 'string'], ['', 'note', 'string | null']]));
    assert.match(out, /CreateThingDto \{\n  ownerId: number;\n  kind: string;\n  note\?: string \| null;\n\}/);
    assert.match(out, /UpdateThingDto \{\n  note\?: string \| null;\n\}/);
  });
  it('fixture: @sample is the default value', () => {
    assert.match(emitFixture(parse(T, [['@sample(9.99)', 'amount', 'Money', 'string']])), /amount: '9\.99',/);
  });
});

describe('generateModule', () => {
  const files = (dir: string) => fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.generated.ts')).sort();

  it('writes once, then reports nothing to do; dryRun writes nothing', () => {
    const dir = moduleWith(T, [['', 'name', 'string']]);
    assert.equal(generateModule(dir, { dryRun: true }).written.length, 5);
    assert.deepEqual(files(dir), []);
    generateModule(dir);
    const again = generateModule(dir);
    assert.deepEqual([again.written, again.removed, again.unchanged], [[], [], 5]);
  });
  it('gives an @internal model no DTO and no Zod schemas', () => {
    const dir = moduleWith('/** @table(things) @internal */', [['', 'name', 'string']]);
    generateModule(dir);
    assert.deepEqual(files(dir), ['infrastructure/schemas/things.generated.ts', 'infrastructure/stores/Thing.generated.ts', 'tests/fixtures/Thing.generated.ts']);
  });
  it('removes what a deleted model left behind, and nothing it did not write', () => {
    const dir = moduleWith(T, [['', 'name', 'string']]);
    generateModule(dir);
    fs.writeFileSync(path.join(dir, 'infrastructure/stores/ThingStore.ts'), '// mine');
    fs.writeFileSync(path.join(dir, 'infrastructure/stores/Other.generated.ts'), '// mine');
    fs.rmSync(path.join(dir, 'domain/models/Thing.ts'));
    const result = generateModule(dir);
    assert.equal(result.removed.length, 5);
    assert.deepEqual(result.foreign, ['infrastructure/stores/Other.generated.ts']);
    assert.deepEqual(files(dir), ['infrastructure/stores/Other.generated.ts']);
    assert.ok(fs.existsSync(path.join(dir, 'infrastructure/stores/ThingStore.ts')));
  });
  it('changes nothing when one of the models is wrong', () => {
    const dir = moduleWith(T, [['', 'name', 'string']]);
    writeModel(dir, '/** @table(others) */', [['@nope', 'name', 'string']], 'Other');
    assert.throws(() => generateModule(dir), /unknown tag @nope/);
    assert.deepEqual(files(dir), []);
  });
});

describe('the generated fake store', async () => {
  const standard = '../../../docs/system/standard-module/modules/bookmark/tests/fixtures/Bookmark.generated';
  const { FakeBookmarkStore, makeBookmark } = await import(standard);
  it('update: undefined leaves a field alone, null clears it, the owner stays', async () => {
    const store = new FakeBookmarkStore();
    store.bookmarks.push(makeBookmark({ id: 1, description: 'x', ownerId: 7, title: undefined }));
    const updated = await store.update(1, { title: undefined, description: null });
    assert.deepEqual([updated.title, updated.description, updated.ownerId], ['sample-title', null, 7]);
  });
});

it('naming: plurals', () => {
  assert.deepEqual(['Page', 'OrderItem', 'Category', 'Quiz', 'Box'].map(pluralCamel), ['pages', 'orderItems', 'categories', 'quizzes', 'boxes']);
});

it('every committed *.generated.ts is up to date', () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  for (const modules of ['src/modules', 'docs/system/standard-module/modules']) {
    for (const name of fs.readdirSync(path.join(root, modules))) {
      const { written, removed } = generateModule(path.join(root, modules, name), { dryRun: true });
      assert.deepEqual([...written, ...removed], [], `run npm run generate (${name})`);
    }
  }
});
