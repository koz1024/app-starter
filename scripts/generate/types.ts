export type PrimitiveType = 'string' | 'number' | 'boolean' | 'Date';

export type InputMode = 'both' | 'create' | 'update' | 'none';

export interface DeriveIR {
  from: string;
  using: string;
}

export interface FieldIR {
  /** camelCase property name, as declared on the domain model. */
  name: string;
  /** snake_case column name (derived, or from @column). */
  column: string;
  /** The primitive type the field resolves to once value-object wrapping is unwrapped. */
  tsType: PrimitiveType;
  /** Set when the model field's declared type differs from its constructor param type (e.g. `Slug` vs `string`). */
  valueObject?: string;
  /** Set when the field's constructor param type is `T | null` — column omits `.notNull()`, and the Zod/DTO/fixture shapes become `T | null`. */
  nullable: boolean;
  unique: boolean;
  /** `text` column instead of `varchar`. `string` fields only. */
  isText: boolean;
  /** `varchar(length)`. Defaults to 255 when the field is a non-text string. */
  length?: number;
  default?: string | number | boolean;
  column_overridden?: boolean;
  min?: number;
  max?: number;
  pattern?: string;
  owner: boolean;
  derive?: DeriveIR;
  input: InputMode;
  search: boolean;
  references?: string;
}

export interface ModelIR {
  /** PascalCase singular, e.g. `Page`. */
  Model: string;
  /** camelCase singular, e.g. `page`. */
  model: string;
  /** camelCase plural, e.g. `pages`. */
  models: string;
  /** Title Case singular, e.g. `Page`. */
  Title: string;
  /** Title Case plural, e.g. `Pages`. */
  TitlePlural: string;
  /** kebab-case plural route segment, e.g. `pages`. */
  routePrefix: string;
  /** snake_case plural MySQL table name. */
  table: string;
  timestamps: boolean;
  softDelete: boolean;
  ownerField?: string;
  lookupField?: string;
  searchFields: string[];
  fields: FieldIR[];
  /** Absolute path to the model file this IR was parsed from. */
  filePath: string;
}
