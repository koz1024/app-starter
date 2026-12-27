# App docs

This folder belongs to **the app you build on the kit**, not to the kit. `docs/system/` describes the starter kit and changes only when the kit does; everything here describes your app and changes with every feature.

| File | What goes in it |
| --- | --- |
| [features/](features/README.md) | One doc per feature, shipped or planned, written by the `groom-feature` skill and built by `implement-feature`. `features/README.md` is the index the skills read and update. |
| [architecture.md](architecture.md) | The module map (who owns what, who may depend on whom), the events modules publish, and the ports that cross a boundary the other way. |
| [conventions.md](conventions.md) | This app's own conventions and traps, on top of [docs/system/CONVENTIONS.md](../system/CONVENTIONS.md). |
| [e2e-known-failures.md](e2e-known-failures.md) | End-to-end tests known to fail for reasons outside the feature being built, with the evidence. `implement-feature` keeps it up to date and doesn't count them against a feature. |
| `agent-brief.md` *(optional)* | This app's additions to [docs/system/agent-brief.md](../system/agent-brief.md), condensed for the agents, in the same shape. The agents read it after the kit's brief when it exists. |

The kit ships `features/000-cms.md` as an example of a feature doc: the `cms` module described as a `DONE` feature. If your app removes the `cms` module, delete that doc and its row in the index too. Nothing else depends on it: the pattern for code and for e2e specs is the kit's [standard module](../system/standard-module/README.md), not a module of the app.
