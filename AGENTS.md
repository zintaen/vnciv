# Agents: begin with START

Whatever agent you are and whatever the first message says, your first command is

    python3 -m pipeline start

(Windows: `py` or `python` wherever `python3` is written) with `FIX`, `FEAT` or `BUILD` behind it when the message already says which (table below); bare for `START` or anything unclear. It opens HQ,
this computer's page, starts the program that keeps it, says what was left half done, what other sessions are doing, what to
read and what to ask. Do what it prints. Each session has one role at a time; for another kind of work type `start` again.
Any program that can read files and run commands is enough. The person writes on the page: `python3 -m pipeline hq next` gives you their
new message or says there is none, and ends at once. Type it between two pieces of work and before you end your turn. If you can
leave a command running while you work, `hq wait` does better: it ends when something was written; start it again each time.
When the person says `STOP` or wants to close: `python3 -m pipeline stop`, and do what it prints.

| The person says | Role | Read |
|---|---|---|
| `BUILD`, "dựng" | Measure streets from open photos | [docs/agents/BUILD.md](docs/agents/BUILD.md) |
| `FIX`, "sửa", "kiểm kỹ", `loop2d`, `loop3d` | Mend a named fault; alone: open faults, then deep checks, then the 2D or 3D loop | [docs/agents/FIX.md](docs/agents/FIX.md) |
| `FEAT`, `feature`, "tính năng" | Feature development | [docs/agents/FEATURE.md](docs/agents/FEATURE.md) |

**Everybody reads [docs/agents/RULES.md](docs/agents/RULES.md) first: the owner's working rules, which only the owner changes.** Beside it `BUILD` needs only its own page. Every other role also follows [docs/agents/COMMON.md](docs/agents/COMMON.md)
(worktrees, landing on main, heavy runs, budgets, hygiene), plus docs/ARCHITECTURE.md ("Seams") and
docs/CONTRIBUTING.md.

Every role, `BUILD` too, keeps HQ, this computer's page: `python3 -m pipeline hq` (RULES.md, "HQ"),
and takes an entry before working on it: other sessions may be open on this computer.
A message that names a number ("61: ...", "61 hình 2") means that entry: `python3 -m pipeline hq show 61` first.

The owner writes in Vietnamese. Answer in Vietnamese with natural diacritics, in plain words (`BUILD`: in the language of the
person you work for). Reports state what was
verified and how.
