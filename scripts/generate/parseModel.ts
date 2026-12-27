import fs from 'node:fs';
import ts from 'typescript';
import { CLASS_TAGS, FIELD_TAGS, tagsOf, type ParsedTag } from './annotations';
import { camelToSnake, pluralCamel } from './naming';
import type { ColumnType, FieldIR, InputMode, ModelIR, PrimitiveType } from './types';

const PRIMITIVES = new Set<string>(['string', 'number', 'boolean', 'Date']);
const INPUT_MODES = new Set<string>(['both', 'create', 'update', 'none']);

/** Field name -> type text of the constructor's inline `params: { … }`. */
function constructorParams(cls: ts.ClassDeclaration, sourceFile: ts.SourceFile): Map<string, string> {
  const type = cls.members.find(ts.isConstructorDeclaration)?.parameters[0]?.type;
  if (!type || !ts.isTypeLiteralNode(type)) {
    throw new Error(`${cls.name!.text}: the constructor must take one inline object type, e.g. constructor(params: { id: number; … }).`);
  }
  const params = new Map<string, string>();
  for (const member of type.members) {
    if (ts.isPropertySignature(member) && member.type) params.set(member.name.getText(sourceFile), member.type.getText(sourceFile));
  }
  return params;
}

function numberArg(tag: ParsedTag | undefined, label: string): number | undefined {
  if (!tag) return undefined;
  const n = Number(tag.arg);
  if (Number.isNaN(n)) throw new Error(`${label}: @${tag.name}(${tag.arg}) is not a number.`);
  return n;
}

/** Reads a `@default` or `@sample` value as the field's own type, so `@default(0.00)` on a string stays `'0.00'`. */
function literalArg(tag: ParsedTag | undefined, tsType: PrimitiveType, label: string): string | number | boolean | undefined {
  if (!tag) return undefined;
  const raw = tag.arg!;
  switch (tsType) {
    case 'string':
      return raw.replace(/^(['"])(.*)\1$/s, '$2');
    case 'number':
      return numberArg(tag, label);
    case 'boolean':
      if (raw !== 'true' && raw !== 'false') throw new Error(`${label}: @${tag.name}(${raw}) must be true or false.`);
      return raw === 'true';
    case 'Date':
      throw new Error(`${label}: @${tag.name} is not supported on a Date field.`);
  }
}

function columnType(tsType: PrimitiveType, has: (tag: string) => boolean, label: string): ColumnType {
  if ((has('text') || has('mediumtext') || has('length')) && tsType !== 'string') {
    throw new Error(`${label}: @text, @mediumtext and @length are for string fields.`);
  }
  if (has('datetime') && tsType !== 'Date') throw new Error(`${label}: @datetime is for Date fields.`);
  switch (tsType) {
    case 'string':
      return has('mediumtext') ? 'mediumtext' : has('text') ? 'text' : 'varchar';
    case 'number':
      return 'int';
    case 'boolean':
      return 'boolean';
    case 'Date':
      return has('datetime') ? 'datetime' : 'timestamp';
  }
}

function checkPattern(pattern: string | undefined, label: string): void {
  if (pattern === undefined) return;
  try {
    new RegExp(pattern);
  } catch (e) {
    throw new Error(`${label}: @pattern is not a valid regular expression (${(e as Error).message}).`);
  }
}

function parseField(member: ts.PropertyDeclaration, name: string, paramType: string, sourceFile: ts.SourceFile, label: string): FieldIR {
  const declared = member.type!.getText(sourceFile);
  const nullable = /\|\s*null$/.test(paramType);
  const primitive = paramType.replace(/\s*\|\s*null$/, '');
  if (!PRIMITIVES.has(primitive)) {
    throw new Error(`${label}: unsupported type "${paramType}". Use string, number, boolean or Date (optionally "| null"), or a value object over one of them.`);
  }
  if (nullable !== /\|\s*null$/.test(declared)) {
    throw new Error(`${label}: the class field is "${declared}" but the constructor param is "${paramType}"; write "| null" on both or neither.`);
  }
  const tsType = primitive as PrimitiveType;

  const tags = new Map(tagsOf(sourceFile, member, FIELD_TAGS, label).map((t) => [t.name, t]));
  const has = (tag: string) => tags.has(tag);

  let input = (tags.get('input')?.arg ?? 'both') as InputMode;
  if (!INPUT_MODES.has(input)) throw new Error(`${label}: @input(${input}) must be both, create, update or none.`);
  if (has('immutable')) input = 'create';
  if (has('owner') || has('derive')) input = 'none';

  if (has('sample') && (has('default') || nullable)) {
    throw new Error(`${label}: @sample is for required fields; this one already has a fixture value (${nullable ? 'null' : 'its @default'}).`);
  }
  const pattern = tags.get('pattern')?.arg;
  checkPattern(pattern, label);

  return {
    name,
    column: tags.get('column')?.arg ?? camelToSnake(name),
    tsType,
    columnType: columnType(tsType, has, label),
    valueObject: declared === paramType ? undefined : declared.replace(/\s*\|\s*null$/, ''),
    nullable,
    unique: has('unique'),
    index: has('index'),
    length: numberArg(tags.get('length'), label) ?? 255,
    default: literalArg(tags.get('default'), tsType, label),
    sample: literalArg(tags.get('sample'), tsType, label),
    min: numberArg(tags.get('min'), label),
    max: numberArg(tags.get('max'), label),
    pattern,
    owner: has('owner'),
    input,
    search: has('search'),
  };
}

/**
 * Parses `domain/models/<Model>.ts`. Returns null for a model without `@table(…)`: that tag is
 * what puts a model under the generator, and a model without it is written by hand throughout.
 * The rules a model must follow are in docs/system/GENERATOR.md, the tags in ANNOTATIONS.md.
 */
export function parseModelFile(filePath: string): ModelIR | null {
  const sourceFile = ts.createSourceFile(filePath, fs.readFileSync(filePath, 'utf8'), ts.ScriptTarget.ES2022, true);
  const cls = sourceFile.statements.find((s): s is ts.ClassDeclaration => ts.isClassDeclaration(s) && !!s.name);
  if (!cls) return null;
  const Model = cls.name!.text;

  // Looked for in the raw text first, so that a hand-written model may carry any JSDoc it likes.
  const leading = sourceFile.getFullText().slice(cls.getFullStart(), cls.getStart(sourceFile));
  if (!/(^|\s)@table\b/m.test(leading)) return null;

  const classTags = tagsOf(sourceFile, cls, CLASS_TAGS, Model);
  const classTag = (name: string) => classTags.find((t) => t.name === name);
  const table = classTag('table')!.arg!;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) throw new Error(`${Model}: @table(${table}) is not a valid table name.`);
  const timestamps = !classTag('no-timestamps');

  const implicit = new Set(timestamps ? ['id', 'createdAt', 'updatedAt'] : ['id']);
  const params = constructorParams(cls, sourceFile);
  const fields: FieldIR[] = [];
  for (const member of cls.members) {
    if (!ts.isPropertyDeclaration(member) || !member.type || !ts.isIdentifier(member.name)) continue;
    if (member.modifiers?.some((m) => m.kind === ts.SyntaxKind.PrivateKeyword || m.kind === ts.SyntaxKind.StaticKeyword)) continue;
    const name = member.name.text;
    const label = `${Model}.${name}`;
    if (name === 'deletedAt') throw new Error(`${label}: never declare deletedAt; soft delete belongs to the store.`);
    if (implicit.has(name)) continue;
    const paramType = params.get(name);
    if (paramType === undefined) throw new Error(`${label}: no constructor parameter of the same name.`);
    fields.push(parseField(member, name, paramType, sourceFile, label));
  }

  const byName = new Map(fields.map((f) => [f.name, f]));
  const composites = (name: string) =>
    classTags.filter((t) => t.name === name).map((t) => {
      const names = t.arg!.split(',').map((s) => s.trim());
      const unknown = names.find((n) => !byName.has(n));
      if (unknown !== undefined) throw new Error(`${Model}: @${name}(${t.arg}) names "${unknown}", which is not a field.`);
      if (names.length < 2) throw new Error(`${Model}: @${name}(${t.arg}) needs two or more fields; for one, tag the field itself.`);
      return names;
    });

  const lookupField = classTag('lookup')?.arg;
  if (lookupField && !byName.get(lookupField)?.unique) throw new Error(`${Model}: @lookup(${lookupField}) must name a @unique field.`);

  return {
    Model,
    models: pluralCamel(Model),
    table,
    timestamps,
    softDelete: !classTag('no-soft-delete'),
    internal: !!classTag('internal'),
    uniques: composites('unique'),
    indexes: composites('index'),
    ownerField: fields.find((f) => f.owner)?.name,
    lookupField,
    fields,
  };
}
