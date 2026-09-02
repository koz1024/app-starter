import fs from 'fs';
import ts from 'typescript';

export type SpliceKind = 'const' | 'interface' | 'method';

export interface SpliceRequest {
  kind: SpliceKind;
  /** Declaration name (`const` name, `interface` name, or method name). */
  name: string;
  /** For `method`, restricts the search to a class of this name. */
  className?: string;
  /** Replacement source text, including any trailing semicolon. */
  newText: string;
}

export interface SpliceResult {
  applied: string[];
  missing: string[];
}

function findRange(sourceFile: ts.SourceFile, req: SpliceRequest): { start: number; end: number } | null {
  let result: { start: number; end: number } | null = null;

  function visit(node: ts.Node): void {
    if (result) return;

    if (req.kind === 'const' && ts.isVariableStatement(node)) {
      const decl = node.declarationList.declarations[0];
      if (decl && ts.isIdentifier(decl.name) && decl.name.text === req.name) {
        result = { start: node.getStart(sourceFile), end: node.getEnd() };
        return;
      }
    }

    if (req.kind === 'interface' && ts.isInterfaceDeclaration(node) && node.name.text === req.name) {
      result = { start: node.getStart(sourceFile), end: node.getEnd() };
      return;
    }

    if (req.kind === 'method' && ts.isClassDeclaration(node) && (!req.className || node.name?.text === req.className)) {
      for (const member of node.members) {
        if (ts.isMethodDeclaration(member) && member.name.getText(sourceFile) === req.name) {
          result = { start: member.getStart(sourceFile), end: member.getEnd() };
          return;
        }
      }
    }

    node.forEachChild(visit);
  }

  visit(sourceFile);
  return result;
}

/**
 * Replaces one or more named declarations in `filePath` by locating them in
 * the AST (rather than by sentinel comments), so hand-written code around
 * them — including any leading comments — is left untouched. Declarations
 * not found are reported as `missing` rather than causing a failure, so a
 * module that hasn't been fully scaffolded yet doesn't block generation of
 * the parts that do exist.
 */
export function spliceDeclarations(filePath: string, requests: SpliceRequest[]): SpliceResult {
  let text = fs.readFileSync(filePath, 'utf8');
  const applied: string[] = [];
  const missing: string[] = [];

  for (const req of requests) {
    const sourceFile = ts.createSourceFile(filePath, text, ts.ScriptTarget.ES2022, true);
    const range = findRange(sourceFile, req);
    if (!range) {
      missing.push(req.name);
      continue;
    }
    text = text.slice(0, range.start) + req.newText + text.slice(range.end);
    applied.push(req.name);
  }

  if (applied.length > 0) fs.writeFileSync(filePath, text, 'utf8');
  return { applied, missing };
}
