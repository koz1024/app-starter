import ts from 'typescript';

/**
 * Tags are parsed from the raw JSDoc comment text with a plain regex rather
 * than TypeScript's own JSDoc tag AST, so that argument lists like
 * `@derive(title, Slug.create)` come through as a single, predictable
 * `args` array instead of depending on how the compiler happens to split
 * comment text between tags.
 */
export interface ParsedTag {
  name: string;
  args: string[];
  raw: string;
}

const TAG_RE = /@([A-Za-z][A-Za-z0-9-]*)(\(([^)]*)\))?/g;

export function parseTags(commentText: string): ParsedTag[] {
  const tags: ParsedTag[] = [];
  let match: RegExpExecArray | null;
  TAG_RE.lastIndex = 0;
  while ((match = TAG_RE.exec(commentText))) {
    const name = match[1];
    const argsRaw = match[3];
    const args = argsRaw === undefined
      ? []
      : argsRaw.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
    tags.push({ name, args, raw: match[0] });
  }
  return tags;
}

/** First occurrence wins if a tag is (accidentally) repeated. */
export function tagMap(tags: ParsedTag[]): Map<string, ParsedTag> {
  const map = new Map<string, ParsedTag>();
  for (const tag of tags) {
    if (!map.has(tag.name)) map.set(tag.name, tag);
  }
  return map;
}

/**
 * Returns the text of the `/** ... *\/` block comment immediately preceding
 * `node`, or null if there isn't one. Single-line `//` comments are ignored.
 */
export function getLeadingBlockComment(sourceFile: ts.SourceFile, node: ts.Node): string | null {
  const fullText = sourceFile.getFullText();
  const ranges = ts.getLeadingCommentRanges(fullText, node.getFullStart());
  if (!ranges || ranges.length === 0) return null;
  const last = ranges[ranges.length - 1];
  const text = fullText.slice(last.pos, last.end);
  return text.startsWith('/**') ? text : null;
}

export function getTagsFor(sourceFile: ts.SourceFile, node: ts.Node): Map<string, ParsedTag> {
  const comment = getLeadingBlockComment(sourceFile, node);
  return tagMap(comment ? parseTags(comment) : []);
}
