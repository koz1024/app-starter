import type { FieldIR, ModelIR } from '../types';
import { camelToKebab, camelToPascal } from '../casing';

export const FIXTURE_OWNER_ID = 42;

function updateDtoFields(ir: ModelIR): FieldIR[] {
  return ir.fields.filter((f) => !f.owner && !f.derive && (f.input === 'both' || f.input === 'update'));
}

function ctorFieldDefault(field: FieldIR): string {
  if (field.owner) return 'FIXTURE_OWNER_ID';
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

function ctorParamsTypeBody(ir: ModelIR): string {
  const lines = ['  id: number;', ...ir.fields.map((f) => `  ${f.name}: ${f.tsType};`), '  createdAt: Date;', '  updatedAt: Date;'];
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

  const findByLookup = ir.lookupField
    ? `
  async findBy${camelToPascal(ir.lookupField)}(value: string): Promise<${ir.Model} | null> {
    return this.${ir.models}.find((m) => m.${ir.lookupField}.toString() === value) ?? null;
  }`
    : '';

  const searchField = ir.searchFields[0];
  const searchMethod = searchField
    ? `
  async searchBy${camelToPascal(searchField)}(query: string): Promise<${ir.Model}[]> {
    return this.${ir.models}.filter((m) => m.${searchField}.toString().includes(query));
  }`
    : '';

  const fakeStore = `/** Minimal in-memory fake so ${ir.Model}Service's business rules can be tested without a database. */
export class Fake${ir.Model}Store {
  ${ir.models}: ${ir.Model}[] = [];

  async findAll(): Promise<${ir.Model}[]> {
    return this.${ir.models};
  }

  async findById(id: number): Promise<${ir.Model} | null> {
    return this.${ir.models}.find((m) => m.id === id) ?? null;
  }
${findByLookup}

  async findPaginated(offset: number, limit: number): Promise<{ rows: ${ir.Model}[]; total: number }> {
    return { rows: this.${ir.models}.slice(offset, offset + limit), total: this.${ir.models}.length };
  }
${searchMethod}

  async create(data: {
${createDataFields.map((f) => `    ${f.name}: ${f.tsType};`).join('\n')}
  }): Promise<${ir.Model}> {
    const created = make${ir.Model}({ id: this.${ir.models}.length + 1, ...data });
    this.${ir.models}.push(created);
    return created;
  }

  async update(id: number, data: Partial<{
${updateFields.map((f) => `    ${f.name}: ${f.tsType};`).join('\n')}
  }>): Promise<${ir.Model} | null> {
    const existing = await this.findById(id);
    if (!existing) return null;
    const updated = make${ir.Model}({
      id: existing.id,
${updateFields.map((f) => `      ${f.name}: data.${f.name} ?? ${existingRead(f)},`).join('\n')}
      createdAt: existing.createdAt,
    });
    this.${ir.models} = this.${ir.models}.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number): Promise<void> {
    this.${ir.models} = this.${ir.models}.filter((m) => m.id !== id);
  }
}`;

  return `import { ${ir.Model} } from '../../domain/models/${ir.Model}';

export const FIXTURE_OWNER_ID = ${FIXTURE_OWNER_ID};

${makeFn}

${fakeStore}
`;
}
