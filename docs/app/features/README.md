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
| 000 | [Pages (cms)](000-cms.md) | DONE | `cms` | — |
| 001 | [Integrations (LLM and email providers)](001-integration.md) | DONE | `integration` | — |
| 002 | [Payments (Stripe)](002-payment.md) | DONE | `payment`, `auth` | — |

"Depends on" lists feature numbers (`003`), with a short reason in parentheses when only part of that feature is needed (`000 (page slugs)`).
