export const INTEGRATION_KINDS = ['llm', 'email'] as const;
export type IntegrationKind = (typeof INTEGRATION_KINDS)[number];

/** Title-cased, for page headers and nav labels ("LLM provider" / "Email provider"). */
export const INTEGRATION_KIND_LABELS: Record<IntegrationKind, string> = {
  llm: 'LLM',
  email: 'Email',
};
