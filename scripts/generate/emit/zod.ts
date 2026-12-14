import type { FieldIR, ModelIR } from '../types';

export type ControllerKind = 'api' | 'web';

/**
 * A Web controller's `Update<Model>Schema` needs this preprocessor for
 * every boolean field (see `zodExpr`), but it isn't part of any spliced
 * declaration — it has to exist as a standalone function in the file.
 * Callers insert it once, ahead of the schema consts, if the model has any
 * boolean field and the file doesn't already define one by hand.
 */
export const TO_BOOLEAN_HELPER = `function toBoolean(v: unknown): boolean {
  // Checkboxes only submit a value when checked; the templates also send a
  // hidden \`false\` fallback so unchecking one is distinguishable from the
  // field being entirely absent. Duplicate \`name\`s are parsed as an array by
  // express.urlencoded — the last one submitted (the checkbox, if checked)
  // wins.
  const val = Array.isArray(v) ? v[v.length - 1] : v;
  return val === 'on' || val === 'true' || val === true;
}`;

function zodExpr(field: FieldIR, kind: ControllerKind): string {
  let expr: string;
  switch (field.tsType) {
    case 'string': {
      expr = 'z.string()';
      if (field.min !== undefined) expr += `.min(${field.min})`;
      const effectiveMax = field.max ?? (field.isText ? undefined : (field.length ?? 255));
      if (effectiveMax !== undefined) expr += `.max(${effectiveMax})`;
      if (field.pattern !== undefined) expr += `.regex(/${field.pattern}/)`;
      break;
    }
    case 'number': {
      expr = kind === 'web' ? 'z.coerce.number()' : 'z.number()';
      if (field.min !== undefined) expr += `.min(${field.min})`;
      if (field.max !== undefined) expr += `.max(${field.max})`;
      break;
    }
    case 'boolean': {
      expr = kind === 'web' ? 'z.preprocess(toBoolean, z.boolean())' : 'z.boolean()';
      break;
    }
    case 'Date': {
      expr = 'z.coerce.date()';
      break;
    }
  }
  if (field.nullable) expr += '.nullable()';
  return expr;
}

function includedIn(field: FieldIR, mode: 'create' | 'update'): boolean {
  return field.input === 'both' || field.input === mode;
}

function buildObjectLiteral(fields: FieldIR[], kind: ControllerKind, allOptional: boolean): string {
  if (fields.length === 0) return '{}';
  const maxNameLen = Math.max(...fields.map((f) => f.name.length));
  const lines = fields.map((f) => {
    let expr = zodExpr(f, kind);
    if (allOptional || f.default !== undefined || f.nullable) expr += '.optional()';
    return `  ${(f.name + ':').padEnd(maxNameLen + 1)} ${expr},`;
  });
  return `{\n${lines.join('\n')}\n}`;
}

/**
 * Renders the `Create<Model>Schema` / `Update<Model>Schema` const
 * declarations for one controller kind. Fields tagged `@owner` or
 * `@derive` are never submitted by the client, so they're excluded from
 * both.
 */
export function emitZodSchemas(ir: ModelIR, kind: ControllerKind): { createDecl: string; updateDecl: string } {
  const createFields = ir.fields.filter((f) => includedIn(f, 'create'));
  const updateFields = ir.fields.filter((f) => includedIn(f, 'update'));

  const createDecl = `const Create${ir.Model}Schema = z.object(${buildObjectLiteral(createFields, kind, false)});`;
  const updateDecl = `const Update${ir.Model}Schema = z.object(${buildObjectLiteral(updateFields, kind, true)});`;

  return { createDecl, updateDecl };
}
