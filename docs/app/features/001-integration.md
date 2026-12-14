# 001. Integrations (LLM and email providers)

**Status:** DONE

Shipped with the kit in 2.1.0. An optional module: remove it as described under **Notes** if your app doesn't call an LLM or send email.

## Today

Checked against the code as of 2026-12-14.

- Module `integration` (`src/modules/integration/`, `IntegrationModule`), registered in `src/AppModule.ts`. One model, `Integration`, table `integrations`.
- `src/shared/crypto/SecretBox` (global `CryptoModule`) seals secrets with AES-256-GCM under `SECRETS_KEY`.
- Exported through `public.ts`: `LlmClient`, `EmailSender`, `IntegrationQuery`, `IntegrationNotConfiguredError`, `ProviderError` and their types. Nothing in the kit calls them yet; they are the seam for your features.
- Nav: "Email provider" and "LLM provider" under **Settings** in `nav.hbs`.

## Story

**As a logged-in user**, I want to connect my own OpenRouter, Resend or Mailgun account with my API key, so that the app's AI and email features run on my account.

**As a developer of a feature**, I want to call `LlmClient.complete` or `EmailSender.send` for an owner, so that I don't deal with vendors, keys or their errors myself.

## Acceptance criteria

1. A logged-in user creates an integration with a name, a type (`OpenRouter` for the `llm` kind; `Resend` or `Mailgun` for `email`), type-specific settings (JSON) and an API key. The key is sealed with `SecretBox` before it is stored, and only a hint (`••••` plus its last four characters) is kept in clear. No response, page or HTMX payload ever contains the key.
2. An owner has at most one integration per kind; a second one is a `400`.
3. The owner updates the name and settings; sending a new `apiKey` re-seals it and changes the hint, leaving it out keeps the old key. The type can't change.
4. Integrations are owner-scoped: another user gets a `404` on every route that takes an id and sees none in lists. An admin sees and edits all (`ownerScope`).
5. `/integrations/llm` and `/integrations/email` show the caller's own integration of that kind, or a "+ Connect" button.
6. "Test connection" (`POST /integrations/:id/test`, `POST /api/integrations/:id/test`) calls the vendor: OpenRouter's key-info endpoint (no completion is spent), an email to the caller for email providers (subject "`<APP_NAME>`: test email"). A vendor failure is a `400` with the vendor's message.
7. The owner deletes it (soft delete).
8. `LlmClient.complete({ ownerId, integrationId?, … })` and `EmailSender.send(…)` use the named integration (checked against the owner, `400` if not theirs), else the owner's integration of that kind, else the platform default (none yet), else throw `IntegrationNotConfiguredError`. Vendor errors surface as `ProviderError` with `retryable`.

## Technical design

**Model** (`Integration`, `@table(integrations)`): `name` (`@search`), `type: IntegrationType` (`@immutable`), `settings: JsonText` (`@text`, parsed per type by `domain/valueObjects/settings/`), `secret` (`@text @input(none)`), `secretHint` (`@input(none)`), `ownerId` (`@owner`). `toJSON()` leaves `secret` out.

**Services:** `IntegrationService` (CRUD, one per kind, sealing); `IntegrationResolver` (picks the integration and decrypts it for a call); `IntegrationTester`; `LlmClient`, `EmailSender`; `PlatformIntegrations` (the seam for platform-wide keys, returns `null`). Gateways in `application/gateways/` (`OpenRouterGateway`, `ResendGateway`, `MailgunGateway`) are plain `fetch` calls.

**Routes:**

| Surface | Route | Role | Purpose |
| --- | --- | --- | --- |
| Web | `GET /integrations/llm`, `/integrations/email` | `authenticated` | the caller's provider of that kind |
| Web | `GET /integrations/llm/new`, `/integrations/email/new` | `authenticated` | connect form |
| Web | `GET /integrations/:id`, `/integrations/:id/edit` | `owner` | detail, edit form |
| Web | `POST /integrations`, `PUT /integrations/:id`, `DELETE /integrations/:id` | `authenticated` / `owner` | create, update, delete |
| Web, API | `POST /integrations/:id/test`, `POST /api/integrations/:id/test` | `owner` | test connection |
| API | `GET/POST /api/integrations`, `GET/PUT/DELETE /api/integrations/:id` | `authenticated` / `owner` | JSON CRUD; `apiKey` in the body on create (required) and update (optional) |

**Config** (`.env.example`): `SECRETS_KEY` (32 random bytes, base64; read on first use, so the app boots without it), `APP_NAME` (OpenRouter's `X-Title` and test-email subjects), `PUBLIC_BASE_URL` (OpenRouter's `HTTP-Referer`), `LLM_TIMEOUT_MS`.

**Tests:** unit tests in `tests/domain/` and `tests/application/` (settings parsing, one-per-kind, sealing, resolver order, gateways with a stubbed `fetch`); `src/shared/crypto/tests/SecretBox.test.ts`; end-to-end `tests/e2e/001-integration.e2e.ts` (`@001`): create, update, the key never in a response and sealed at rest, foreign-owner 404s, both render paths. No test calls a real vendor.

## Code map

| File | Anchor | What it holds | Change |
| --- | --- | --- | --- |
| `src/modules/integration/public.ts` | — | what other modules may import | read |
| `src/modules/integration/application/services/LlmClient.ts` | `complete()` | `complete(input: LlmCompleteInput): Promise<LlmCompleteResult>` | read |
| `src/modules/integration/application/services/EmailSender.ts` | `send()` | `send(input: SendEmailInput): Promise<SendEmailResult>` | read |
| `src/modules/integration/application/services/IntegrationResolver.ts` | `resolve()` | `resolve(ownerId, kind, integrationId?)`: the lookup order of criterion 8 | read |
| `src/shared/crypto/SecretBox.ts` | `seal()`, `open()`, `hint()` | sealing any other secret the same way | read |

**Patterns to copy:** `Integration` and `IntegrationService` for a secret stored sealed next to non-secret settings; `IntegrationQuery.listOptions` for a provider `<select>` in another module.

## Decisions

- **Whose keys?** The owner's own (BYOK), stored in the database, sealed. Platform-wide keys are a seam only (`PlatformIntegrations`).
- **How many per owner?** One per kind, so there is no "default" to choose between.
- **Foreign access?** `404`, the owner-scoped convention, not `403`.

## Notes

- Removing the module: delete `src/modules/integration/`, the `IntegrationModule` lines in `src/AppModule.ts`, the two links under **Settings** in `nav.hbs`, this doc and its index row, and the module's row in `docs/app/architecture.md`. Keep `src/shared/crypto` if another module seals secrets (the `payment` module does).
- A real key is needed only for "Test connection" and for actual calls; set `SECRETS_KEY` before connecting anything.
