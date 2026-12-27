# Known e2e failures

End-to-end tests that fail for a reason **not** caused by the feature being built: stale specs, flaky timing, environment gaps, bugs waiting for their own feature. The `tester` and `implement-feature` read this list: a listed failure is reported in one line and doesn't block a feature. Any other failure in an older spec counts as a regression of the feature being built.

- `implement-feature` adds a test by itself, without asking, but **only with evidence** that the feature didn't cause the failure: it also fails on the feature's base commit, or the environment lacks something the spec needs. The evidence goes in the row. No evidence, no row.
- A feature's own specs never go on the list while it is being built.
- A row is removed when what it waits for is fixed and the test passes. One pass of a test listed as flaky proves nothing.
- List single tests, not whole files. Don't skip a listed test in code; if one has to be skipped, say so in its row, and remove the skip together with the row.

| Spec file | Test name | Why it fails, and the evidence | Fixed by (feature or commit) | Added |
| --- | --- | --- | --- | --- |

No entries yet. A row looks like this:

```markdown
| `src/modules/<module>/tests/e2e/<NNN>-<slug>.e2e.ts` | <NNN> <title> › C<n> <test name> | Flaky, pre-existing: on the base commit `<hash>` it fails 3 of 20 repeated runs, with <NNN> 2 of 20. <The error, and the cause if known.> | <A feature number or commit, or "not yet planned"> | YYYY-MM-DD, during <NNN> |
```
