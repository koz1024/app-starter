import type { FieldIR, ModelIR } from '../types';
import { camelToKebab, camelToPascal } from '../casing';

export const FIXTURE_OWNER_ID = 42;

function updateDtoFields(ir: ModelIR): FieldIR[] {
  return ir.fields.filter((f) => !f.owner && !f.derive && (f.input === 'both' || f.input === 'update'));
}

function ctorFieldDefault(field: FieldIR): string {
  if (field.owner) return 'FIXTURE_OWNER_ID';
  if (field.nullable) return 'null';
  if (field.default !== undefined) {
    if (typeof field.default === 'string') return `'${field.default}'`;
    if (typeof field.default === 'number') return String(field.default);
    if (typeof field.default === 'boolean') return String(field.default);
  }
  switch (field.tsType) {
    case 'string':
      return `'sample-${camelToKebab(field.name)}'`;
    case 'number':
      return '1';
    case 'boolean':
      return String(field.default ?? false);
    case 'Date':
      return `new Date('2024-01-01T00:00:00Z')`;
  }
}

function fieldTypeText(field: FieldIR): string {
  return field.nullable ? `${field.tsType} | null` : field.tsType;
}

function ctorParamsTypeBody(ir: ModelIR): string {
  const lines = ['  id: number;', ...ir.fields.map((f) => `  ${f.name}: ${fieldTypeText(f)};`), '  createdAt: Date;', '  updatedAt: Date;'];
  return lines.join('\n');
}

function existingRead(field: FieldIR): string {
  return field.valueObject ? `existing.${field.name}.toString()` : `existing.${field.name}`;
}

/** Renders the whole `tests/fixtures/<Model>.generated.ts` file. */
export function emitFixtures(ir: ModelIR): string {
  const makeFn = `export function make${ir.Model}(overrides: Partial<{
${ctorParamsTypeBody(ir)}
}> = {}): ${ir.Model} {
  return new ${ir.Model}({
    id: 1,
${ir.fields.map((f) => `    ${f.name}: ${ctorFieldDefault(f)},`).join('\n')}
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}`;

  const createDataFields = ir.fields; // the store receives the fully-derived row, including @derive/@owner fields
  const updateFields = updateDtoFields(ir);

  const searchField = ir.searchFields[0];
  const ownerArg = ir.ownerField ? ', ownerId?: number' : '';
  const ownedFilter = ir.ownerField
    ? `ownerId === undefined ? this.${ir.models} : this.${ir.models}.filter((m) => m.${ir.ownerField} === ownerId)`
    : `this.${ir.models}`;

  const findByLookup = ir.lookupField
    ? `
  async findBy${camelToPascal(ir.lookupField)}(value: string${ownerArg}): Promise<${ir.Model} | null> {
    return (${ownedFilter}).find((m) => m.${ir.lookupField}.toString() === value) ?? null;
  }`
    : '';
  const searchMethod = searchField
    ? `
  async searchBy${camelToPascal(searchField)}(query: string, _limit?: number${ownerArg}): Promise<${ir.Model}[]> {
    return (${ownedFilter}).filter((m) => m.${searchField}?.toString().includes(query) ?? false);
  }`
    : '';

  const fakeStore = `/** Minimal in-memory fake so ${ir.Model}Service's business rules can be tested without a database. */
export class Fake${ir.Model}Store {
  ${ir.models}: ${ir.Model}[] = [];

  async findAll(${ir.ownerField ? 'ownerId?: number' : ''}): Promise<${ir.Model}[]> {
    return ${ownedFilter};
  }

  async findById(id: number${ownerArg}): Promise<${ir.Model} | null> {
    return (${ownedFilter}).find((m) => m.id === id) ?? null;
  }
${findByLookup}

  async findPaginated(offset: number, limit: number${ownerArg}): Promise<{ rows: ${ir.Model}[]; total: number }> {
    const rows = ${ownedFilter};
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }
${searchMethod}

  async create(data: {
${createDataFields.map((f) => `    ${f.name}: ${fieldTypeText(f)};`).join('\n')}
  }): Promise<${ir.Model}> {
    const created = make${ir.Model}({ id: this.${ir.models}.length + 1, ...data });
    this.${ir.models}.push(created);
    return created;
  }

  async update(id: number, data: Partial<{
${updateFields.map((f) => `    ${f.name}: ${fieldTypeText(f)};`).join('\n')}
  }>${ownerArg}): Promise<${ir.Model} | null> {
    const existing = await this.findById(id${ir.ownerField ? ', ownerId' : ''});
    if (!existing) return null;
    const updated = make${ir.Model}({
      id: existing.id,
${updateFields.map((f) => `      ${f.name}: data.${f.name} ?? ${existingRead(f)},`).join('\n')}
      createdAt: existing.createdAt,
    });
    this.${ir.models} = this.${ir.models}.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number${ownerArg}): Promise<void> {
    const existing = await this.findById(id${ir.ownerField ? ', ownerId' : ''});
    if (!existing) return;
    this.${ir.models} = this.${ir.models}.filter((m) => m.id !== id);
  }
}`;

  return `import { ${ir.Model} } from '../../domain/models/${ir.Model}';

export const FIXTURE_OWNER_ID = ${FIXTURE_OWNER_ID};

${makeFn}

${fakeStore}
`;
}
