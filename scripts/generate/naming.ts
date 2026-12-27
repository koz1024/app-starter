/** Names derived from a model's class name: `BlogPost` -> `blogPost`, `blogPosts`, `blog_posts`. */

const IRREGULAR_PLURALS: Record<string, string> = {
  person: 'people',
  child: 'children',
  man: 'men',
  woman: 'women',
  // The `(s|x|z|ch|sh)$` rule below would turn "quiz" into "quizes".
  quiz: 'quizzes',
};

function pluralize(word: string): string {
  if (IRREGULAR_PLURALS[word]) return IRREGULAR_PLURALS[word];
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/.test(word)) return `${word}es`;
  return `${word}s`;
}

export function lowerFirst(input: string): string {
  return input.charAt(0).toLowerCase() + input.slice(1);
}

export function upperFirst(input: string): string {
  return input.charAt(0).toUpperCase() + input.slice(1);
}

export function camelToSnake(input: string): string {
  return input.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

/** `BlogPost` -> `blogPosts`; only the last word is pluralised. */
export function pluralCamel(className: string): string {
  const words = className.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(' ').map((w) => w.toLowerCase());
  const plural = [...words.slice(0, -1), pluralize(words[words.length - 1])];
  return lowerFirst(plural.map(upperFirst).join(''));
}
