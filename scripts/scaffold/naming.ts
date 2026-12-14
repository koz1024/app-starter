/**
 * Derives every naming convention a scaffolded module needs (folder name,
 * class name, table name, route prefix, ...) from a single input word, so
 * `scaffold module blogPost` / `blog-post` / `blog_post` all produce the
 * same output.
 */

const IRREGULAR_PLURALS: Record<string, string> = {
  person: 'people',
  child: 'children',
  man: 'men',
  woman: 'women',
  // The general `(s|x|z|ch|sh)$` rule below would otherwise turn "quiz"
  // into "quizes" (single z) instead of "quizzes".
  quiz: 'quizzes',
};

export function pluralize(word: string): string {
  const lower = word.toLowerCase();
  if (IRREGULAR_PLURALS[lower]) return IRREGULAR_PLURALS[lower];

  if (/[^aeiou]y$/i.test(word)) return word.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh)$/i.test(word)) return word + 'es';
  return word + 's';
}

/** Splits `product`, `blogPost`, `blog-post`, `blog_post` into `['blog', 'post']`. */
function splitWords(input: string): string[] {
  return input
    .replace(/[-_\s]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

function toPascalCase(words: string[]): string {
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
}

function toCamelCase(words: string[]): string {
  const pascal = toPascalCase(words);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

function toKebabCase(words: string[]): string {
  return words.join('-');
}

function toSnakeCase(words: string[]): string {
  return words.join('_');
}

function toTitleCase(words: string[]): string {
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export interface ModuleNames {
  /** PascalCase singular, e.g. `Product` / `BlogPost` */
  Model: string;
  /** camelCase singular, e.g. `product` / `blogPost` */
  model: string;
  /** camelCase plural, e.g. `products` / `blogPosts` */
  models: string;
  /** snake_case plural table name, e.g. `products` / `blog_posts` */
  table: string;
  /** camelCase singular folder name under src/modules, e.g. `product` / `blogPost` */
  moduleDir: string;
  /** PascalCase Nest module class name, e.g. `ProductModule` */
  ModuleClass: string;
  /** kebab-case plural route segment, e.g. `products` / `blog-posts` */
  routePrefix: string;
  /** Title Case singular, e.g. `Product` / `Blog Post` */
  Title: string;
  /** Title Case plural, e.g. `Products` / `Blog Posts` */
  TitlePlural: string;
}

export function deriveNames(input: string): ModuleNames {
  const words = splitWords(input);
  if (words.length === 0) {
    throw new Error(`Could not derive a module name from "${input}"`);
  }

  const pluralWords = [...words.slice(0, -1), pluralize(words[words.length - 1])];

  const Model = toPascalCase(words);
  const model = toCamelCase(words);
  const models = toCamelCase(pluralWords);
  const table = toSnakeCase(pluralWords);
  const moduleDir = model;
  const ModuleClass = `${Model}Module`;
  const routePrefix = toKebabCase(pluralWords);
  const Title = toTitleCase(words);
  const TitlePlural = toTitleCase(pluralWords);

  return { Model, model, models, table, moduleDir, ModuleClass, routePrefix, Title, TitlePlural };
}

/**
 * Same derivation as `deriveNames`, but for a model that lives inside an
 * *existing* module folder rather than one named after it — e.g. a second
 * model `Comment` added to the `cms` module still derives `Comment` /
 * `comments` / `CommentApiController` from its own name, but its files
 * belong under `src/modules/cms/` and its Nest module class is `CmsModule`,
 * not `CommentModule`.
 */
export function deriveModelNamesForModule(modelClassName: string, moduleDir: string): ModuleNames {
  const modelNames = deriveNames(modelClassName);
  const folderNames = deriveNames(moduleDir);
  return { ...modelNames, moduleDir, ModuleClass: folderNames.ModuleClass };
}

const RESERVED_NAMES = new Set(['auth', 'cms', 'shared']);

export function assertValidModuleInput(input: string): void {
  if (!input || !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(input)) {
    throw new Error(
      `Invalid module name "${input}". Use a single word or camelCase/kebab-case/snake_case identifier, e.g. "product" or "blogPost".`,
    );
  }
  const names = deriveNames(input);
  if (RESERVED_NAMES.has(names.moduleDir.toLowerCase())) {
    throw new Error(`"${names.moduleDir}" is a reserved module name (${[...RESERVED_NAMES].join(', ')}).`);
  }
}
