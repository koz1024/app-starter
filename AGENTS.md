# AGENTS.md

Guidance for AI agents working in this repository. Also read [docs/app/conventions.md](docs/app/conventions.md), **this app's** conventions and known traps, and, before touching more than one module, [docs/app/architecture.md](docs/app/architecture.md), **this app's** module map and boundary rules.

This is a **NestJS 12 + Drizzle ORM (MySQL) + Handlebars/HTMX + Alpine.js** application, built on a starter kit with clean-architecture modules, a **standard module** that shows how code is written, and a small code generator driven by annotated domain models.

## Highlights

- **The standard module is the pattern.** [docs/system/standard-module/](docs/system/standard-module/README.md) is a complete, tested example of every kind of file. Write new code the way it is written there. Modules in `src/modules` are not the pattern: they get customised, changed and deleted.
- **The domain model is the source of truth.** You write `domain/models/<Model>.ts` (fields + JSDoc tags + business logic) and `domain/valueObjects/<Name>.ts`; `npm run generate` writes the Drizzle schema, row mapping, DTOs, Zod schemas and fixtures from them.
- **`*.generated.ts` files are never edited; the generator touches no other file.** Need something different? Change the model's tags, or extend the generated code from your own file.
- **`domain/` is pure TypeScript**, both models and value objects. No imports from NestJS, Drizzle, zod, or anything in `infrastructure/`. Business rules and invariants live here, not in a controller or service.
- **The generator's own source is an implementation detail, not the interface.** [GENERATOR.md](docs/system/GENERATOR.md) and [ANNOTATIONS.md](docs/system/ANNOTATIONS.md) are the complete interface documentation. Read `scripts/generate/*` only if you're asked to change the generator itself.
- **Two validation layers; don't conflate them.** Structural ("is `age` a number") is generated Zod in controllers; keep it dumb, shapes/types only, don't hand-write it. Business-rule ("must be 18+", "can't publish without X") belongs in the domain model or the service orchestrating it. Details in [ARCHITECTURE.md](docs/system/ARCHITECTURE.md).

## Workflow

This repository has two entrypoints. Everything else (writing code, generating, testing, reviewing) is done by the agents those skills launch.

| Entrypoint | Use it to |
| --- | --- |
| `groom-feature` skill | Turn a feature idea into a numbered spec, `docs/app/features/NNN-<slug>.md`. |
| `implement-feature` skill | Build a groomed feature from its spec (developer → reviewer → tester). Only features that already have a doc are built. |

**A bare prompt does not run.** This file is for agents. If the user's prompt asks you to change the repository (code, docs, config) and does not clearly ask for one of the two entrypoints, **stop before doing anything**. Reply that the work has to go through `groom-feature` or `implement-feature`, name them, and say the user can override the rule by stating so in the prompt. Do not start "just a small fix".

| Prompt | Result |
| --- | --- |
| "let's fix a bug A" | **Fails**: not an entrypoint, and no override. |
| "let's groom feature B" | Passes: runs `groom-feature`. |
| "implement feature 001" | Passes: runs `implement-feature`. |
| "Overriding the rule 'do not proceed with bare prompts', let's fix a bug A" | Passes: the user waived the rule, so do the work. |

- The override must be explicit and in the prompt itself. It covers that prompt only; the next bare prompt fails again. Never infer it from context, tone or urgency.
- Read-only requests (explaining code or a doc, answering a question, reading a file) don't change anything and aren't gated.
- The subagents the two skills launch (`architect`, `developer`, `reviewer`, `tester`) also load this file, and are already inside the workflow. If you are one of them, this rule doesn't apply to you: do what your own instructions and prompt say.
- Under an override, you are on your own: follow the rules in the reference docs below instead of the skills' flow.

## Reference docs

Read what applies to your role. `docs/system/*` is the starter kit's; `docs/app/*` is **this app's**. Don't edit `docs/system/*` to describe app-specific features; app documentation goes in `docs/app/`.

| Doc | What it covers | Read it when |
| --- | --- | --- |
| [docs/system/standard-module/README.md](docs/system/standard-module/README.md) | **The pattern for new code**: a complete example module, what to notice in each file, and the common variations | you design, write or review any code |
| [docs/system/WORKFLOW.md](docs/system/WORKFLOW.md) | The model → generate → migrate → write → verify procedure, fixtures, the command table | you write the code |
| [docs/system/GENERATOR.md](docs/system/GENERATOR.md) | What `generate` writes, model rules, migration hazards, limitations | you design or write anything the generator touches, or review it |
| [docs/system/ANNOTATIONS.md](docs/system/ANNOTATIONS.md) | Tag tables, the type-to-column/Zod mapping, the worked example | you annotate a model |
| [docs/system/ARCHITECTURE.md](docs/system/ARCHITECTURE.md) | Layers and dependency direction, module boundaries, events and ports, the two validation layers, code conventions | you design, write or review any change |
| [docs/system/WEB.md](docs/system/WEB.md) | `@RenderX` and the two render paths, helpers and partials, how to design an interface (UX rules), `RolesGuard`, `@Roles`, owner scoping | you write, review or test a controller or view |
| [docs/system/CONVENTIONS.md](docs/system/CONVENTIONS.md) | Form parsing, errors and status codes, cross-entity checks, the local database | you write controllers or services |
| [docs/system/README.md](docs/system/README.md) | Stack, folder structure, scripts, setup | you need the overview |
| [docs/system/ADR.md](docs/system/ADR.md) | Original design rationale | you question a constraint |
| [docs/system/agent-brief.md](docs/system/agent-brief.md) | The kit's rules above, condensed for the `architect`, `developer` and `tester` agents, plus the reading rules that keep their context small. Update it when one of the docs it condenses changes | you are one of those agents (read it instead of the full docs) |
| [docs/app/README.md](docs/app/README.md) | What the app docs folder holds | you add an app doc |
| [docs/app/architecture.md](docs/app/architecture.md) | **This app's** module map, its events and ports | you touch more than one module, add a module or a cross-module call |
| [docs/app/conventions.md](docs/app/conventions.md) | **This app's** conventions and known traps, on top of the kit's | you write controllers or services |
| [docs/app/e2e-known-failures.md](docs/app/e2e-known-failures.md) | End-to-end tests known to fail for reasons outside the feature being built | an older feature's e2e spec fails |
| `docs/app/agent-brief.md` *(optional)* | **This app's** additions to the agent brief | you are one of the agents and it exists |
| [docs/app/features/README.md](docs/app/features/README.md) | The feature index; [000-cms.md](docs/app/features/000-cms.md) is an example of a feature doc | you groom, build or review a feature |
