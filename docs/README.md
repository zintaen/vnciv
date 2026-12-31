# vnciv docs

Start with ARCHITECTURE, then CONTRIBUTING before you change anything.

| Doc | What it is for |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the system fits together now (pipeline → data → 2D atlas → role-play → world core), budgets, privacy and UI rules |
| [ROADMAP.md](ROADMAP.md) | Every phase and item by area, with its status (merged / in branch / planned / cut) and dependencies |
| [DECISIONS.md](DECISIONS.md) | Dated decision log: what was decided, why, and what it costs |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How work is done: sourcing rules, isolation, worktrees and merges, i18n, verification, audits |
| [DATA_CONTRACTS.md](DATA_CONTRACTS.md) | The reference: every data file's shape, the browser extension API, motion, layout, per-feature sections |
| [BUILD_GUIDE.md](BUILD_GUIDE.md) | For everybody: build a street, an area or a model with an AI agent (Vietnamese, English); the agent's own page is [agents/BUILD.md](agents/BUILD.md) |
| [MAINTAINER_GUIDE.md](MAINTAINER_GUIDE.md) | For people with write access: rights, keys, the daily round of claims and hand-ins (Vietnamese, English) |
| [DAMAGE.md](DAMAGE.md) | What a blow does to every class of thing in the 3D: energy, thresholds, sources |
| [DATA_REFRESH.md](DATA_REFRESH.md) | Each source's release schedule, its `pipeline refresh` command and gotchas |
| [usability-test.md](usability-test.md) | Script for a 5-person moderated desktop usability test (Vietnamese) |
| [agents/](agents/) | The owner's working rules ([RULES.md](agents/RULES.md)) and the role playbooks ([BUILD.md](agents/BUILD.md), [FIX.md](agents/FIX.md), [COMMON.md](agents/COMMON.md), [FEATURE.md](agents/FEATURE.md), [LOOP_2D.md](agents/LOOP_2D.md), [LOOP_3D.md](agents/LOOP_3D.md), [BACKLOG.md](agents/BACKLOG.md)) |

Rule of thumb: a new feature updates DATA_CONTRACTS (shape/API), ROADMAP (status) and, if it chose between real
options, DECISIONS. Phase specs are not kept as separate files; fold what lasts into these docs.
