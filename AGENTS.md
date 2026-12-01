# Agents: pick a role first

Several agent sessions work on this repo in parallel. Each session has exactly one role, chosen from the owner's
first message. If the message doesn't name one, ask once.

| Owner says | Role | Read |
|---|---|---|
| `loop2d`, "vòng lặp 2D", "sửa lỗi 2D" | Continuous 2D audit loop | [docs/agents/LOOP_2D.md](docs/agents/LOOP_2D.md) |
| `loop3d`, "vòng lặp 3D", "sửa lỗi 3D" | Continuous 3D audit loop | [docs/agents/LOOP_3D.md](docs/agents/LOOP_3D.md) |
| `feature`, "tính năng", or nothing specific | Feature development | [docs/agents/FEATURE.md](docs/agents/FEATURE.md) |

Every role also follows [docs/agents/COMMON.md](docs/agents/COMMON.md) (worktrees, landing on main, heavy runs,
budgets, hygiene), plus docs/ARCHITECTURE.md ("Seams") and docs/CONTRIBUTING.md.

The owner writes in Vietnamese. Answer in Vietnamese with natural diacritics, in plain words. Reports state what was
verified and how.
