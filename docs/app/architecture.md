# Module architecture

This app's modules, who may depend on whom, its events and its cross-boundary ports. The rules themselves (public surface, events, ports, `check:boundaries`) are the kit's: [docs/system/ARCHITECTURE.md](../system/ARCHITECTURE.md#module-boundaries). Update this file when a feature adds a module, a dependency, an event or a port.

## The modules

| Module | Owns | May depend on |
| --- | --- | --- |
| `auth` | `User` (roles `admin` and `user`), login, register, logout | — |
| `integration` | `Integration`: an owner's connected LLM (OpenRouter) or email (Resend, Mailgun) account, key sealed with `SecretBox`; the `LlmClient` and `EmailSender` commands (see [001-integration.md](features/001-integration.md)) | — |
| `cms` | `Page` (slug, title, content, published, author), public page list and detail, authoring (see [000-cms.md](features/000-cms.md)) | — |

## Events

| Event (`type`) | Published by | Payload |
| --- | --- | --- |
| — | | |

## Ports

None yet.

## Traps when running `generate` here

None yet beyond the kit's ([GENERATOR.md](../system/GENERATOR.md#traps-when-running-generate)).
