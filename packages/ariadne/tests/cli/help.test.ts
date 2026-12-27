import { describe, expect, test } from "bun:test";
import { version } from "../../package.json";
import { ari, expectOk } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";

type Option = { flag: string; description: string };
type Described = {
  name: string;
  path: string;
  tier: string;
  json: boolean;
  description: string;
  examples: string[];
  options: Option[];
  commands: Described[];
};
type Retired = { path: string; replacement: string; hint?: string };
type Description = { name: string; bin: string; commands: Described[]; retired: Retired[] };
type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number } };

const TIERS: readonly (readonly [string, string])[] = [
  ["next", "primary"],
  ["task", "primary"],
  ["check", "primary"],
  ["done", "primary"],
  ["approve", "primary"],
  ["propose", "primary"],
  ["note", "advanced"],
  ["context", "advanced"],
  ["memory", "advanced"],
  ["install", "advanced"],
  ["uninstall", "advanced"],
  ["doctor", "advanced"],
  ["update", "advanced"],
  ["verify", "advanced"],
  ["run", "advanced"],
  ["review", "advanced"],
  ["agents", "advanced"],
  ["hook", "internal"],
  ["scope", "internal"],
];
const LEGACY_UNINSTALL = "ari uninstall --mcp --skills";
const RETIRED: readonly Retired[] = [
  {
    hint: 'The ari CLI now covers every tool of the MCP server. Run "ari uninstall --mcp --skills" to remove what ari 0.7 registered here, and add "--scope user" for your home directory. A server you added to Claude Code yourself goes with "claude mcp remove --scope user ari".',
    path: "mcp",
    replacement: LEGACY_UNINSTALL,
  },
  {
    hint: 'ari\'s hooks and its AGENTS.md block now carry what the skills taught. Run "ari uninstall --mcp --skills" to remove what ari 0.7 installed here, and add "--scope user" for your home directory.',
    path: "skills",
    replacement: LEGACY_UNINSTALL,
  },
  {
    hint: 'Run "ari install" to set ari up, then tune testGlobs, regression.setup and checkTimeoutSeconds as the README\'s "Tuning ari to a repository" section describes. "ari uninstall --skills" removes the ariadne-setup skill that ari 0.7 installed.',
    path: "setup",
    replacement: "ari install",
  },
  { path: "new", replacement: "ari task --new <title>" },
  { path: "list", replacement: "ari task" },
  { path: "show", replacement: "ari task <id>" },
  { path: "ready", replacement: "ari task <id> --ready" },
  { path: "start", replacement: "ari task <id> --start" },
  { path: "block", replacement: "ari task <id> --block <question>" },
  {
    hint: 'A person answers a blocked task with "ari approve <id> --answer <text>".',
    path: "resolve",
    replacement: "ari approve <id> --answer <text>",
  },
  {
    hint: 'A person accepts a changed contract with "ari approve <id> --contract --reason <text>".',
    path: "amend",
    replacement: "ari approve <id> --contract --reason <text>",
  },
  {
    hint: 'A person reviews and trusts the configured commands with "ari approve --config"; "--revoke" removes the record.',
    path: "trust",
    replacement: "ari approve --config",
  },
  {
    hint: 'Run "ari install" instead. It creates .ari/ and the AGENTS.md block when they are missing; "--agent <names> --hooks" replaces "--agents <names>".',
    path: "init",
    replacement: "ari install",
  },
  {
    hint: 'Run "ari install --agent <name> --hooks" instead, or "ari install --git-hooks" for git.',
    path: "hooks install",
    replacement: "ari install --agent <name> --hooks",
  },
  {
    hint: 'A person removes hooks with "ari uninstall --agent <name> --hooks", or "--git-hooks" for git.',
    path: "hooks uninstall",
    replacement: "ari uninstall --agent <name> --hooks",
  },
  {
    hint: 'Run "ari install --dry-run --json" in the repository instead; its "agents" and "gitHooks" fields list every hook integration and whether it is installed.',
    path: "hooks list",
    replacement: "ari install --dry-run",
  },
  { path: "hooks", replacement: "ari install" },
  {
    hint: 'Run "ari install --dry-run --json" in a repository instead; its "agents" field lists each agent\'s binary, version and hooks.',
    path: "agents detect",
    replacement: "ari install --dry-run",
  },
  { path: "knowledge list", replacement: "ari memory" },
  { path: "knowledge search", replacement: "ari memory --search <words>" },
  { path: "knowledge show", replacement: "ari memory <id>" },
  { path: "knowledge archive", replacement: "ari memory <id> --archive" },
  { path: "knowledge restore", replacement: "ari memory <id> --unarchive" },
  { path: "knowledge", replacement: "ari memory" },
  { path: "snapshot list", replacement: "ari memory --snapshots" },
  { path: "snapshot show", replacement: "ari memory --snapshots <id>" },
  {
    hint: 'A person restores a snapshot with "ari memory --restore <id>".',
    path: "snapshot restore",
    replacement: "ari memory --restore <id>",
  },
  { path: "snapshot", replacement: "ari memory --snapshot" },
  {
    hint: 'Run "ari memory --sleep" with the same options instead, for example "ari memory --sleep --undo".',
    path: "sleep",
    replacement: "ari memory --sleep",
  },
  { path: "replay", replacement: "ari verify --replay" },
];
const PEOPLE_ONLY_PATHS = ["resolve", "amend", "trust", "hooks uninstall", "snapshot restore"];
const MEMORY_SURFACE: Readonly<Record<string, readonly string[]>> = {
  "ari context": ["--budget"],
  "ari memory": [
    "--all",
    "--apply",
    "--archive",
    "--dry-run",
    "--force",
    "--if-due",
    "--reason",
    "--restore",
    "--search",
    "--sleep",
    "--snapshot",
    "--snapshots",
    "--task",
    "--unarchive",
    "--undo",
  ],
  "ari note": ["--global", "--kind", "--scope"],
  "ari verify": ["--all", "--base", "--replay", "--since"],
};
const REMOVED_NAMES = [/ari mcp/i, /ari skills/i, /ari setup/i, /mcp server/i, /\bskills?\b/i];
const LEGACY_FLAGS = ["--mcp", "--skills", "--scope"];
const ARI_07 = "ari 0.7";

const repo = perTestRepo(() => createRepo({ initialise: false }));

async function description(): Promise<Description> {
  const result = await ari(repo, ["--help", "--json"]);
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout) as Description;
}

function flatten(commands: readonly Described[]): Described[] {
  return commands.flatMap((command) => [command, ...flatten(command.commands)]);
}

function hintOf(entry: Retired): string {
  return entry.hint ?? `Run "${entry.replacement}" instead.`;
}

function callsOf(path: string): string[][] {
  const words = path.split(" ");
  return [words, [...words, "extra", "words"], [...words, "--yes"], [...words, "--help"], ["help", ...words]];
}

test("--help --json lists the 18 commands in help order with their tiers, and every report command has --json", async () => {
  const described = await description();

  expect(described).toMatchObject({ bin: "ari", name: "Ariadne" });
  expect(described.commands.map((command) => [command.name, command.tier])).toEqual(TIERS.map((row) => [...row]));
  expect(described.commands.filter((command) => !command.json).map((command) => command.name)).toEqual([
    "agents",
    "hook",
  ]);
  expect(described.commands.find((command) => command.name === "agents")?.commands.map((child) => child.name)).toEqual([
    "list",
    "add",
    "remove",
  ]);
  for (const name of ["task", "approve", "memory"]) {
    expect(described.commands.find((command) => command.name === name)?.commands).toEqual([]);
  }
});

test("--version --json reports the package version", async () => {
  const result = await ari(repo, ["--version", "--json"]);
  expect(JSON.parse(result.stdout)).toEqual({ bin: "ari", name: "Ariadne", version });
});

test("text help shows the primary and advanced tiers and hides hook and scope unless --all", async () => {
  const plain = await expectOk(repo, ["--help"]);
  const all = await expectOk(repo, ["help", "--all"]);

  for (const [name, tier] of TIERS) {
    const row = new RegExp(`^  ${name} {2,}`, "m");
    expect(row.test(plain.stdout), `${name} in ari --help`).toBe(tier !== "internal");
    expect(row.test(all.stdout), `${name} in ari help --all`).toBe(true);
  }
  expect(plain.stdout).toContain("Run ari help --all to also list 2 internal commands.");
});

test("the internal commands keep working: ari hook answers and ari scope --staged checks", async () => {
  await expectOk(repo, ["install"]);
  const hook = await ari(repo, ["hook", "claude", "before-shell"], {
    stdin: JSON.stringify({ cwd: repo.root, tool_input: { command: "ls" }, tool_name: "Bash" }),
  });
  expect(hook).toMatchObject({ exitCode: 0, stdout: "" });
  const scope = await ari(repo, ["scope", "--staged", "--json"]);
  expect(scope.exitCode).toBe(0);
  expect(JSON.parse(scope.stdout)).toMatchObject({ ok: true, task: null });
});

describe("the retired paths", () => {
  test("--help --json lists the 30 retired entries with their replacements and hints", async () => {
    const described = await description();

    expect(described.retired).toEqual(RETIRED.map((entry) => ({ ...entry, path: `ari ${entry.path}` })));
    for (const entry of described.retired) expect(entry.replacement).toMatch(/^ari [a-z]/);
  });

  test("the hints of the retired people-only paths name a person", () => {
    for (const path of PEOPLE_ONLY_PATHS) {
      expect(hintOf(RETIRED.find((entry) => entry.path === path) ?? { path, replacement: "" })).toStartWith(
        "A person ",
      );
    }
  });

  test.each(RETIRED.map((entry) => [entry.path, entry]))(
    "ari %s exits 2 as a retired command, with more words, with options and through help",
    async (path, entry) => {
      for (const call of callsOf(path)) {
        const text = await ari(repo, call);
        expect(text.exitCode, call.join(" ")).toBe(2);
        expect(text.stderr).toContain(`"ari ${path}" was removed`);

        const json = await ari(repo, [...call, "--json"]);
        expect(json.exitCode, `${call.join(" ")} --json`).toBe(2);
        expect((JSON.parse(json.stdout) as Failure).error).toMatchObject({
          _tag: "RetiredCommand",
          exitCode: 2,
          hint: hintOf(entry),
          message: `"ari ${path}" was removed`,
        });
      }
    },
  );

  test("note, context, memory and verify declare their options", async () => {
    const byPath = new Map(flatten((await description()).commands).map((command) => [command.path, command]));
    for (const [path, flags] of Object.entries(MEMORY_SURFACE)) {
      const command = byPath.get(path);
      expect(command, path).toBeDefined();
      expect(command?.options.map((option) => option.flag)).toEqual(expect.arrayContaining([...flags]));
    }
  });

  test("no command names a removed command, an MCP server or a skill, apart from ari uninstall's legacy flags", async () => {
    const described = await description();

    for (const command of flatten(described.commands)) {
      const legacy = command.path === "ari uninstall";
      const options = command.options.filter((option) => !(legacy && LEGACY_FLAGS.includes(option.flag)));
      const texts = [
        ...(legacy ? [] : [command.description]),
        ...command.examples.filter((example) => !(legacy && LEGACY_FLAGS.some((flag) => example.includes(flag)))),
        ...options.map((option) => option.description),
      ];
      for (const text of texts) {
        for (const pattern of REMOVED_NAMES) expect(pattern.test(text), `${command.path}: ${text}`).toBe(false);
      }
    }
    const uninstall = flatten(described.commands).find((command) => command.path === "ari uninstall");
    expect(uninstall?.description).toContain(ARI_07);
    for (const flag of LEGACY_FLAGS) {
      expect(uninstall?.options.find((option) => option.flag === flag)?.description).toContain(ARI_07);
    }
  });
});
