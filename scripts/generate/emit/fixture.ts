import type { FieldIR, ModelIR } from '../types';
import { camelToSnake, upperFirst } from '../naming';
import { header, literal, optionalOnCreate, typeText } from './text';

const FIXTURE_DATE = `new Date('2024-01-01T00:00:00Z')`;

function sampleValue(field: FieldIR): string {
  if (field.owner) return 'FIXTURE_OWNER_ID';
  if (field.nullable) return 'null';
  const given = field.sample ?? field.default;
  if (given !== undefined) return literal(given);
  switch (field.tsType) {
    case 'string':
      return literal(`sample-${camelToSnake(field.name).replace(/_/g, '-')}`);
    case 'number':
      return '1';
    case 'boolean':
      return 'false';
    case 'Date':
      return FIXTURE_DATE;
  }
}

/** Reads the constructor param back from a model instance. */
function paramOf(field: FieldIR): string {
  const read = `existing.${field.name}`;
  if (!field.valueObject) return read;
  const method = field.tsType === 'string' ? 'toString()' : 'valueOf()';
  return field.nullable ? `${read} === null ? null : ${read}.${method}` : `${read}.${method}`;
}

/** `tests/fixtures/<Model>.generated.ts`: `make<Model>()` and an in-memory `Fake<Model>Store`. */
export function emitFixture(ir: ModelIR): string {
  const { Model, models } = ir;
  const owner = ir.ownerField;
  const ownerArg = owner ? ', ownerId?: number' : '';
  const passOwner = owner ? ', ownerId' : '';
  const rows = owner ? 'this.owned(ownerId)' : `this.${models}`;
  const line = (indent: string, entries: [string, string][]) => entries.map(([k, v]) => `${indent}${k}: ${v},`).join('\n');
  const stamps = (created: string, updated: string): [string, string][] => (ir.timestamps ? [['createdAt', created], ['updatedAt', updated]] : []);

  const finders = [
    ...(ir.lookupField
      ? [`  async findBy${upperFirst(ir.lookupField)}(value: string${ownerArg}): Promise<${Model} | null> {
    return ${rows}.find((m) => String(m.${ir.lookupField}) === value) ?? null;
  }`]
      : []),
    ...ir.fields.filter((f) => f.search).map((f) => `  async searchBy${upperFirst(f.name)}(query: string, limit: number${ownerArg}): Promise<${Model}[]> {
    return ${rows}.filter((m) => String(m.${f.name} ?? '').toLowerCase().includes(query.toLowerCase())).slice(0, limit);
  }`),
  ];

  return `${header(ir)}import { definedOnly } from '../../../../shared/tests/support/definedOnly';
import { ${Model} } from '../../domain/models/${Model}';
${owner ? '\nexport const FIXTURE_OWNER_ID = 42;\n' : ''}
/** What \`${Model}Store.create\` takes: nullable fields and those with a default may be left out. */
export interface ${Model}Data {
${ir.fields.map((f) => `  ${f.name}${optionalOnCreate(f) ? '?' : ''}: ${typeText(f)};`).join('\n')}
}

export function make${Model}(overrides: Partial<ConstructorParameters<typeof ${Model}>[0]> = {}): ${Model} {
  return new ${Model}({
${line('    ', [['id', '1'], ...ir.fields.map((f): [string, string] => [f.name, sampleValue(f)]), ...stamps(FIXTURE_DATE, FIXTURE_DATE)])}
    ...definedOnly(overrides),
  });
}

/** In-memory stand-in for \`${Model}Store\`. Add the store's own queries in a hand-written subclass. */
export class Fake${Model}Store {
  ${models}: ${Model}[] = [];

  async findAll(${owner ? 'ownerId?: number' : ''}): Promise<${Model}[]> {
    return ${rows};
  }

  async findById(id: number${ownerArg}): Promise<${Model} | null> {
    return ${rows}.find((m) => m.id === id) ?? null;
  }

  async findPaginated(offset: number, limit: number${ownerArg}): Promise<{ rows: ${Model}[]; total: number }> {
    const rows = ${rows};
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }
${finders.map((f) => `\n${f}\n`).join('')}
  async create(data: ${Model}Data): Promise<${Model}> {
    const created = make${Model}({ ...data, id: Math.max(0, ...this.${models}.map((m) => m.id)) + 1 });
    this.${models}.push(created);
    return created;
  }

  /** Like the real store: \`undefined\` leaves a field alone, \`null\` clears it. */
  async update(id: number, data: Partial<${Model}Data>${ownerArg}): Promise<${Model} | null> {
    const existing = await this.findById(id${passOwner});
    if (!existing) return null;
    const updated = new ${Model}({
${line('      ', [['id', 'existing.id'], ...ir.fields.map((f): [string, string] => [f.name, paramOf(f)]), ...stamps('existing.createdAt', 'new Date()')])}
      ...definedOnly(data),
    });
    this.${models} = this.${models}.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async ${ir.softDelete ? 'softDelete' : 'delete'}(id: number${ownerArg}): Promise<void> {
    if (!(await this.findById(id${passOwner}))) return;
    this.${models} = this.${models}.filter((m) => m.id !== id);
  }
${owner ? `
  private owned(ownerId?: number): ${Model}[] {
    return ownerId === undefined ? this.${models} : this.${models}.filter((m) => m.${owner} === ownerId);
  }
` : ''}}
`;
}
