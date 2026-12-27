---
name: implement-feature
description: Implement a groomed feature end to end from its spec in docs/app/features/NNN-slug.md, by running the developer (code + unit tests), the reviewer, and the tester (full suite, end-to-end Playwright specs on a throwaway database, integration tests where needed), then closes the docs. Use whenever the user asks to implement, develop, build or ship a feature by number, slug or title, e.g. "implement feature 020", "develop 013", "build the library pages story". Only features that already have a doc in docs/app/features/ are built; anything else goes to groom-feature first.
---

# Implement a feature

You are the orchestrator, in the main session. You launch the `developer`, `reviewer` and `tester` agents one after another and pass information between them. Subagents cannot launch each other, and their reports are all you get back, so read each report before the next step. You don't write the feature's code yourself.

**Every launch is a fresh agent; never continue one with `SendMessage`.** An agent's context is paid for again on every turn it takes, and a developer or tester that has built or tested a whole feature carries hundreds of thousands of tokens. A fix sent to that agent runs on top of all of it. A fresh agent starts small and gets what it needs from the files that hold the state: the feature doc, the developer's build file `.verify/build/<NNN>.md` (plan, progress, tester handoff, criterion map), and the previous reports you pass in the prompt.

## The one rule: the spec is `docs/app/features/*`, nothing else

The user's message picks **which** feature doc to build; it is never a source of requirements. Anything extra in it ("also make it X") is not built and not passed to any agent as a requirement; list it at the end as "needs grooming". A request with no matching doc is not implemented: tell the user to run `/groom-feature` and stop.

## 1. Preflight (you do this, once)

1. **Resolve the doc.** Map the number, slug or title to exactly one `docs/app/features/NNN-<slug>.md` (`README.md` is the index). Zero or several matches: say so and ask which.
2. **Status** (the doc's `**Status:**` line, which must match the README row):
   - `TODO`, `IN PROGRESS`: continue (`IN PROGRESS`: the line says what's left).
   - `PROPOSED`: stop. The user accepts a proposal into the backlog themselves; ask them to set `TODO`, or to say "go ahead anyway" explicitly.
   - `DONE`, `DROPPED`: stop and say why.
3. **Dependencies.** Each feature in the README's "Depends on" must be `DONE`, unless the doc says the dependency is soft or partial for the part being built. Otherwise stop and name what's missing.
4. **Open questions.** If the doc has an **Open questions** section that affects the build, stop and show it to the user; don't choose an answer. If it only affects a part you can leave out, say which part will be left out and continue only if the user agrees.
5. **Clean tree.** Run `git status`. Unrelated uncommitted changes make the reviewer's diff unreliable: show them and ask whether to continue. Remember the current `HEAD` as the base.
6. Set the doc's `**Status:**` and its README row to `IN PROGRESS`.

## 2. Build: `developer`

The developer builds in several short runs, each a fresh `developer` agent, so that no run's context grows with the whole feature. Every prompt is the doc path, the mode and, from the second run on, the build file path; nothing else about the feature. Don't summarise or interpret the spec for it.

1. **`plan`.** It does the status, dependency and open-question checks, confirms the doc's **Code map** against the code (or builds one, for docs groomed before Code maps existed), and writes the build file `.verify/build/<NNN>.md` with numbered chunks. It writes no code.
2. **`chunk 1`, `chunk 2`, …,** one fresh developer per chunk, in order. Each builds its chunk with its unit tests, runs `typecheck`, `check:boundaries`, `check:generated` and the touched modules' unit tests (`npm run -s test:changed`), and appends what it built to the build file's Progress. The last chunk also writes the **Tester handoff** and the **criterion map**. Developers never run the whole suite, build, boot the app or use a database: the whole suite runs once, in the tester's run.

Read each report before the next launch:
- **Stopped on a spec problem** (ambiguity, contradiction, something the starter kit can't do): show it to the user, with the options, and wait. If the user decides, record it in the doc's **Decisions** section (a short entry, in their words) and re-run that step with a fresh developer.
- A chunk that ends with a failing check: run `chunk <n>` again with a fresh developer (it reads the Progress entry and the failure), once. If it still fails, stop and report.
- Otherwise continue. After the last chunk, read the build file's criterion map, Tester handoff and deviations.

## 3. Review: `reviewer`

Launch the `reviewer` agent: the doc path and the base commit. It returns ranked findings and a verdict.

- `APPROVE`: continue.
- `CHANGES REQUESTED`: launch a fresh `developer` in `fix` mode with **all** the **blocker** and **major** findings in **one** run (the doc path, the build file path, the complete findings list, "fix all of these, nothing else"); findings addressed to the user are asked of the user. Then review again, with a fresh reviewer.
- The reviewer is told to find everything in its first pass, so a second review should confirm the fixes, not discover new problems. If a re-review reports something that was already in the first diff, say so in the final report.
- **At most 2 rounds** of fix-and-review. If blockers remain after that, stop and report them. Minor findings are not fixed; you write them into the feature doc in step 5.

## 4. Verify: `tester`

Launch the `tester` agent with the doc path and the build file path; the build file holds the developer's **Tester handoff** and **criterion map**, which the tester writes its specs from instead of reading the source. It runs the whole unit suite once, then brings up the throwaway environment with `npm run -s verify:up` (MySQL container, migrations, seed, build, boot), and checks every criterion end to end by **writing Playwright specs** into the repository (`src/modules/<module>/tests/e2e/<NNN>-<slug>.e2e.ts`, tagged `@NNN`, one test per criterion), plus integration tests where a spec can't reach. It finishes by running the whole e2e suite, so earlier features' specs act as the regression check. Claude in Chrome is only its manual fallback. It reports every defect it finds in that one run (it does not stop at the first), as `PASS` or `FAIL` with a criterion table.

- `PASS`: continue.
- **A failure in another feature's spec** that isn't listed in `docs/app/e2e-known-failures.md`: treat it as this feature's regression, unless the base commit shows otherwise (see [Known failures](#known-failures)). If the base commit fails too, add the row; that failure no longer blocks.
- `FAIL`: launch a fresh `developer` in `fix` mode with **all** its findings in one run ("fix all of these, the code and its unit tests; the tester will re-run the checks"), run a fresh reviewer on the new changes, then verify again. This shares the 2-round budget from step 3: if it still fails, stop and report.
- **Re-runs are cheap because the specs persist.** Launch a fresh tester for each verification after a fix round, with: the doc path, the build file path, the tester's **previous report** (criteria table and findings), the **developer's fix report** (files changed, finding by finding), and the instruction "re-run". It starts from those instead of re-reading the docs and the source. It rebuilds the environment, re-runs the feature's existing specs, adds specs for the fixed findings and their nearest variations, and re-runs the whole e2e suite. Nothing is carried over from the previous run: every criterion has fresh evidence. A failing spec stays in the working tree until the developer's fix makes it pass.
- A finding addressed to the user (spec ambiguity) is asked of the user.
- Anything "not verified" (no Docker, no browser, etc.) goes into the final report as is, and keeps the feature from `DONE` unless the user accepts the gap.

### Known failures

`docs/app/e2e-known-failures.md` lists the e2e tests that fail for reasons no feature being built has caused. You maintain it, without asking the user, but a test goes on it only with evidence:

- **It fails on the base commit too.** Check that with the tester's environment down (`npm run -s verify:status`), in a separate worktree, so the feature's uncommitted changes stay where they are:
  ```bash
  git worktree add --detach <scratchpad>/base <base commit>
  ln -s "$PWD/node_modules" <scratchpad>/base/node_modules
  cd <scratchpad>/base && npm run -s verify:up && npm run -s e2e -- <module> --grep='<test name>' --repeat-each=20
  npm run -s verify:down    # still in the worktree
  ```
  Then, back in the repository, `git worktree remove --force <scratchpad>/base`. If the feature changed `package-lock.json`, run `npm ci` in the worktree instead of the symlink.
- **Or the environment lacks something the spec needs** (a variable `verify:up` doesn't set, for example), and the spec or its error says so.

Put the evidence in the row ("3 of 20 on `<base>`, 2 of 20 with <NNN>"). The feature's own specs never go on the list. A test that failed once, passed on the re-run and never failed on the base commit doesn't go on it either: it goes into the feature doc (step 5). If the base commit passes every time and you still doubt that the feature is the cause, ask the user. Remove a row when the cause it names is fixed and the test passes.

## 5. Close

1. Read the doc and diff once yourself: the developer's report should account for every deviation from the spec. Where the build differs, update the doc to describe what was actually built (that's what `DONE` means in the README), but never rewrite Story, Acceptance criteria or Decisions to fit the code; if one of those is wrong, tell the user.
2. **Write down what is left over; don't ask whether to.** Everything you would otherwise only mention in the final report goes into the feature doc's `## As built: deviations and minor findings` section (format in the `groom-feature` skill's `references/feature-template.md`), after the Code map and Decisions and before Notes:
   - deviations from the design, and gaps the build had to fill;
   - every review or test finding that was not fixed, with the place, the consequence and the suggested fix;
   - everything "not verified", and why;
   - flaky tests that are not on the known-failures list.

   Collect them from **all** the reports of the run and the build file's Progress, not only the last ones, and drop what a later fix round solved. Each entry must make sense to someone who hasn't seen the reports: they are gone after this session, and `.verify/` isn't in git. A trap that later features will run into also goes into `docs/app/conventions.md` under **Known traps**. Nothing left over: write no section. Writing a finding down doesn't accept it: a blocker, a major finding or an unverified criterion still keeps the feature from `DONE` as described above.
3. Set `**Status:**` to `DONE` and mirror it in the README row. If a part was left out, keep `IN PROGRESS` and say in the status line what's left.
4. If the app also keeps a `TODO.md` or an `INDEX.md` (in the root or under `docs/`) and the feature is listed there, mark it ✅. When both list it, mark both.
5. Commit your changes, the docs included, but don't push or open a PR unless the user asked.

**Stopping early** (a blocker after round 2, a question the user has to answer, no Docker): do 5.2 anyway, with the open blockers and majors first, keep `IN PROGRESS` and say in the status line what's left.

## 6. Report

Tell the user, in this order:
- the doc and its new status;
- what was built (a short list of files or areas);
- the verification result: commands and the criterion table's outcome, with the e2e spec test that proves each criterion, and the command to re-run them (`npm run -s verify:up`, then `npm run -s e2e -- --feature NNN`, then `npm run -s verify:down`);
- what you wrote down: the deviations, unfixed findings and "not verified" items in one line each, with a link to the doc's "As built" section, and the rows added to or removed from `docs/app/e2e-known-failures.md` with their evidence. Say it as done, not as an offer; point out the ones that need the user's decision;
- extras from the user's message that were not built (need grooming);
- the usage table from `npm run usage` (tokens and minutes per run, so the user sees what the feature cost);
- a suggestion to review the diff and commit it.

## Resuming

If the skill is run for a feature that is `IN PROGRESS`, run `git status` and `git log`, and read `.verify/build/<NNN>.md` if it exists: its Progress says which chunks are built. Tell the user what you found, and start from the step that fits (the next unbuilt chunk; all chunks built → step 3). Don't redo steps that already hold.
