import type { ModelIR } from '../types';
import { header } from './text';

/** The row -> model mapping the store uses. */
export function emitMapper(ir: ModelIR): string {
  const names = ['id', ...ir.fields.map((f) => f.name), ...(ir.timestamps ? ['createdAt', 'updatedAt'] : [])];
  return `${header(ir)}import type { ${ir.Model}Row } from '../schemas/${ir.table}.generated';
import { ${ir.Model} } from '../../domain/models/${ir.Model}';

export function to${ir.Model}(row: ${ir.Model}Row): ${ir.Model} {
  return new ${ir.Model}({
${names.map((n) => `    ${n}: row.${n},`).join('\n')}
  });
}
`;
}
