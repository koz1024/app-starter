export function camelToSnake(input: string): string {
  return input.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

export function camelToKebab(input: string): string {
  return camelToSnake(input).replace(/_/g, '-');
}

export function camelToPascal(input: string): string {
  return input.length === 0 ? input : input.charAt(0).toUpperCase() + input.slice(1);
}
