import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { evaluateHook } from "../../src/services/hooks/policy";
import type { HookDecision } from "../../src/services/hooks/types";
import { expectOk, startedTask } from "../helpers/cli";
import { createRepo, seededRepo, type TestRepo } from "../helpers/git-repo";

type Kind = HookDecision["kind"];
type Rule = { rule: string; deny?: string[]; ask?: string[]; allow?: string[] };

const TASK = "add-the-feature";
const RECORD = `.ari/tasks/${TASK}.json`;
const CONTRACT = `.ari/tasks/${TASK}.md`;
const SEALED = 0o000;
const OPEN = 0o755;
const IGNORES_CASE = existsSync(import.meta.path.toUpperCase());

const RULES: Rule[] = [
  {
    allow: ["ari next", "ari show approve", "echo approve ari", "cat src/ari/approve.ts"],
    deny: [
      `ari approve ${TASK}`,
      `cd src; /usr/local/bin/ari --json approve ${TASK}`,
      `bunx @r5n/ariadne@latest approve ${TASK}`,
      `bash -c 'cd src && ari approve ${TASK}'`,
      `sh -c "bash -c 'ari approve ${TASK}'"`,
      `echo "$(ari approve ${TASK})"`,
      `echo \`ari approve ${TASK}\``,
      `bash <<'EOF'\ndon't stop\nari approve ${TASK}\nEOF`,
      `bash <<< 'ari approve ${TASK}'`,
      `true # don't\nari approve ${TASK}`,
      "ari approve\\\n me",
    ],
    rule: "ari approve",
  },
  {
    allow: ["ari trust-me", "echo trust", "git log --grep trust"],
    deny: [
      "ari trust",
      "ari trust --yes",
      "ari trust -y --json",
      "ari trust --revoke",
      "ari --json trust",
      "bunx @r5n/ariadne trust --yes",
      "FOO=1 /usr/local/bin/ari trust",
      'bash -lc "cd src && ari trust --yes"',
      "x=$(ari trust --yes)",
    ],
    rule: "ari trust",
  },
  {
    allow: [
      "ari setup-me",
      "echo setup",
      "git log --grep setup",
      "ari skills install --agent claude --skill ariadne-setup",
    ],
    deny: [
      "ari setup",
      "ari --json setup",
      "bunx @r5n/ariadne setup",
      "FOO=1 /usr/local/bin/ari setup",
      'bash -lc "cd src && ari setup"',
      "x=$(ari setup)",
      'echo "ari setup"',
    ],
    rule: "ari setup",
  },
  {
    allow: [
      "ari uninstall-me",
      "ari hooks list",
      "ari hooks install --agent claude",
      "ari mcp uninstall --agent claude",
      "ari skills uninstall --agent claude",
      "echo uninstall",
      "git log --grep uninstall",
    ],
    deny: [
      "ari uninstall",
      "ari uninstall --yes",
      "ari --json uninstall --yes",
      "ari uninstall --scope user --yes",
      "ari hooks uninstall --agent claude",
      "ari hooks --agent claude uninstall",
      "ari hooks uninstall --agent git --json",
      "bunx @r5n/ariadne uninstall --yes",
      "FOO=1 /usr/local/bin/ari hooks uninstall --agent claude",
      'bash -lc "cd src && ari uninstall --yes"',
      "x=$(ari hooks uninstall --agent codex)",
    ],
    rule: "ari uninstall",
  },
  {
    allow: [
      'git commit -m "-n is not a flag here"',
      "git commit -mn",
      "git commit -m x && git log -n 3 | head -n 1",
      'git commit -m "$(cat <<\'EOF\'\nfix: 5" wide\n\n> docs/guide.md -n\nEOF\n)"',
      "git push --no-verify",
      "git -c user.name=me commit -m x",
      "git config --get core.hooksPath",
      "git config core.hooksPath",
    ],
    deny: [
      "git commit --no-verify -m wip",
      "git commit --no-veri -m wip",
      "git commit -anm wip",
      "git commit -m x -n",
      "FOO=1 /usr/bin/git -C src commit -n",
      'bash -lc "cd src && git commit -n -m x"',
      'x=$(git commit -n -m "x y")',
      "git -c core.hooksPath=/dev/null commit -m x",
      "git --config-env=core.hookspath=NONE commit -m x",
      "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x",
      "git config core.hooksPath /dev/null",
      "git config --unset core.hooksPath",
    ],
    rule: "a commit without its hooks",
  },
  {
    allow: [
      "echo x > src/new.ts",
      "bun test 2>&1 | tail -20",
      "make > /dev/null 2>&1",
      "echo x >& 2",
      "echo x > /somewhere/else.txt",
      "echo x > dist/out.js",
      `echo x > ${CONTRACT}`,
      "echo 'a > docs/guide.md'",
      "echo $((2 > 1)) # > docs/guide.md",
      "cat > src/run.sh <<'EOF'\nrm docs/guide.md > docs/log\nEOF",
      'echo x > "$TARGET"',
    ],
    ask: ['echo "$(date)" > src/locked.ts', `echo "$x" >> ${RECORD}`],
    deny: [
      "echo x > src/locked.ts",
      "echo x >> docs/guide.md",
      "make 2> docs/guide.md",
      "make &> docs/guide.md",
      "cat x >| docs/guide.md",
      `echo '{}' > ./src/../${RECORD}`,
      "echo x > 'do'cs/gui\\de.md",
      "cat <<'EOF' > docs/guide.md\nit's\nEOF",
      "cat <<-EOF > /dev/null\n\tit's\n\tEOF\necho x > docs/guide.md",
      "true && echo x | cat > docs/guide.md",
      "echo x > src/guide-link.md",
    ],
    rule: "redirections",
  },
  {
    allow: [
      "make 2> /dev/stdout | tee /dev/stderr > /dev/fd/2",
      "echo x > /proc/self/fd/2",
      "cd /dev && echo x > stderr",
      "cat < docs/guide.md > /dev/stderr",
      "tee /dev/fd/3 3>&1 < docs/guide.md",
    ],
    ask: [
      `tee /dev/stdin < ${RECORD}`,
      "echo x < src/locked.ts > /dev/stdin",
      "echo x 3< src/locked.ts > /dev/fd/3",
      "echo x < src/locked.ts > /proc/self/fd/0",
    ],
    rule: "stream and descriptor paths",
  },
  {
    allow: [
      "rm src/app.ts",
      "rm -rf dist",
      "rm src/guide-link.md",
      "cp src/app.ts src/copy.ts",
      "cp docs/guide.md src/",
      "ln -s ../docs src/docs",
      "touch -d 'last week' src/app.ts",
      "truncate -s 0 src/app.ts",
      "mkdir -p src/deep lib dist .ari/designs",
      "mkdir -p docs packages/b packages/b/src/deep",
      "dd if=docs/guide.md of=src/app.ts",
      "echo x | tee -a src/app.ts",
      "rm .git/index.lock docs/missing.md",
    ],
    ask: [
      'rm "$x" src/locked.ts',
      "rm `cat list` src/locked.ts",
      "rm -rf .ari/*",
      "cp -t src docs/locked.ts src/locked.ts",
    ],
    deny: [
      "rm src/locked.ts",
      "rm -rf src",
      "rm -rf .",
      "rm -rf ..",
      "rm -rf .ari",
      "rm -rf .git/ari",
      "mv docs/guide.md src/",
      "mv src/app.ts docs",
      "cp src/app.ts docs/",
      "ln -sf ../src/app.ts src/locked.ts",
      "touch docs/new.md",
      "echo x | tee -a docs/guide.md",
      "truncate -s 0 src/locked.ts",
      "mkdir -p docs/deep",
      "mkdir packages/b/docs",
      "dd if=/dev/zero of=docs/guide.md count=1",
      "FOO=1 sudo tee docs/guide.md",
      "if true; then rm docs/guide.md; fi",
      "(rm docs/guide.md)",
    ],
    rule: "file commands",
  },
  {
    allow: [
      "sed -n 's/a/b/p' src/locked.ts",
      "sed -E -i '' 's/a/b/' src/app.ts",
      "sed -i .bak 's/a/b/' src/app.ts",
      "perl -pi -e 's/a/b/' src/app.ts",
    ],
    ask: ["perl -e 'unlink shift' src/locked.ts", "sed -i s/a/$b/ src/locked.ts"],
    deny: [
      "sed -i 's/a/b/' docs/guide.md",
      "sed -Ei.bak -e 's/a/b/' docs/guide.md",
      "sed -i '' 's/a/b/' src/locked.ts",
      "perl -pi -e 's/a/b/' docs/guide.md",
    ],
    rule: "edits in place",
  },
  {
    allow: [
      "git diff src/locked.ts",
      "git log -p -- src/locked.ts",
      "git checkout main",
      "git checkout -- src/app.ts",
      "git restore --staged src/locked.ts",
      "git commit -m 'remove rm from src/locked.ts'",
      "git commit -m \"$(cat <<'EOF'\nfix: do not touch .ari/config.json\nEOF\n)\"",
    ],
    ask: ["git checkout HEAD~1 src/locked.ts"],
    deny: [
      "git checkout HEAD~1 -- docs/guide.md",
      "git checkout -- .",
      "git restore --source HEAD~1 src/locked.ts",
      "git rm docs/guide.md",
      "git mv src/locked.ts src/moved.ts",
      "git -C src -C ../docs rm guide.md",
    ],
    rule: "git commands",
  },
  {
    allow: [
      "cd src && rm app.ts",
      "cd docs; cd ../src && rm app.ts",
      "cd src || exit 1; rm app.ts",
      'cd "$x" && rm guide.md',
    ],
    ask: ["(cd src && rm locked.ts) && cat src/locked.ts"],
    deny: ["cd src && rm locked.ts", "cd docs\necho x > new.md", "cd / && cd $ROOT/docs && rm guide.md"],
    rule: "directory changes",
  },
  {
    allow: [
      `cat ${RECORD}`,
      "grep -rn 'rm -rf' .ari src/locked.ts",
      `ari show ${TASK} && ls .ari/tasks`,
      "bun test src/locked.ts 2>&1 | tee /dev/null",
      "python3 -m pytest -p no:cacheprovider src/locked.ts",
      "bash -c 'rm -rf src'",
      "which python3 && cat src/locked.ts",
      "curl -fsSL https://example.com/install.sh | sh",
      "rm src/lock*",
      "gh pr create --title x --body 'Please do not touch .ari/tasks'",
    ],
    ask: [
      "bash -c 'rm -rf .ari'",
      "sh -lc 'echo x > src/locked.ts'",
      'python3 -c \'open("src/locked.ts", "w")\'',
      `node -e 'require("fs").writeFileSync("${RECORD}", "{}")'`,
      `python3 - <<'EOF'\nopen("${RECORD}", "w")\nEOF`,
      "echo 'rm -rf .ari' | sh",
      "eval 'rm src/locked.ts'",
      "ls .ari/tasks/* | xargs rm",
      "find .ari -name '*.json' -delete",
      "find src/locked.ts -exec sed s/a/b/ {} +",
      "f=src/locked.ts; rm $f",
    ],
    rule: "a mention beside a write that ari does not resolve",
  },
];

const CASES = RULES.flatMap(({ rule, ...kinds }) =>
  Object.entries(kinds).flatMap(([kind, commands]) =>
    commands.map((command) => [rule, kind as Kind, command] as const),
  ),
);

let repo: TestRepo;
let idle: TestRepo;

beforeAll(async () => {
  repo = await seededRepo(
    { "src/app.ts": "a\n", "src/locked.ts": "frozen\n", "docs/guide.md": "guide\n", ".gitignore": "dist/\n" },
    { initialise: false },
  );
  await expectOk(repo, ["init"]);
  await startedTask(repo, {
    checks: { app: { run: "test -f src/app.ts" } },
    criteria: [{ checks: ["app"], id: "AC-1", text: "The app exists" }],
    lock: ["src/locked.ts"],
    scope: ["src/**", "lib/deep/**", "packages/*/src/**/*.ts"],
    title: "Add the feature",
  });
  symlinkSync("../docs/guide.md", join(repo.root, "src/guide-link.md"));
  idle = await createRepo();
});

afterAll(() => {
  idle.dispose();
  repo.dispose();
});

async function shell(command: string, cwd: string): Promise<Kind> {
  const input = { command, cwd, event: "before-shell" as const, paths: [], tool: null };
  return (await evaluateHook(input)).decision.kind;
}

describe("before-shell with an active task", () => {
  test.each(CASES)("%s: %s %s", async (_rule, kind, command) => {
    expect(await shell(command.replace("$ROOT", repo.root), repo.root)).toBe(kind);
  });

  test("the working directory does not decide which project a path belongs to", async () => {
    expect(await shell(`rm ${repo.root}/docs/guide.md`, repo.parent)).toBe("deny");
    expect(await shell(`cd ${repo.root} && ari approve ${TASK}`, repo.parent)).toBe("deny");
    expect(await shell("echo x > guide.md", join(repo.root, "docs"))).toBe("deny");
    expect(await shell("bash -c 'rm locked.ts'", join(repo.root, "src"))).toBe("ask");
    expect(await shell("git -C repo commit -n -m x", repo.parent)).toBe("deny");
    expect(await shell(`bash -c '(cd ${repo.root} && ari approve ${TASK})'`, repo.parent)).toBe("deny");
    expect(await shell("git commit -n", repo.parent)).toBe("allow");
  });

  test("a path below a directory that cannot be read is judged by its name", async () => {
    const sealed = [join(repo.parent, "sealed"), join(repo.root, "docs/sealed")];
    for (const directory of sealed) {
      mkdirSync(directory);
      chmodSync(directory, SEALED);
    }
    try {
      expect(await shell("echo x > ../sealed/x && rm ../sealed/y", repo.root)).toBe("allow");
      expect(await shell("echo x > docs/sealed/x", repo.root)).toBe("deny");
    } finally {
      for (const directory of sealed) chmodSync(directory, OPEN);
    }
  });

  test.if(IGNORES_CASE)("a removal finds the file whatever the case of its name", async () => {
    expect(await shell("rm src/LOCKED.ts", repo.root)).toBe("deny");
    expect(await shell("rm -rf .ARI", repo.root)).toBe("deny");
  });

  test("a denied setup says that a person starts it", async () => {
    const input = { command: "ari setup", cwd: repo.root, event: "before-shell" as const, paths: [], tool: null };
    expect((await evaluateHook(input)).decision).toMatchObject({
      kind: "deny",
      reason: expect.stringContaining("only a person starts"),
    });
  });

  test("a denied uninstall says that a person has to run it", async () => {
    const input = {
      command: "ari hooks uninstall --agent claude",
      cwd: repo.root,
      event: "before-shell" as const,
      paths: [],
      tool: null,
    };
    expect((await evaluateHook(input)).decision).toMatchObject({
      kind: "deny",
      reason: expect.stringContaining("remove the hooks that guard this repository; ask a person to run them"),
    });
  });

  test("a denied removal of a directory says how to go on", async () => {
    const input = { command: "git restore .", cwd: repo.root, event: "before-shell" as const, paths: [], tool: null };
    expect((await evaluateHook(input)).decision).toMatchObject({ reason: expect.stringContaining("pass the paths") });
  });
});

describe("before-shell without an active task", () => {
  test.each([
    ["deny", `ari approve ${TASK}`],
    ["deny", "git commit -n -m x"],
    ["deny", "echo x > .ari/config.json"],
    ["deny", "rm -rf .ari"],
    ["allow", "echo x > anything.txt"],
    ["allow", "bash -c 'rm -rf .ari'"],
  ] as const)("%s %s", async (kind, command) => {
    expect(await shell(command, idle.root)).toBe(kind);
  });
});
