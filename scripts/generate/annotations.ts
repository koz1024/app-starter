import ts from 'typescript';

export interface ParsedTag {
  name: string;
  /** Raw text between the parentheses; undefined when the tag has none. */
  arg?: string;
}

type ArgRule = 'none' | 'required';

/** The whole vocabulary. Anything else in a model's JSDoc is an error, so a typo can't be ignored silently. */
export const FIELD_TAGS: Record<string, ArgRule> = {
  unique: 'none',
  index: 'none',
  length: 'required',
  text: 'none',
  mediumtext: 'none',
  datetime: 'none',
  default: 'required',
  sample: 'required',
  column: 'required',
  min: 'required',
  max: 'required',
  pattern: 'required',
  owner: 'none',
  derive: 'required',
  input: 'required',
  immutable: 'none',
  search: 'none',
  references: 'required',
};

export const CLASS_TAGS: Record<string, ArgRule> = {
  table: 'required',
  internal: 'none',
  unique: 'required',
  index: 'required',
  lookup: 'required',
  'no-timestamps': 'none',
  'no-soft-delete': 'none',
};

/** Ordinary JSDoc tags that may sit next to ours. */
const IGNORED_TAGS = new Set(['see', 'deprecated', 'example', 'remarks']);

/** End index of the argument list that opens at `open`; brackets nest, `\)` and `[)]` don't close it. */
function closingParen(text: string, open: number): number {
  let depth = 0;
  let inClass = false;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') i++;
    else if (inClass) inClass = c !== ']';
    else if (c === '[') inClass = true;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

export function parseTags(comment: string): ParsedTag[] {
  const text = comment.replace(/^\/\*\*/, '').replace(/\*\/$/, '').replace(/^[ \t]*\*[ \t]?/gm, '');
  const tags: ParsedTag[] = [];
  // Only at the start or after whitespace: `{@link X}` and `a@b.com` are not tags.
  const re = /(?<=^|\s)@([A-Za-z][A-Za-z0-9-]*)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const name = match[1];
    if (text[re.lastIndex] !== '(') {
      tags.push({ name });
      continue;
    }
    const end = closingParen(text, re.lastIndex);
    if (end === -1) throw new Error(`@${name}( has no closing parenthesis.`);
    tags.push({ name, arg: text.slice(re.lastIndex + 1, end).trim() });
    re.lastIndex = end + 1;
  }
  return tags;
}

/** The last JSDoc block before `node` (line comments in between are fine), or null. */
function leadingJsDoc(sourceFile: ts.SourceFile, node: ts.Node): string | null {
  const text = sourceFile.getFullText();
  const blocks = (ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [])
    .map((r) => text.slice(r.pos, r.end))
    .filter((c) => c.startsWith('/**'));
  return blocks.at(-1) ?? null;
}

/** Reads and checks the tags above `node`. `label` names the class or field in error messages. */
export function tagsOf(sourceFile: ts.SourceFile, node: ts.Node, known: Record<string, ArgRule>, label: string): ParsedTag[] {
  const comment = leadingJsDoc(sourceFile, node);
  if (!comment) return [];
  let tags: ParsedTag[];
  try {
    tags = parseTags(comment);
  } catch (e) {
    throw new Error(`${label}: ${(e as Error).message}`);
  }
  return tags.filter((tag) => {
    if (IGNORED_TAGS.has(tag.name)) return false;
    const rule = known[tag.name];
    if (!rule) throw new Error(`${label}: unknown tag @${tag.name}. Known tags: ${Object.keys(known).map((t) => `@${t}`).join(' ')}`);
    if (rule === 'required' && !tag.arg) throw new Error(`${label}: @${tag.name} needs its argument in parentheses, e.g. @${tag.name}(…).`);
    if (rule === 'none' && tag.arg !== undefined) throw new Error(`${label}: @${tag.name} takes no argument.`);
    return true;
  });
}
