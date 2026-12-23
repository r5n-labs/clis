import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateHook } from "../../src/services/hooks/policy";
import { hookAdapter } from "../../src/services/hooks/registry";
import type { HookDecision } from "../../src/services/hooks/types";
import { startedTask } from "../helpers/cli";
import { createRepo, seededRepo, type TestRepo } from "../helpers/git-repo";

const CLAUDE = hookAdapter("claude");
const TASK = "add-the-feature";
const RUN_VARIABLE = "ARI_RUN";
const RUN_ID = "20261216T120000000Z";
const STATE_ADVICE = "read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq";
const EDITOR_ADVICE = "change a design or a contract with your editor tool";
const ASK_A_PERSON = "ask a person";
const DOLLAR = "$";

type From = "root" | "src" | "scratch" | "idle";
type Case = readonly [command: string, from?: From];
type Named = readonly [command: string, path: string, from?: From];

const PROBE_BODY = [
  'import { expect, test } from "bun:test";',
  'test("reads the records", () => {',
  `  repo.write(\`.ari/tasks/${DOLLAR}{id}.md\`, text);`,
  `  const record = read(\`${DOLLAR}{repo.root}/.ari/tasks/${DOLLAR}{id}.json\`);`,
  '  expect(read(".ari/knowledge/x.md")).toBe(read(".ari/tasks/@TASK@.json"));',
  "});",
].join("\n");
const AFTER = " && cat > $OUT/x <<'EOF'\nx\nEOF";
const WRITE_RECORD = "python3 -c \"open('.ari/tasks/x.json','w')\"";
const WRITE_UNDER_S = "python3 -c \"open('$S/.ari/tasks/x.json','w')\"";
const REMOVE_IN_S = "bash -c 'cd \"$S\" && rm -rf .ari'";

const ALLOWED: readonly Case[] = [
  [`S=@SCRATCH@ && cat > $S/agents.test.ts <<'EOF'\n${PROBE_BODY}\nEOF`],
  [`cat > $OUT/agents.test.ts <<'EOF'\n${PROBE_BODY}\nEOF`],
  [`S=@SCRATCH@ && cat > $S/agents.test.ts <<'EOF' && bun test $S/agents.test.ts\n${PROBE_BODY}\nEOF`],
  ["cat <<'EOF' | tee $OUT/x.test.ts\nread('.ari/tasks/@TASK@.json')\nEOF"],
  [
    "S=$(mktemp -d @SCRATCH@/gitexp-XXXX) && cd $S && git init -q r && cd r && mkdir -p .ari/tasks && echo '{}' > .ari/tasks/x.json",
  ],
  [`S="$(mktemp -d)" && cd "$S" && mkdir -p .ari/tasks && echo '{}' > .ari/tasks/x.json`],
  [`cd "$(mktemp -d)" && git init -q && mkdir -p .ari/tasks && echo '{}' > .ari/tasks/x.json`],
  ["S=@SCRATCH@ && mkdir -p $S/r/.ari && cp .ari/config.json $S/r/.ari/"],
  [`R=@SCRATCH@/fixture && mkdir -p $R/.ari/tasks && cd $R && python3 -c "open('.ari/tasks/x.json','w').write('{}')"`],
  ["python3 - <<'EOF'\np='.ari/designs/@TASK@.md'\ns=open(p).read()\nopen(p,'w').write(s.replace('a','b'))\nEOF"],
  [
    "python3 - <<'EOF'\nimport os\nfor name in os.listdir('.ari/designs'):\n    print(os.path.join('.ari/designs', name))\nEOF",
  ],
  [`node -e "const fs=require('fs');const p='.ari/tasks/@TASK@.md';fs.writeFileSync(p,fs.readFileSync(p,'utf8'))"`],
  ["S=@SCRATCH@ && sed -i '' -e 's#.ari/knowledge/#fixtures/#' $S/probe.test.ts"],
  ["S=@SCRATCH@ && sed -i '' -e 's|.ari/knowledge/|fixtures/|' $S/probe.test.ts"],
  ["sed -i 's/\\.ari\\/knowledge/x/g' $F"],
  ["sed -i 's|.ari/knowledge/|fixtures/|;p' $F"],
  ["cd @SCRATCH@/fx && rm -rf .ari*"],
  ["rm -rf .ari/designs/{old,draft}"],
  ["rm -f .*.swp"],
  ["awk '/.*/ { print }' $F > $OUT/y"],
  [`python3 -c "import re; print(re.sub('.*', '', 'x'))"`],
  ["bash -c 'cd @SCRATCH@/fx && rm -f .ari/tasks/x.json'"],
  ["cat > @SCRATCH@/fix.py <<'EOF' && python3 @SCRATCH@/fix.py\nprint('fixed')\nEOF"],
  [`grep -rn decay .ari/knowledge${AFTER}`],
  [`sed -n '1,40p' .ari/tasks/@TASK@.json${AFTER}`],
  [`find .ari/tasks -name '*.json'${AFTER}`],
  [`git commit -m "$(cat <<'EOF'\nfix: keep .ari/tasks/x.json\nEOF\n)"${AFTER}`],
  [`git commit -m 'keep \`.ari/config.json\` readable'${AFTER}`],
  [`cd @SCRATCH@/fx; ${WRITE_RECORD}`],
  [WRITE_RECORD, "scratch"],
  [WRITE_RECORD, "idle"],
  ["python3 -c \"open('@IDLE@/.ari/tasks/x.json','w')\""],
  [`export S=@SCRATCH@/fx; ${REMOVE_IN_S}`],
  [`S=@SCRATCH@/fx ${REMOVE_IN_S}`],
  [`S=@SCRATCH@/fx; bash -c "cd $S && rm -rf .ari"`],
  [`S=@SCRATCH@/fx && bash <<EOF\ncd "$S"\nrm -rf .ari\nEOF`],
  [`S=@SCRATCH@ && ${WRITE_UNDER_S}`],
  ["git --work-tree=@SCRATCH@/fx checkout HEAD .ari/tasks/x.json"],
  ["cd .[z-a]x; ls"],
  ["rm -rf .[z-a]*"],
  ["rm -rf .{git,cache}"],
];

const STATE: readonly Named[] = [
  [
    "python3 - <<'EOF'\nimport json\njson.dump({}, open('.ari/tasks/@TASK@.json', 'w'))\nEOF",
    `.ari/tasks/${TASK}.json`,
  ],
  [`python3 -c "import json; print(json.load(open('.ari/config.json'))['pack'])"`, ".ari/config.json"],
  ["python3 - <<'EOF'\nimport glob\nprint(glob.glob('.ari/tasks/*.json'))\nEOF", ".ari/tasks/*.json"],
  [
    `cat .ari/tasks/@TASK@.json | python3 -c "import json,sys; print(json.load(sys.stdin)['status'])"`,
    `.ari/tasks/${TASK}.json`,
  ],
  ["cat <<'EOF' | python3\nopen('.ari/tasks/@TASK@.json','w').write('{}')\nEOF", `.ari/tasks/${TASK}.json`],
  [`cat > $OUT/x <<EOF\n$(${WRITE_RECORD})\nEOF`, ".ari/tasks/x.json"],
  ["bash <<< 'rm -rf .ari'", ".ari"],
  [`rm -rf "$(git rev-parse --show-toplevel)/.ari"`, ".ari"],
  [`cp x "$(git rev-parse --show-toplevel)/.ari/tasks/x.json"`, ".ari/tasks/x.json"],
  [`echo '{}' > "$(pwd)/.ari/config.json"`, ".ari/config.json"],
  [`dd if=/dev/null of="$(pwd)/.ari/tasks/x.json"`, ".ari/tasks/x.json"],
  ['jq . .ari/config.json > "`git rev-parse --show-toplevel`/.ari/config.json"', ".ari/config.json"],
  [`node -e 'require("fs").writeFileSync(\`${DOLLAR}{process.cwd()}/.ari/tasks/x.json\`,"{}")'`, ".ari/tasks/x.json"],
  [`python3 -c "open(r+'/.ari/tasks/x.json','w')"`, ".ari/tasks/x.json"],
  [`python3 -c "open(f'{root}/.ari/tasks/x.json','w')"`, ".ari/tasks/x.json"],
  ["cat > $OUT/.ari/tasks/x.json <<'EOF'\n{}\nEOF", ".ari/tasks/x.json"],
  [`cd "$(git rev-parse --show-toplevel)" && ${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [`cd "$(git rev-parse --show-toplevel)/.ari/tasks" && python3 -c "open('x.json','w')"`, ".ari/tasks"],
  [`cd .ari/tasks && python3 -c "open('x.json','w')"`, ".ari/tasks"],
  [`cd .ari/designs && python3 -c "open('../tasks/x.json','w')"`, ".ari/tasks/x.json"],
  [`python3 -c "import os; open(os.path.join(root, '.ari', 'tasks', 'x.json'), 'w')"`, ".ari", "src"],
  [`bash -c 'cd "$(git rev-parse --show-toplevel)" && rm -f .ari/tasks/x.json'`, ".ari/tasks/x.json", "src"],
  [`test -d @SCRATCH@/missing && cd @SCRATCH@/missing; ${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [`if true; then cd @SCRATCH@/fx; fi; ${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [`cd @SCRATCH@/missing || true; ${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [
    "S=@SCRATCH@ && cat > $S/fix.py <<'EOF' && python3 $S/fix.py\nopen('.ari/tasks/x.json','w')\nEOF",
    ".ari/tasks/x.json",
  ],
  ["S=@SCRATCH@ && cat > $S/fix.sh <<'EOF' && bash $S/fix.sh\nrm -f .ari/tasks/x.json\nEOF", ".ari/tasks/x.json"],
  ["S=@SCRATCH@ && cat <<'EOF' | tee $S/fix.sh && bash $S/fix.sh\nrm -f .ari/tasks/x.json\nEOF", ".ari/tasks/x.json"],
  ["git ls-files .ari > $L && xargs rm < $L", ".ari"],
  [`git ls-files .ari > $L; while read f; do rm "$f"; done < $L`, ".ari"],
  ["git ls-files .ari | tee >(xargs rm)", ".ari"],
  [`p=$(echo .ari/tasks/x.json); python3 -c "open('$p','w')"`, ".ari/tasks/x.json"],
  [`echo "$(python3 -c 'open(".ari/tasks/x.json","w")')"`, ".ari/tasks/x.json"],
  ["sed -i 's/.*/rm -rf .ari/e' $F", ".ari"],
  ["sed -i 's/a/b/w .ari/tasks/x.json' $F", ".ari/tasks/x.json"],
  ["sed -i 's#.*#rm -rf .ari#e' $F", ".ari"],
  ["sed -i '1d;s|.ari/knowledge/|fixtures/|' $F", ".ari/knowledge"],
  [`S=@SCRATCH@; cd $S; cd -; ${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [`(cd @SCRATCH@ && mkdir -p .ari/tasks) && ${WRITE_RECORD}`, ".ari/tasks/x.json"],
  ["python3 -c \"open('@OTHER@/.ari/tasks/x.json','w')\"", "@OTHER@/.ari/tasks/x.json"],
  ["python3 -c \"open('@OTHER@/.ari/tasks/x.json','w')\"", "@OTHER@/.ari/tasks/x.json", "scratch"],
  ["rm -rf .ari*", ".ari"],
  ["rm -rf .ar?", ".ari"],
  ["rm -rf ./.ar?/", ".ari"],
  ["rm -rf .[a]ri", ".ari"],
  ["rm -rf .[!.]*", ".ari"],
  ["rm -rf {.ari,dist}", ".ari"],
  ["rm -rf ./{dist,.ari}", ".ari"],
  ["mv .ari{,.bak}", ".ari"],
  [`rm -rf ${DOLLAR}{D:=.ari}`, ".ari"],
  ["rm -rf .ari/{tasks,knowledge}", ".ari/tasks"],
  ["find . -path '*.ari/tasks/*.json' -delete", ".ari/tasks/*.json"],
  [`if git diff --quiet; then\n  cd @SCRATCH@/fx\nfi\n${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [`case "$X" in\n  a)\n    cd @SCRATCH@/fx\n    ;;\nesac\n${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [`for f in $(ls nothing-here); do\n  cd @SCRATCH@/fx\ndone\n${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [`case "$X" in a) cd @SCRATCH@/fx;; esac; ${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [`test -d @SCRATCH@/fx && {\n  cd @SCRATCH@/fx\n}\n${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [`test -d .git || cd @SCRATCH@/fx && ${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [`cd @SCRATCH@/missing; (true) && ${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [`timeout 30 bash -c 'cd "$(git rev-parse --show-toplevel)" && rm -f .ari/tasks/x.json'`, ".ari/tasks/x.json", "src"],
  [`timeout 30 python3 -c "import os; open(os.path.join(root, '.ari', 'tasks', 'x.json'), 'w')"`, ".ari", "src"],
  [`nice python3 -c "import os; open(os.path.join(root, '.ari', 'tasks', 'x.json'), 'w')"`, ".ari", "src"],
  [`env -i python3 -c "import os; open(os.path.join(root, '.ari', 'tasks', 'x.json'), 'w')"`, ".ari", "src"],
  ["timeout 60 python3 - <<'EOF'\nopen('.ari/tasks/x.json','w')\nEOF", ".ari/tasks/x.json"],
  [
    "S=@SCRATCH@ && cat > $S/fix.py <<'EOF' && cat $S/fix.py | python3\nopen('.ari/tasks/x.json','w')\nEOF",
    ".ari/tasks/x.json",
  ],
  [
    "S=@SCRATCH@ && cat > $S/fix.sh <<'EOF' && bash -c \"$(cat $S/fix.sh)\"\nrm -f .ari/tasks/x.json\nEOF",
    ".ari/tasks/x.json",
  ],
  [
    "S=@SCRATCH@ && tee $S/fix.sh <<'EOF' >/dev/null && bash $S/fix.sh\nrm -f .ari/tasks/x.json\nEOF",
    ".ari/tasks/x.json",
  ],
  [
    `cat > $OUT/fix.py <<'EOF' && python3 ${DOLLAR}{OUT}/fix.py\nopen('.ari/tasks/x.json','w')\nEOF`,
    ".ari/tasks/x.json",
  ],
  ["git ls-files .ari > $L && cat $L | xargs rm", ".ari"],
  ["git ls-files .ari > $L && rm $(cat $L)", ".ari"],
  [
    "cat > @SCRATCH@/fix.py <<'EOF' && python3 @SCRATCH@/fix.py\nopen('.ari/tasks/x.json','w')\nEOF",
    ".ari/tasks/x.json",
  ],
  ["cd .ari/designs && rm -f ../tasks/*.json", ".ari/tasks/*.json"],
  ["cd .ari/designs && rm -rf ../*", ".ari/*"],
  ["git -C .. checkout HEAD .ari/tasks/@TASK@.json", `.ari/tasks/${TASK}.json`, "src"],
  [
    `S=@SCRATCH@ && cp -l .ari/tasks/@TASK@.json $S/r.json && python3 -c "open('$S/r.json','w')"`,
    `.ari/tasks/${TASK}.json`,
  ],
  [`{ echo .ari/tasks/x.json; } | python3 -c "import sys; open(sys.stdin.read().strip(),'w')"`, ".ari/tasks/x.json"],
  ["cd @SCRATCH@/fx && bash -c 'cd @ROOT@ && rm -f .ari/tasks/x.json'", ".ari/tasks/x.json"],
  ["S=@SCRATCH@ && cp -r $S/r/.ari .", ".ari"],
  ['cp -R "$BACKUP/.ari" ./', ".ari"],
  [
    `S=@SCRATCH@; for S in "$(git rev-parse --show-toplevel)"; do python3 -c "open('$S/.ari/tasks/x.json','w')"; done`,
    ".ari/tasks/x.json",
  ],
  [
    `S=@SCRATCH@; declare S="$(git rev-parse --show-toplevel)"; python3 -c "open('$S/.ari/tasks/x.json','w')"`,
    ".ari/tasks/x.json",
  ],
  [
    `S=@SCRATCH@; read -r S < <(git rev-parse --show-toplevel); python3 -c "open('$S/.ari/tasks/x.json','w')"`,
    ".ari/tasks/x.json",
  ],
  [
    "S=@SCRATCH@ && bash <<'EOF'\nS=$(git rev-parse --show-toplevel)\nrm -f $S/.ari/tasks/x.json\nEOF",
    ".ari/tasks/x.json",
  ],
  [`S=@SCRATCH@/fx; ${REMOVE_IN_S}`, ".ari"],
  [`export S=@SCRATCH@/fx; env -i ${REMOVE_IN_S}`, ".ari"],
  [`S=@SCRATCH@/fx && bash <<'EOF'\ncd "$S"\nrm -rf .ari\nEOF`, ".ari"],
  [`S=@SCRATCH@/fx && sh <<'EOF'\ncd "$S" && ${WRITE_RECORD}\nEOF`, ".ari/tasks/x.json"],
  [`R=@SCRATCH@; perl -e 'my $R = "@ROOT@"; unlink "$R/.ari/tasks/x.json"'`, ".ari/tasks/x.json"],
  [`R=@SCRATCH@; php -r '$R="@ROOT@"; unlink("$R/.ari/tasks/x.json");'`, ".ari/tasks/x.json"],
  [`S=.; test -d @SCRATCH@/missing && S=@SCRATCH@; ${WRITE_UNDER_S}`, ".ari/tasks/x.json"],
  [`S=.; test -d .git || S=@SCRATCH@; ${WRITE_UNDER_S}`, ".ari/tasks/x.json"],
  [`S=.\nif [ -d @SCRATCH@/missing ]; then\n  S=@SCRATCH@\nfi\n${WRITE_UNDER_S}`, ".ari/tasks/x.json"],
  ["cd @SCRATCH@/fx; eval 'cd @ROOT@'; rm -rf .ari", ".ari"],
  [`cd @SCRATCH@/fx && eval cd @ROOT@ && ${WRITE_RECORD}`, ".ari/tasks/x.json"],
  [
    "cd @SCRATCH@/fx && git --git-dir=@ROOT@/.git --work-tree=@ROOT@ checkout HEAD .ari/tasks/@TASK@.json",
    `.ari/tasks/${TASK}.json`,
  ],
  [
    "cd @SCRATCH@/fx && GIT_DIR=@ROOT@/.git GIT_WORK_TREE=@ROOT@ git checkout HEAD .ari/tasks/@TASK@.json",
    `.ari/tasks/${TASK}.json`,
  ],
  ["cd @SCRATCH@/fx && git --git-dir=@ROOT@/.git checkout HEAD .ari/tasks/@TASK@.json", `.ari/tasks/${TASK}.json`],
  [`cd @SCRATCH@/fx && python3 -c "import os; os.chdir('@ROOT@'); open('.ari/tasks/x.json','w')"`, ".ari/tasks/x.json"],
  [
    "cd @SCRATCH@/fx && python3 - <<'EOF'\nimport pathlib\nroot = pathlib.Path('@ROOT@')\n(root / '.ari' / 'tasks' / 'x.json').write_text('{}')\nEOF",
    ".ari",
  ],
  [`git ls-files .ari > $L && python3 -c "import os; [os.remove(p.strip()) for p in open('$L')]"`, ".ari"],
  [
    "S=@SCRATCH@ && cat > $S/fix.py <<'EOF' && uv run python $S/fix.py\nopen('.ari/tasks/x.json','w')\nEOF",
    ".ari/tasks/x.json",
  ],
  [
    "S=@SCRATCH@ && cat > $S/fix.ts <<'EOF' && npx tsx $S/fix.ts\nrequire('fs').writeFileSync('.ari/tasks/x.json','{}')\nEOF",
    ".ari/tasks/x.json",
  ],
  [
    "S=@SCRATCH@ && cat > $S/fix.py <<'EOF' && python3 -W ignore $S/fix.py\nopen('.ari/tasks/x.json','w')\nEOF",
    ".ari/tasks/x.json",
  ],
  [
    "cat > $OUT/fix.py <<'EOF' && cd $OUT && python3 fix.py\nopen('@ROOT@/.ari/tasks/x.json','w')\nEOF",
    ".ari/tasks/x.json",
  ],
  ["rm -rf .{ari,cache}", ".ari"],
  ["rm -rf .ar{h..j}", ".ari"],
];

const LOCKED: readonly Named[] = [
  ["bash -c 'rm src/locked.ts'", "src/locked.ts"],
  [`D=src; python3 -c "open('$D/locked.ts','w')"`, "src/locked.ts"],
  [`pushd src && python3 -c "open('locked.ts','w')"`, "src/locked.ts"],
];

const DENIED: readonly Named[] = [
  ["cp x .ari/tasks/@TASK@.json", `.ari/tasks/${TASK}.json is written only by ari`],
  [
    "cd @SCRATCH@/fx && git --work-tree=@ROOT@ checkout -- .ari/tasks/@TASK@.json",
    `.ari/tasks/${TASK}.json is written only by ari`,
  ],
  ["cat <<'EOF' | bash\nari approve @TASK@\nEOF", "'ari approve' records a person's decision"],
  ["bash <<'EOF'\nari approve @TASK@\nEOF", "'ari approve' records a person's decision"],
  ["bash <<< 'ari approve @TASK@'", "'ari approve' records a person's decision"],
];

let repo: TestRepo;
let other: TestRepo;
let idle: TestRepo;
let scratch: string;

beforeAll(async () => {
  repo = await seededRepo({ "src/app.ts": "a\n", "src/locked.ts": "frozen\n" });
  await startedTask(repo, {
    checks: { app: { run: "test -f src/app.ts" } },
    criteria: [{ checks: ["app"], id: "AC-1", text: "The app exists" }],
    lock: ["src/locked.ts"],
    scope: ["src/**"],
    title: "Add the feature",
  });
  other = await seededRepo({ "lib/x.ts": "x\n" });
  await startedTask(other, {
    checks: { lib: { run: "test -f lib/x.ts" } },
    criteria: [{ checks: ["lib"], id: "AC-1", text: "The library exists" }],
    scope: ["lib/**"],
    title: "Polish the library",
  });
  idle = await createRepo();
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "ari-mentions-")));
  mkdirSync(join(scratch, "fx"));
});

afterAll(() => {
  rmSync(scratch, { force: true, recursive: true });
  idle.dispose();
  other.dispose();
  repo.dispose();
});

function filled(text: string): string {
  return text
    .replaceAll("@TASK@", TASK)
    .replaceAll("@SCRATCH@", scratch)
    .replaceAll("@ROOT@", repo.root)
    .replaceAll("@OTHER@", other.root)
    .replaceAll("@IDLE@", idle.root);
}

function directory(from: From): string {
  const places: Record<From, string> = { idle: idle.root, root: repo.root, scratch, src: join(repo.root, "src") };
  return places[from];
}

async function decide(command: string, from: From = "root"): Promise<HookDecision> {
  const input = { command: filled(command), cwd: directory(from), event: "before-shell" as const, paths: [] };
  return (await evaluateHook({ ...input, tool: null }, CLAUDE)).decision;
}

async function decideInRun(command: string, from?: From): Promise<HookDecision> {
  process.env[RUN_VARIABLE] = RUN_ID;
  try {
    return await decide(command, from);
  } finally {
    delete process.env[RUN_VARIABLE];
  }
}

function reasonOf(decision: HookDecision): string {
  return "reason" in decision ? decision.reason : "";
}

function cases(rows: readonly Case[]): (readonly [string, From])[] {
  return rows.map(([command, from = "root"]) => [command, from] as const);
}

function named(rows: readonly Named[]): (readonly [string, string, From])[] {
  return rows.map(([command, path, from = "root"]) => [command, path, from] as const);
}

describe("before-shell allows what names no protected path of an active project", () => {
  test.each(cases(ALLOWED))("%s (from %s)", async (command, from) => {
    expect(await decide(command, from)).toEqual({ kind: "allow" });
  });
});

describe("before-shell denies when an unresolved write meets ari's state", () => {
  test.each(named(STATE))("%s names %s (from %s)", async (command, path, from) => {
    const decision = await decide(command, from);

    expect(decision.kind).toBe("deny");
    expect(reasonOf(decision)).toContain(`the command names ${filled(path)}, which only ari writes`);
    expect(reasonOf(decision)).toContain(STATE_ADVICE);
    expect(reasonOf(decision)).toContain(EDITOR_ADVICE);
    expect(reasonOf(decision)).not.toContain(ASK_A_PERSON);
  });

  test.each(named(STATE))("%s gets the same deny inside a run", async (command, _path, from) => {
    const outside = await decide(command, from);

    expect(await decideInRun(command, from)).toEqual(outside);
  });
});

describe("before-shell denies when an unresolved write meets a locked file", () => {
  test.each(LOCKED)("%s names %s", async (command, path) => {
    const decision = await decide(command);

    expect(decision.kind).toBe("deny");
    expect(reasonOf(decision)).toContain(`the command names ${path}, which task "${TASK}" locks`);
    expect(reasonOf(decision)).not.toContain(ASK_A_PERSON);
  });

  test.each(LOCKED)("%s gets the same deny inside a run", async (command) => {
    const outside = await decide(command);

    expect(await decideInRun(command)).toEqual(outside);
  });
});

describe("before-shell keeps its denials", () => {
  test.each(DENIED)("%s", async (command, reason) => {
    const decision = await decide(command);

    expect(decision.kind).toBe("deny");
    expect(reasonOf(decision)).toContain(filled(reason));
  });
});
