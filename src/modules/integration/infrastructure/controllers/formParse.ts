export function domainErrorToFields(error: unknown): Record<string, string[]> {
  const message = error instanceof Error ? error.message : 'Invalid input';
  return { form: [message] };
}
