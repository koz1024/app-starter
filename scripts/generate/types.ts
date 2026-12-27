export type PrimitiveType = 'string' | 'number' | 'boolean' | 'Date';

/** Which request bodies a field may come from. */
export type InputMode = 'both' | 'create' | 'update' | 'none';

export type ColumnType = 'varchar' | 'text' | 'mediumtext' | 'int' | 'boolean' | 'timestamp' | 'datetime';

export interface FieldIR {
  /** camelCase property name, as declared on the model. */
  name: string;
  /** snake_case column name (derived, or from `@column`). */
  column: string;
  /** The primitive the field resolves to once a value object is unwrapped. */
  tsType: PrimitiveType;
  columnType: ColumnType;
  /** Set when the class field's type differs from the constructor param's (`Slug` vs `string`). */
  valueObject?: string;
  nullable: boolean;
  unique: boolean;
  index: boolean;
  /** `varchar` length. */
  length: number;
  default?: string | number | boolean;
  /** Value `make<Model>()` uses for the field. */
  sample?: string | number | boolean;
  min?: number;
  max?: number;
  pattern?: string;
  owner: boolean;
  input: InputMode;
  search: boolean;
}

export interface ModelIR {
  /** PascalCase class name, e.g. `BlogPost`. */
  Model: string;
  /** camelCase plural, e.g. `blogPosts`. */
  models: string;
  /** MySQL table name, and the name of the exported Drizzle table. */
  table: string;
  timestamps: boolean;
  softDelete: boolean;
  /** Never written from a request: no DTOs and no Zod schemas. */
  internal: boolean;
  /** Composite indexes, as lists of field names. */
  uniques: string[][];
  indexes: string[][];
  ownerField?: string;
  lookupField?: string;
  fields: FieldIR[];
}

/** A file the generator owns: path relative to the module folder, and its whole content. */
export interface GeneratedFile {
  path: string;
  content: string;
}
