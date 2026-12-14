import type { FieldIR, ModelIR } from '../types';

function tsTypeText(field: FieldIR): string {
  return field.nullable ? `${field.tsType} | null` : field.tsType;
}

function createDtoFields(ir: ModelIR): FieldIR[] {
  return ir.fields.filter((f) => f.owner || (!f.derive && (f.input === 'both' || f.input === 'create')));
}

function updateDtoFields(ir: ModelIR): FieldIR[] {
  return ir.fields.filter((f) => !f.owner && !f.derive && (f.input === 'both' || f.input === 'update'));
}

function buildInterfaceBody(fields: FieldIR[], optionalFn: (f: FieldIR) => boolean): string {
  if (fields.length === 0) return '';
  return fields.map((f) => `  ${f.name}${optionalFn(f) ? '?' : ''}: ${tsTypeText(f)};`).join('\n');
}

/**
 * Renders the `Create<Model>Dto` / `Update<Model>Dto` interfaces. The
 * `@owner` field is included in the create DTO (the service receives it
 * from `user.sub`, not the request body) but never in the update DTO.
 * `@derive`d fields never appear in either.
 */
export function emitDtoInterfaces(ir: ModelIR): { createDecl: string; updateDecl: string } {
  const createFields = createDtoFields(ir);
  const updateFields = updateDtoFields(ir);

  const createDecl = `export interface Create${ir.Model}Dto {\n${buildInterfaceBody(createFields, (f) => !f.owner && (f.default !== undefined || f.nullable))}\n}`;
  const updateDecl = `export interface Update${ir.Model}Dto {\n${buildInterfaceBody(updateFields, () => true)}\n}`;

  return { createDecl, updateDecl };
}
