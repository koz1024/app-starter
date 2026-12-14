import fs from 'fs';
import ts from 'typescript';
import { deriveNames } from '../scaffold/naming';
import { getTagsFor, ParsedTag } from './annotations';
import type { FieldIR, InputMode, ModelIR, PrimitiveType } from './types';
import { camelToSnake } from './casing';

const IMPLICIT_FIELDS = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt']);
const PRIMITIVE_TYPES = new Set<PrimitiveType>(['string', 'number', 'boolean', 'Date']);

function findModelClass(sourceFile: ts.SourceFile): ts.ClassDeclaration {
  let found: ts.ClassDeclaration | undefined;
  sourceFile.forEachChild((node) => {
    if (!found && ts.isClassDeclaration(node) && node.name) found = node;
  });
  if (!found) throw new Error(`No exported class found in ${sourceFile.fileName}`);
  return found;
}

interface CtorParam {
  typeText: string;
  optional: boolean;
}

function readConstructorParamsShape(cls: ts.ClassDeclaration, sourceFile: ts.SourceFile): Map<string, CtorParam> {
  const className = cls.name?.text ?? '<anonymous>';
  const ctor = cls.members.find(ts.isConstructorDeclaration);
  if (!ctor || ctor.parameters.length === 0) {
    throw new Error(`Model "${className}" has no constructor(params: { ... }) to read field types from.`);
  }
  const param = ctor.parameters[0];
  if (!param.type || !ts.isTypeLiteralNode(param.type)) {
    throw new Error(
      `Model "${className}"'s constructor parameter must be an inline object type, e.g. constructor(params: { id: number; ... }).`,
    );
  }

  const shape = new Map<string, CtorParam>();
  for (const member of param.type.members) {
    if (!ts.isPropertySignature(member) || !member.type || !member.name) continue;
    const name = member.name.getText(sourceFile);
    shape.set(name, { typeText: member.type.getText(sourceFile), optional: !!member.questionToken });
  }
  return shape;
}

function parseDefaultValue(raw: string | undefined): string | number | boolean | undefined {
  if (raw === undefined) return undefined;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw.trim() !== '' && !Number.isNaN(Number(raw))) return Number(raw);
  return raw.replace(/^['"]/, '').replace(/['"]$/, '');
}

function numberArg(tag: ParsedTag | undefined): number | undefined {
  if (!tag || tag.args.length === 0) return undefined;
  const n = Number(tag.args[0]);
  return Number.isNaN(n) ? undefined : n;
}

/**
 * Parses a `domain/models/<Model>.ts` file into a `ModelIR`. The model's
 * constructor `params` object type is the source of truth for each field's
 * primitive type; JSDoc tags directly above class fields and the class
 * itself supply everything a plain TS type can't express (uniqueness,
 * column overrides, derived/owner fields, ...). See ANNOTATIONS.md.
 */
export function parseModelFile(filePath: string): ModelIR {
  const text = fs.readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(filePath, text, ts.ScriptTarget.ES2022, true);
  const cls = findModelClass(sourceFile);
  const className = cls.name!.text;

  const classTags = getTagsFor(sourceFile, cls);
  const names = deriveNames(className);
  const table = classTags.get('table')?.args[0] ?? names.table;
  const timestamps = !classTags.has('no-timestamps');
  const softDelete = !classTags.has('no-soft-delete');
  const lookupField = classTags.get('lookup')?.args[0];

  const ctorShape = readConstructorParamsShape(cls, sourceFile);

  const fields: FieldIR[] = [];
  let ownerField: string | undefined;
  const searchFields: string[] = [];

  for (const member of cls.members) {
    if (!ts.isPropertyDeclaration(member) || !member.name || !member.type) continue;
    if (!ts.isIdentifier(member.name)) continue;
    const fieldName = member.name.text;
    if (IMPLICIT_FIELDS.has(fieldName)) continue;

    const isPrivate = (member.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.PrivateKeyword);
    const isStatic = (member.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.StaticKeyword);
    if (isPrivate || isStatic) continue;

    const declaredType = member.type.getText(sourceFile);
    const ctorEntry = ctorShape.get(fieldName);
    if (!ctorEntry) {
      throw new Error(
        `Field "${fieldName}" on "${className}" has no matching constructor parameter of the same name. ` +
        `Every non-implicit field must appear in the constructor's params object.`,
      );
    }

    let valueObject: string | undefined;
    let primitiveType = declaredType;
    if (declaredType !== ctorEntry.typeText) {
      valueObject = declaredType;
      primitiveType = ctorEntry.typeText;
    }

    let nullable = false;
    const nullableMatch = /^(.*\S)\s*\|\s*null$/.exec(primitiveType);
    if (nullableMatch) {
      nullable = true;
      primitiveType = nullableMatch[1];
    }

    if (!PRIMITIVE_TYPES.has(primitiveType as PrimitiveType)) {
      throw new Error(
        `Field "${fieldName}" on "${className}" resolves to unsupported type "${primitiveType}". ` +
        `Supported primitive types: string, number, boolean, Date (optionally "| null").`,
      );
    }

    const tags = getTagsFor(sourceFile, member);

    const owner = tags.has('owner');
    if (owner) ownerField = fieldName;

    const search = tags.has('search');
    if (search) searchFields.push(fieldName);

    const deriveTag = tags.get('derive');
    const derive = deriveTag && deriveTag.args.length >= 2
      ? { from: deriveTag.args[0], using: deriveTag.args[1] }
      : undefined;

    let input: InputMode = (tags.get('input')?.args[0] as InputMode | undefined) ?? 'both';
    if (tags.has('immutable')) input = 'create';
    if (owner || derive) input = 'none';

    fields.push({
      name: fieldName,
      column: tags.get('column')?.args[0] ?? camelToSnake(fieldName),
      tsType: primitiveType as PrimitiveType,
      valueObject,
      nullable,
      unique: tags.has('unique'),
      isText: tags.has('text'),
      length: numberArg(tags.get('length')),
      default: parseDefaultValue(tags.get('default')?.args[0]),
      min: numberArg(tags.get('min')),
      max: numberArg(tags.get('max')),
      pattern: tags.get('pattern')?.args[0],
      owner,
      derive,
      input,
      search,
      references: tags.get('references')?.args[0],
    });
  }

  if (lookupField && !fields.some((f) => f.name === lookupField && f.unique)) {
    throw new Error(`@lookup(${lookupField}) on "${className}" must name a field tagged @unique.`);
  }

  return {
    Model: names.Model,
    model: names.model,
    models: names.models,
    Title: names.Title,
    TitlePlural: names.TitlePlural,
    routePrefix: names.routePrefix,
    table,
    timestamps,
    softDelete,
    ownerField,
    lookupField,
    searchFields,
    fields,
    filePath,
  };
}
