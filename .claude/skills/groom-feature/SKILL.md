---
name: groom-feature
description: Groom a feature idea into a numbered, implementation-ready spec at docs/app/features/NNN-slug.md for an app built on the NestJS + Drizzle + HTMX app starter kit. Reads the code and app docs to describe what exists today, then interviews the user until every product and design decision is made by them (suggesting options, never assuming), and finally writes the story, acceptance criteria, technical design and decision log, and updates the features index. Use this whenever the user wants to groom, spec, refine, scope, plan or "write up" a feature, user story, epic or change request — e.g. "let's groom X", "spec out Y", "I want visitors to be able to Z, write it up", "create a feature doc for…", "turn this idea into a story" — even if they don't mention docs/app/features or the word "groom". Not for implementing the feature itself.
---

# Groom a feature

Turn a feature idea into a spec that a developer (or another agent) can implement without coming back with questions. You run in the main session and own the conversation with the user: you interview them about the product, and you hand the technical design to the `architect` agent (step 5). The `architect` returns text; you ask the user whatever it can't decide, and you write the file. The output is one file, `docs/app/features/NNN-<slug>.md`, plus a row in `docs/app/features/README.md`.

## The one rule: suggest, never guess

A grooming doc gets implemented literally. Any gap you quietly fill with a "reasonable default" becomes shipped behaviour that nobody actually chose, and it's invisible in review because it reads like a decision. So:

- **Facts** (what the code does today, what a model has, which module owns what) — look them up yourself in the code and docs. Don't ask the user what you can read.
- **Decisions** (what the feature should do, scope, UX, trade-offs, naming the user will see, what happens to existing data) — always ask. Offer concrete options with your recommendation first and a one-line why, so the user can answer in a click. The user decides; you suggest.
- **Conventions** that the starter kit or this app already fix (validation layers, module boundaries, no frontend build step, generated files, the shape of a module as the standard module shows it…) are not decisions — follow them and say so in the design. Only when a requirement *collides* with one does it become a question (e.g. "the generator has no decimal columns: store cents as a number, or a string value object?").

If you catch yourself writing "probably", "presumably", "I assume", or "e.g." for something the feature's behaviour depends on, that's an unasked question.

## Workflow

### 1. Get the idea

The feature description usually comes with the request. If it doesn't, ask for it in plain text (one open question — what should it do, and for whom). Don't start the interview from nothing.

### 2. Learn the ground (before asking anything)

Read, in this order, skipping what doesn't exist:

1. `AGENTS.md` — the entrypoints and the reference-doc table. For the rules, `docs/system/agent-brief.md` condenses `docs/system/*` (and `docs/app/agent-brief.md`, when it exists, adds this app's); it is enough for asking questions that fit what's possible. `docs/system/standard-module/README.md` shows what a plain module has, so you know what comes by convention and what is a decision. The architect goes deeper where the design needs it.
2. `docs/app/architecture.md` and `docs/app/conventions.md` — this app's module map, dependency directions, events, and traps. In a freshly started app these may not exist; then the module list in `src/modules/` and `AppModule.ts` is the map.
3. `docs/app/features/README.md` — the index of every feature with its status. Then the feature docs for the area this one touches: `DONE` ones describe how that part of the app works now; `PROPOSED`, `TODO` and `IN PROGRESS` ones are planned work that may overlap, be a prerequisite, or be changed by this feature. Older `DONE` docs may have sections marked *not documented*; that's expected, read the rest.
4. The actual code in the affected modules: domain models, services, controllers, views, `public.ts`, events. This is what the "Today" section is written from, so verify rather than trusting docs that may be stale.

Use an Explore subagent if the area is large; otherwise read directly. You read to ask good product questions; the architect re-reads the code for the design, so there's no need to go deeper than that. The goal is that every question you ask is one only the user can answer, and every option you offer is grounded in how the code actually works.

### 3. Play back your understanding

In a few lines: what exists today that's relevant, what you understand the feature to be, and which modules it touches. This catches a misread before you spend the user's time on detailed questions. Then start the interview.

### 4. Interview

Use the `AskUserQuestion` tool. Each call takes up to 4 questions with 2–4 options each (the user always gets a free-text "Other").

- Put your recommended option first, labelled "(Recommended)", and say why in its description. Options must be real, distinct choices — not one sensible answer and three strawmen.
- Use the `preview` field when options are easier to compare visually: a route table, a model sketch, an ASCII mock of a form or list.
- Go in rounds, broad to narrow: **scope and behaviour** first (who, what, in/out of v1), then **UX and surfaces**, then **edge cases and errors**. Technical choices (data, migrations, module boundaries, queues, events) are not interviewed here: the architect surfaces the ones that need the user in step 5. Answers to early rounds usually create or kill later questions, so don't pre-ask everything.
- In the UX round, **use knowledge of human psychology**. Walk through the main task step by step as the person doing it: where they come from, what they see first, what they do next, how they know it worked, how they recover from a mistake. Offer the flow with the fewest steps and choices, show the key screens as ASCII mocks in `preview`, and tell the user when an option they lean to will confuse people. What `docs/system/WEB.md` "Designing the interface" already fixes (empty states, feedback, phone width) is a convention, not a question.
- Ask only what changes the spec. If both answers lead to the same document, it's not a question.
- Keep a running decision log (question → answer → short why). It goes into the doc.

The areas below are a checklist for finding open product decisions, not a script. Walk through them and ask about the ones this feature actually raises. When an answer clearly implies data, a migration or a new event, don't pursue it now; it goes into the decision log and the architect picks it up:

| Area | Typical open decisions |
| --- | --- |
| Actors and access | Who uses it (admin, owner, another logged-in user, anonymous visitor, API client)? Which `@Roles`? Owner-scoped or shared? Admin bypass? |
| Scope | What is explicitly out of v1? What's deferred to a later feature? |
| Behaviour and rules | States and transitions, limits, ordering, uniqueness, what's allowed when. Business rules belong in the domain model or service — which ones are there? |
| Surfaces | Logged-in web screens, public pages, JSON API — which ones, and what changes in each? Nav links? |
| Flow | Entry point, main action, number of steps, where the person lands afterwards, what the app can prefill or remember, what they see first? |
| Edge cases | Empty states, deletion of referenced things, concurrency/double-submit, invalid or hostile input, very large data. |
| Errors | What the user sees for each failure (400/403/404/409/422, inline form errors). |
| Dependencies | Does it need another feature first, or change one in flight? |

Stop interviewing when there are no open decisions left. If the user wants to leave something open ("decide later", "not sure yet"), that's fine — it goes into **Open questions** in the doc, explicitly, rather than being resolved by you.

### 5. Size check, then design: the architect

Once the product interview is done, draft the story and numbered acceptance criteria from the decision log (behaviour only; the technical design is not yours).

**Size gate.** A story that is too big is expensive to build and verify: the developer's and tester's runs grow with every file and criterion, and a failure late in one big run costs the whole run. A story is **too big** when it has **more than 8 acceptance criteria**, or it will touch **more than 3 modules**. A module counts when the feature changes its models, services, controllers or views; only reading it through `public.ts` doesn't count. Check the criteria count now, and the module count from your reading in step 2 and again from the architect's design below. When either limit is crossed, propose splitting the story into **vertical slices** before going on:

- Each slice is **independently shippable**: it gives an actor something usable end to end (model, service, UI, events as far as that slice needs), not a layer ("the models", "the UI"). Later slices build on earlier ones, so order them, and prefer a first slice that is the thinnest path through the whole feature.
- Each slice has its own story, its own acceptance criteria (a split of the draft ones, none lost, none added) and, when the slices are written, its own doc with the "Depends on" of the slice before it.
- Ask with `AskUserQuestion`: split as proposed (recommended; show the slices and which criteria go to which in the `preview`), split differently (the user says how), or keep it as one story (the user's call; note "oversized, kept whole by choice" in the doc's Notes).

If the user splits it, groom the slices one after another in this same conversation: for each, run the architect with that slice's criteria, the decision log, and the earlier slices' designs ("planned, not built yet") as context, and finish this step for it. The confirmation (step 6) and the writing (steps 7–8) then cover all the slices: consecutive numbers, one row each in the index, each doc's **Notes** naming the slices before and after it.

Then launch the `architect` agent with: the idea, the full decision log, the draft story and criteria, and nothing else. Don't pre-digest the code for it.

It returns **Today**, **Technical design**, **Code map**, **Size**, **Conventions applied**, **Decisions needed**, **Problems with the draft** and **Dependencies**.

- **Decisions needed:** ask them with `AskUserQuestion`, exactly as in step 4: its options, its recommendation first. Add each answer to the decision log. If an answer changes the design, **continue the same architect with `SendMessage`** (the answers, plus "return only the sections that change"), and merge the sections it returns into its earlier output. Don't launch a fresh one: a new architect reads the same hundred files again. Launch a fresh architect only for a different slice, when the earlier one can't be reached, or when it reports that its context is too full; then pass the decision log and its last full output as context. If an answer only fills in a detail, you may apply it to the design text directly.
- **Problems with the draft:** fix the criteria with the user if the fix is a product wording change (ask), or apply the architect's wording if the user already decided the behaviour. Never change behaviour on your own.
- A **conflict** between the design and a decision the user made goes back to the user as a question, never resolved silently.
- If the architect's answers raise a new product question, go back to step 4 for just that question.
- **Dependencies:** carry them into the README row and the doc.
- **Size:** if the architect's Size line shows more than 8 criteria or more than 3 modules and the story was not split yet, go back to the size gate above and propose the split now, using the architect's slices as the starting point. Don't paste a **Size** section into the doc.

Repeat until "Decisions needed" and "Problems with the draft" are both "None".

### 6. Confirm before writing

Show a compact summary: title, proposed file name (`NNN-<slug>.md`), the modules touched, the key decisions (product and technical), the headline of the design (model changes, migration, new routes/events), and anything still open. Ask whether to write it or adjust first. This is the last cheap moment to fix a misunderstanding.

### 7. Write the document

**Number:** the highest `NNN-` prefix in `docs/app/features/` plus one, zero-padded to three digits (`001` when the folder is empty or missing). **Slug:** short kebab-case from the title (`page-revisions`).

Follow the template in [references/feature-template.md](references/feature-template.md). If `docs/app/features/` already has groomed docs (ones with a real Story and Acceptance criteria), read one or two to match their tone and level of detail.

**Status:** write `PROPOSED`. Grooming produces a proposal; the user accepts it into the backlog (`TODO`) themselves. The statuses are `PROPOSED`, `TODO`, `IN PROGRESS`, `DONE`, `DROPPED` (meanings in the template's index section).

Writing style, because developers will implement from this:

- Name real things: files, classes, routes, tags, events, in backticks. Link other docs with relative paths (`../architecture.md`, `000-cms.md`).
- Acceptance criteria are numbered and testable — each one something a test or a reviewer could check.
- The **Today**, **Technical design** and **Code map** sections come from the architect's final output, put in as returned and fitted to the template. Don't improve, trim or extend the design by hand: if it needs to change, re-run the architect. Pass on its model changes, routes, signatures, error messages, events and Tests exactly, because the developer implements and unit-tests from them, and the tester verifies against the acceptance criteria. The Code map is what lets the developer start without re-reading the code, so never drop it.
- Everything in the doc is either verified fact, a decision the user made, or a convention cited (the architect's "Conventions applied" goes into the design's text or Notes). Nothing else.

### 8. Update the index

`docs/app/features/README.md` — create it if missing (see the index section of the template), then add a row: number, linked title, status (`PROPOSED`), area (modules), depends on. Keep the table sorted by number. If the new feature changes the suggested build order, update that line too.

### 9. Report back

The file path, a two-line summary, and the open questions if any. Don't start implementing — grooming ends at the doc.
