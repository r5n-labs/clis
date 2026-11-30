# Ariadne - Agent Guidelines

The root [`AGENTS.md`](../../AGENTS.md) applies here. `docs/design.md` is the source of truth; `docs/reference.md` lists the commands.

- Task contracts live in `.ari/tasks/<id>.md` (YAML front matter: scope, lock, criteria, checks, invariants, budget); ari alone writes the `.ari/tasks/<id>.json` records. Contracts are parsed with `Bun.YAML` (`domain/front-matter.ts`); contracts, records and config are validated through `domain/validate.ts`, which wraps banditypes with path-named errors.
- `domain/`: contract parsing and hashing, packs (basic, sdlc, tdd, bugfix, spec-driven, refactor, spike), record transitions, next-action selection, knowledge entries, BM25 and similarity.
- `services/`: workflow (draft, ready, active, done, blocked), gates (criteria, checks, invariants, scope, locked, tests-unchanged, regression in a temporary worktree, artifact, approval, review, command), runner, store, context packs, sleep, replay, verify, `agents-md.ts` (the managed AGENTS.md block), `hooks/` (agent adapters, installers, git hooks) and `run-loop.ts`.
- No daemon and no database: memory is files (journal per worktree, task notes, `.ari/knowledge/*.md`) and search is in-memory BM25.
