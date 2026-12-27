# Feature doc template

Sections marked *(optional)* are included only when they carry something. Add feature-specific `##` sections between **Story** and **Acceptance criteria** when the feature introduces its own vocabulary (e.g. "Triggers (v1)", "The template context") and split long acceptance criteria into `###` groups by topic.

```markdown
# NNN. <Title in sentence case>

**Status:** PROPOSED

## Today

<What exists now that this feature builds on or replaces, checked against the code as of YYYY-MM-DD. Bullets. Name models, routes, views, modules. Say plainly when something doesn't exist yet.>

## Story

**As a <actor>**, I want <capability>, so that <benefit>.

<One story per actor who gains something; usually one or two.>

## Scope *(optional)*

<In v1 / out of v1, when the user drew that line explicitly.>

## Acceptance criteria

1. <Testable statement. Include the rule, where it's enforced, and the user-visible result.>
2. …

## Technical design

**Model changes** (then `npm run generate -- <module>`):
- `<Model>`: <field> (`@tags`), why. <Destructive or not.>
- Migration: <what the emitted SQL should contain; data handling>.

**Store additions:**
- `<Store>.<method>(…)` — <what and why>.

**Services:**
- `<Service>.<method>(…)` — <behaviour, rules, errors, events published>.

**Cross-module** *(when it applies)*: <what goes through `public.ts`, new ports, which module depends on which>.

**Routes:**

| Surface | Route | Purpose |
| --- | --- | --- |
| Web | `GET /…` | … |
| API | `POST /api/…` | … |

**Views:** <which `.hbs` change and how; nav links>.

**Events** *(when it applies)*: <new event `type`, publisher, payload; or which existing events it handles, and whether a handler enqueues>.

**Tests:**
- <behaviour to cover>.

**Docs:** <which `docs/app/*.md` to update when this ships>.

## Code map

<The architect's file list, so the developer starts building instead of re-reading the code. Verified as of YYYY-MM-DD; line numbers drift, the anchors (method and class names) don't.>

| File | Anchor | What the developer needs from it | Change |
| --- | --- | --- | --- |
| `src/modules/<m>/application/services/<X>Service.ts` | `create()` L40–80 | `constructor(store: XStore, guard: XReferenceGuard, bus: EventBus)`; `create(dto: CreateXInput, ownerId: number): Promise<X>` | edit |
| `src/modules/<m>/public.ts` | — | exports `XQuery`, `XView` | read |
| `src/modules/<m>/tests/fixtures/<harness>.ts` | `buildX()` | how unit tests build the service with fakes | edit |

**Patterns to copy:** <the standard-module file each new file follows (`docs/system/standard-module/`), and where it differs, e.g. "`BookmarkWebController`, but the list is public">.

## Decisions

- **<Question>** — <answer>. <Why, in a clause.>

## Open questions *(only if the user deferred something)*

- <Question> — options considered: <A>, <B>.

## As built: deviations and minor findings *(written by `implement-feature`, never while grooming)*

<Only the groups that have entries. Each entry is understandable without the build's reports.>

**Differences from the design**
- <What was built instead, and why.>

**Minor findings, not fixed**
1. <Where (`file`, method), what is wrong, what it leads to.> *Fix:* <the suggested change>.

**Not verified**
- <What, and why.>

**Flaky tests seen** *(those not in `docs/app/e2e-known-failures.md`)*
- <Spec file › test name>: <the error; passed on re-run>.

## Notes *(optional)*

<Context that doesn't fit above: rejected alternatives, follow-ups, known limitations.>
```

## Index (`docs/app/features/README.md`)

When creating it:

```markdown
# Features

One file per feature, shipped or planned. Each covers **what exists today**, the story, acceptance criteria, a **technical design** for developers, and the decisions made while grooming (plus any open questions). New files come from the `groom-feature` skill.

## Status

| Status | Meaning |
| --- | --- |
| `PROPOSED` | Groomed, not yet accepted for the backlog. |
| `TODO` | Accepted, not started. |
| `IN PROGRESS` | Partly built; the status line says what's left. |
| `DONE` | Built. The doc describes the feature as it is. |
| `DROPPED` | Decided against; the doc stays as the record of why. |

Each doc has a `**Status:**` line under its title, and the table below mirrors it. When a feature ships, set it to `DONE` and make the doc describe what was actually built.

## Index

| # | Feature | Status | Area | Depends on |
| --- | --- | --- | --- | --- |
| 001 | [<Title>](001-<slug>.md) | PROPOSED | `<module>`, `<module>` | — |
```

"Depends on" lists feature numbers (`003`), with a short reason in parentheses when only part of that feature is needed (`000 (page slugs)`).
