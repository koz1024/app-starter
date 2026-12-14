# App docs

This folder belongs to **the app you build on the kit**, not to the kit. `docs/system/` describes the starter kit and changes only when the kit does; everything here describes your app and changes with every feature.

| File | What goes in it |
| --- | --- |
| [features/](features/README.md) | One doc per feature, shipped or planned, written by the `groom-feature` skill and built by `implement-feature`. `features/README.md` is the index the skills read and update. |
| [architecture.md](architecture.md) | The module map (who owns what, who may depend on whom), the events modules publish, and the ports that cross a boundary the other way. |
| [conventions.md](conventions.md) | This app's own conventions and traps, on top of [docs/system/CONVENTIONS.md](../system/CONVENTIONS.md). |
| `agent-brief.md` *(optional)* | This app's additions to [docs/system/agent-brief.md](../system/agent-brief.md), condensed for the agents, in the same shape. The agents read it after the kit's brief when it exists. |

The kit ships `features/000-cms.md` as a worked example: the `cms` module described as a `DONE` feature. If your app removes the `cms` module, delete that doc and its row in the index too (and `src/modules/cms/tests/e2e/`, which the skills point to as the model spec; pick one of your own specs to replace it in `.claude/agents/tester.md` and `docs/system/agent-brief.md`).
