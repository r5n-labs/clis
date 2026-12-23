---
title: "Measure tracked Blood files in the file size check"
pack: "autonomous"
labels: ["blood-port"]
scope: ["tools/scripts/check-file-size.ts", "tools/scripts/check-file-size.test.ts", "tools/AGENTS.md", "AGENTS.md", ".ari/designs/measure-tracked-blood-files-in-the-file-size.md"]
lock: ["atlas/**", "hydra/**", "packages/**"]
depends: []
criteria:
  - id: "AC-1"
    text: "`bun run lint:size` (tools/scripts/check-file-size.ts) measures every tracked `.blood` file as well as every `.ts` and `.tsx` file, fails on any of them over 1000 lines with the existing `<path>: <n> lines, over the 1000-line limit` line, and still ignores untracked, ignored, deleted and other files such as `.js`, `.json` and `.md`"
    checks: [size-tests, size]
  - id: "AC-2"
    text: "The summary lines name the checked kinds instead of `TypeScript files` only: success reads `Checked <n> tracked TypeScript and Blood files; none exceeds 1000 lines.` and failure `<k> of <n> tracked TypeScript and Blood files exceed 1000 lines; split them along module seams.`; tools/scripts/check-file-size.test.ts pins both, a tracked `.blood` file over the limit and one at the limit"
    checks: [size-tests]
  - id: "AC-3"
    text: "The root AGENTS.md and tools/AGENTS.md say that `bun run lint:size` fails on any tracked `.ts`, `.tsx` or `.blood` file over 1000 lines; the root AGENTS.md stays under 150 lines"
    checks: [guides]
checks:
  size-tests:
    run: bun test tools/scripts/check-file-size.test.ts --timeout 30000
    expect: pass
    timeout: 300
  size:
    run: bun run lint:size
    expect: pass
    timeout: 120
  guides:
    run: grep -q '`.blood`' AGENTS.md && grep -q '`.blood`' tools/AGENTS.md && test "$(wc -l < AGENTS.md)" -lt 150
    expect: pass
    timeout: 30
invariants:
  - bun biome check
budget:
  attempts: 3
---
The repository forbids source files over 1000 lines, but `bun run lint:size` checks only `.ts` and `.tsx` files, so the Blood CLIs (atlas today, hydra, argus and sisyphus on their branches) are never measured and their contracts' "under 1000 lines" criteria have no gate. Extend the check to tracked `.blood` files and keep everything else it does.

Verify with `bun test tools/scripts/check-file-size.test.ts --timeout 30000` and `bun run lint:size`.
