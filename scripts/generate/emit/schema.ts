import { createHash } from 'node:crypto';
import type { FieldIR, ModelIR } from '../types';
import { alignedLines, header, literal } from './text';

const IMPORT_ORDER = ['mysqlTable', 'int', 'varchar', 'boolean', 'text', 'mediumtext', 'timestamp', 'datetime', 'index', 'uniqueIndex'];

function column(field: FieldIR): string {
  const options = field.columnType === 'varchar' ? `, { length: ${field.length} }` : field.columnType === 'datetime' ? `, { mode: 'date' }` : '';
  let expr = `${field.columnType}('${field.column}'${options})`;
  if (!field.nullable) expr += '.notNull()';
  if (field.unique) expr += '.unique()';
  if (field.default !== undefined) expr += `.default(${literal(field.default)})`;
  return expr;
}

/** MySQL identifiers are at most 64 characters; a longer name is cut and made unique with a hash. */
function indexName(ir: ModelIR, columns: string[], suffix: string): string {
  const name = `${ir.table}_${columns.join('_')}_${suffix}`;
  return name.length <= 64 ? name : `${name.slice(0, 55)}_${createHash('sha1').update(name).digest('hex').slice(0, 8)}`;
}

export function emitSchema(ir: ModelIR): string {
  const columnOf = new Map(ir.fields.map((f) => [f.name, f.column]));
  const used = new Set<string>(['mysqlTable', 'int', ...ir.fields.map((f) => f.columnType)]);

  const rows: [string, string][] = [['id', `int('id').autoincrement().primaryKey()`], ...ir.fields.map((f): [string, string] => [f.name, column(f)])];
  if (ir.timestamps) {
    rows.push(['createdAt', `timestamp('created_at').notNull().defaultNow()`], ['updatedAt', `timestamp('updated_at').notNull().defaultNow().onUpdateNow()`]);
  }
  if (ir.softDelete) rows.push(['deletedAt', `timestamp('deleted_at')`]);
  if (ir.timestamps || ir.softDelete) used.add('timestamp');

  const indexLine = (builder: string, suffix: string) => (fields: string[]) => {
    used.add(builder);
    return `  ${builder}('${indexName(ir, fields.map((f) => columnOf.get(f)!), suffix)}').on(${fields.map((f) => `t.${f}`).join(', ')}),`;
  };
  const indexes = [
    ...ir.uniques.map(indexLine('uniqueIndex', 'unique')),
    ...[...ir.fields.filter((f) => f.index).map((f) => [f.name]), ...ir.indexes].map(indexLine('index', 'idx')),
  ];
  const extra = indexes.length > 0 ? `, (t) => [\n${indexes.join('\n')}\n]` : '';

  return `${header(ir)}import { ${IMPORT_ORDER.filter((b) => used.has(b)).join(', ')} } from 'drizzle-orm/mysql-core';

export const ${ir.table} = mysqlTable('${ir.table}', {
${alignedLines(rows)}
}${extra});

export type ${ir.Model}Row = typeof ${ir.table}.$inferSelect;
export type New${ir.Model}Row = typeof ${ir.table}.$inferInsert;
`;
}
