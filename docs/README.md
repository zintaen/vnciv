# vnciv docs

Start with ARCHITECTURE, then CONTRIBUTING before you change anything.

| Doc | What it is for |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the system fits together now (pipeline → data → 2D atlas → role-play → world core), budgets, privacy and UI rules |
| [ROADMAP.md](ROADMAP.md) | Every phase and item by area, with its status (merged / in branch / planned / cut) and dependencies |
| [DECISIONS.md](DECISIONS.md) | Dated decision log: what was decided, why, and what it costs |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How work is done: sourcing rules, isolation, worktrees and merges, i18n, verification, audits |
| [DATA_CONTRACTS.md](DATA_CONTRACTS.md) | The reference: every data file's shape, the browser extension API, motion, layout, per-feature sections |
| [DATA_REFRESH.md](DATA_REFRESH.md) | Each source's release schedule, its `pipeline refresh` command and gotchas |
| [usability-test.md](usability-test.md) | Script for a 5-person moderated usability test (Vietnamese) |

Rule of thumb: a new feature updates DATA_CONTRACTS (shape/API), ROADMAP (status) and, if it chose between real
options, DECISIONS. Phase specs are not kept as separate files; fold what lasts into these docs.
