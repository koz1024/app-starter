import type { FieldIR, ModelIR } from '../types';

function literal(value: string | number | boolean): string {
  if (typeof value === 'string') return `'${value.replace(/'/g, "\\'")}'`;
  return String(value);
}

function columnBuilder(field: FieldIR): { builder: string; call: string } {
  switch (field.tsType) {
    case 'string':
      if (field.isText) return { builder: 'text', call: `text('${field.column}')` };
      return { builder: 'varchar', call: `varchar('${field.column}', { length: ${field.length ?? 255} })` };
    case 'number':
      return { builder: 'int', call: `int('${field.column}')` };
    case 'boolean':
      return { builder: 'boolean', call: `boolean('${field.column}')` };
    case 'Date':
      return { builder: 'timestamp', call: `timestamp('${field.column}')` };
  }
}

interface Row {
  key: string;
  builders: string[];
  expr: string;
}

/** Renders the whole `infrastructure/schemas/<table>.ts` file from a `ModelIR`. */
export function emitDrizzleSchema(ir: ModelIR): string {
  const usedBuilders = new Set<string>(['int']); // id always needs int
  const rows: Row[] = [];

  rows.push({ key: 'id', builders: ['int'], expr: `int('id').autoincrement().primaryKey()` });

  for (const field of ir.fields) {
    const { builder, call } = columnBuilder(field);
    usedBuilders.add(builder);
    let expr = call;
    if (!field.nullable) expr += '.notNull()';
    if (field.unique) expr += '.unique()';
    if (field.default !== undefined) expr += `.default(${literal(field.default)})`;
    rows.push({ key: field.name, builders: [builder], expr });
  }

  if (ir.timestamps) {
    usedBuilders.add('timestamp');
    rows.push({ key: 'createdAt', builders: ['timestamp'], expr: `timestamp('created_at').notNull().defaultNow()` });
    rows.push({ key: 'updatedAt', builders: ['timestamp'], expr: `timestamp('updated_at').notNull().defaultNow().onUpdateNow()` });
  }
  if (ir.softDelete) {
    usedBuilders.add('timestamp');
    rows.push({ key: 'deletedAt', builders: ['timestamp'], expr: `timestamp('deleted_at')` });
  }

  const importOrder = ['int', 'varchar', 'boolean', 'text', 'timestamp'];
  const imports = importOrder.filter((b) => usedBuilders.has(b));

  const maxKeyLen = Math.max(...rows.map((r) => r.key.length));
  const rowLines = rows
    .map((r) => `  ${(r.key + ':').padEnd(maxKeyLen + 1)} ${r.expr},`)
    .join('\n');

  return `import { mysqlTable, ${imports.join(', ')} } from 'drizzle-orm/mysql-core';

export const ${ir.table} = mysqlTable('${ir.table}', {
${rowLines}
});

export type ${ir.Model}Row = typeof ${ir.table}.$inferSelect;
export type New${ir.Model}Row = typeof ${ir.table}.$inferInsert;
`;
}
