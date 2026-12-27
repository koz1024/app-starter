import type { FieldIR, ModelIR } from '../types';
import { alignedLines, header, inCreate, inUpdate, optionalOnCreate } from './text';

/** `json` is an API body; `form` is a posted HTML form, where every value is a string. */
type Source = 'json' | 'form';

function zodExpr(field: FieldIR, source: Source): string {
  let expr: string;
  switch (field.tsType) {
    case 'string': {
      expr = 'z.string()';
      if (field.min !== undefined) expr += `.min(${field.min})`;
      const max = field.max ?? (field.columnType === 'varchar' ? field.length : undefined);
      if (max !== undefined) expr += `.max(${max})`;
      if (field.pattern !== undefined) expr += `.regex(${new RegExp(field.pattern)})`;
      break;
    }
    case 'number':
      expr = source === 'form' ? 'z.coerce.number()' : 'z.number()';
      if (field.min !== undefined) expr += `.min(${field.min})`;
      if (field.max !== undefined) expr += `.max(${field.max})`;
      break;
    case 'boolean':
      expr = source === 'form' ? 'z.preprocess(toBoolean, z.boolean())' : 'z.boolean()';
      break;
    case 'Date':
      expr = 'z.coerce.date()';
      break;
  }
  return field.nullable ? `${expr}.nullable()` : expr;
}

function schema(name: string, fields: FieldIR[], source: Source, optional: (f: FieldIR) => boolean): string {
  const rows = fields.map((f): [string, string] => [f.name, `${zodExpr(f, source)}${optional(f) ? '.optional()' : ''}`]);
  return `export const ${name} = z.object(${rows.length === 0 ? '{}' : `{\n${alignedLines(rows)}\n}`});`;
}

/** Structural validation for both controllers: `…Schema` for JSON bodies, `…FormSchema` for posted forms. */
export function emitZod(ir: ModelIR): string {
  const create = ir.fields.filter(inCreate);
  const update = ir.fields.filter(inUpdate);
  const needsToBoolean = [...create, ...update].some((f) => f.tsType === 'boolean');
  const all = () => true;
  return `${header(ir)}import { z } from 'zod/v4';
${needsToBoolean ? `import { toBoolean } from '../../../../shared/forms/formParse';\n` : ''}
${schema(`Create${ir.Model}Schema`, create, 'json', optionalOnCreate)}

${schema(`Update${ir.Model}Schema`, update, 'json', all)}

${schema(`Create${ir.Model}FormSchema`, create, 'form', optionalOnCreate)}

${schema(`Update${ir.Model}FormSchema`, update, 'form', all)}
`;
}
