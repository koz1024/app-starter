import fs from 'fs';
import ts from 'typescript';
import type { ModelIR } from '../types';
import { camelToPascal } from '../casing';

/** Renders the `private toModel(row: ...)` projection method. */
export function emitToModelMethod(ir: ModelIR): string {
  const fieldLines = ir.fields.map((f) => `      ${f.name}: row.${f.name},`).join('\n');
  const timestampLines = ir.timestamps ? '\n      createdAt: row.createdAt,\n      updatedAt: row.updatedAt,' : '';

  return `private toModel(row: typeof ${ir.table}.$inferSelect): ${ir.Model} {
    return new ${ir.Model}({
      id: row.id,
${fieldLines}${timestampLines}
    });
  }`;
}

/** Renders a `searchBy<Field>` method for the model's first `@search` field. */
export function emitSearchByMethod(ir: ModelIR): string {
  const field = ir.searchFields[0];
  const methodName = `searchBy${camelToPascal(field)}`;
  const ownerArg = ir.ownerField ? ', ownerId?: number' : '';
  const likeClause = `like(${ir.table}.${field}, \`%\${query}%\`)`;
  const where = ir.ownerField
    ? `const where = ownerId === undefined
      ? and(isNull(${ir.table}.deletedAt), ${likeClause})
      : and(isNull(${ir.table}.deletedAt), ${likeClause}, eq(${ir.table}.${ir.ownerField}, ownerId));`
    : `const where = and(isNull(${ir.table}.deletedAt), ${likeClause});`;
  return `async ${methodName}(query: string, limit: number${ownerArg}): Promise<${ir.Model}[]> {
    ${where}
    const rows = await this.db
      .select()
      .from(${ir.table})
      .where(where)
      .orderBy(${ir.table}.createdAt)
      .limit(limit);
    return rows.map((r) => this.toModel(r));
  }`;
}

/**
 * Finds whatever `searchBy*` method already exists on `<Model>Store`, so it
 * can be replaced by name even though its exact name depends on the field
 * it searches (`searchByName` from the template, `searchByTitle` once a
 * model declares a different `@search` field, ...).
 */
export function findExistingSearchMethodName(storePath: string, storeClassName: string): string | null {
  const text = fs.readFileSync(storePath, 'utf8');
  const sourceFile = ts.createSourceFile(storePath, text, ts.ScriptTarget.ES2022, true);

  let found: string | null = null;
  function visit(node: ts.Node): void {
    if (found) return;
    if (ts.isClassDeclaration(node) && node.name?.text === storeClassName) {
      for (const member of node.members) {
        if (ts.isMethodDeclaration(member)) {
          const name = member.name.getText(sourceFile);
          if (name.startsWith('searchBy')) {
            found = name;
            return;
          }
        }
      }
    }
    node.forEachChild(visit);
  }
  visit(sourceFile);
  return found;
}
