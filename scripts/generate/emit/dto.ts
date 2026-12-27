import type { FieldIR, ModelIR } from '../types';
import { header, inCreate, inUpdate, optionalOnCreate, typeText } from './text';

function body(fields: FieldIR[], optional: (f: FieldIR) => boolean): string {
  return fields.length === 0 ? '{}' : `{\n${fields.map((f) => `  ${f.name}${optional(f) ? '?' : ''}: ${typeText(f)};`).join('\n')}\n}`;
}

/** What the service takes. The owner is in the create DTO (from `user.sub`, never from the request). */
export function emitDto(ir: ModelIR): string {
  return `${header(ir)}
export interface Create${ir.Model}Dto ${body(ir.fields.filter((f) => f.owner || inCreate(f)), (f) => !f.owner && optionalOnCreate(f))}

export interface Update${ir.Model}Dto ${body(ir.fields.filter(inUpdate), () => true)}
`;
}
