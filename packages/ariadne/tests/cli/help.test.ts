import { describe, expect, test } from "bun:test";
import { version } from "../../package.json";
import { ari } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";

type Option = { flag: string; description: string };
type Described = {
  name: string;
  path: string;
  json: boolean;
  description: string;
  examples: string[];
  options: Option[];
  commands: Described[];
};
type Description = {
  name: string;
  bin: string;
  commands: Described[];
  retired: { path: string; replacement: string; hint?: string }[];
};
type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number } };

const COMMANDS = [
  "init",
  "install",
  "uninstall",
  "doctor",
  "new",
  "list",
  "show",
  "ready",
  "start",
  "next",
  "check",
  "done",
  "amend",
  "block",
  "resolve",
  "approve",
  "snapshot",
  "scope",
  "hooks",
  "hook",
  "run",
  "review",
  "agents",
  "trust",
];
const GROUPS = ["hooks", "agents"];
const COMMAND_COUNT = 30;
const RETIRED_HINTS: Readonly<Record<string, string>> = {
  mcp: 'The ari CLI now covers every tool of the MCP server. Run "ari uninstall --mcp --skills" to remove what ari 0.7 registered here, and add "--scope user" for your home directory. A server you added to Claude Code yourself goes with "claude mcp remove --scope user ari".',
  setup:
    'Run "ari install" to set ari up, then tune testGlobs, regression.setup and checkTimeoutSeconds as the README\'s "Tuning ari to a repository" section describes. "ari uninstall --skills" removes the ariadne-setup skill that ari 0.7 installed.',
  skills:
    'ari\'s hooks and its AGENTS.md block now carry what the skills taught. Run "ari uninstall --mcp --skills" to remove what ari 0.7 installed here, and add "--scope user" for your home directory.',
};
const RETIRED_CALLS: readonly (readonly string[])[] = [
  ["mcp"],
  ["mcp", "serve"],
  ["skills"],
  ["skills", "install", "--agent", "claude"],
  ["setup"],
  ["setup", "--json"],
  ["help", "mcp"],
  ["help", "skills", "install"],
  ["setup", "--help"],
  ["mcp", "serve", "--help"],
];
const MEMORY_SURFACE: Readonly<Record<string, readonly string[]>> = {
  "ari context": ["--budget"],
  "ari knowledge": [],
  "ari knowledge archive": ["--force"],
  "ari knowledge list": ["--all"],
  "ari knowledge restore": [],
  "ari knowledge search": ["--all"],
  "ari knowledge show": [],
  "ari note": ["--global", "--kind", "--scope"],
  "ari replay": ["--since"],
  "ari sleep": ["--apply", "--dry-run", "--force", "--if-due", "--undo"],
  "ari snapshot": ["--reason", "--task"],
  "ari snapshot list": ["--task"],
  "ari snapshot restore": ["--dry-run"],
  "ari snapshot show": [],
  "ari verify": ["--all", "--base"],
};
const REMOVED_NAMES = [/ari mcp/i, /ari skills/i, /ari setup/i, /mcp server/i, /\bskills?\b/i];
const LEGACY_FLAGS = ["--mcp", "--skills", "--scope"];
const ARI_07 = "ari 0.7";

const repo = perTestRepo(() => createRepo({ initialise: false }));

test("--help --json describes every workflow and integration command for agents", async () => {
  const result = await ari(repo, ["--help", "--json"]);
  expect(result.exitCode).toBe(0);
  const description = JSON.parse(result.stdout) as Description;
  expect(description).toMatchObject({ bin: "ari", name: "Ariadne" });
  const names = description.commands.map((command) => command.name);
  expect(names).toEqual(expect.arrayContaining(COMMANDS));
  const reporting = description.commands.filter(
    (command) => COMMANDS.includes(command.name) && !GROUPS.includes(command.name),
  );
  expect(reporting.filter((command) => !command.json).map((command) => command.name)).toEqual(["hook"]);
  expect(description.commands.find((command) => command.name === "hooks")?.commands.map((child) => child.name)).toEqual(
    ["install", "uninstall", "list"],
  );
  expect(
    description.commands.find((command) => command.name === "agents")?.commands.map((child) => child.name),
  ).toEqual(["list", "add", "remove", "detect"]);
  expect(
    description.commands.find((command) => command.name === "snapshot")?.commands.map((child) => child.name),
  ).toEqual(["list", "show", "restore"]);
});

test("--version --json reports the package version", async () => {
  const result = await ari(repo, ["--version", "--json"]);
  expect(JSON.parse(result.stdout)).toEqual({ bin: "ari", name: "Ariadne", version });
});

function flatten(commands: readonly Described[]): Described[] {
  return commands.flatMap((command) => [command, ...flatten(command.commands)]);
}

describe("the commands that ari 0.8 removed", () => {
  test.each(RETIRED_CALLS.map((call) => [call.join(" "), call]))(
    "ari %s exits 2 as a retired command, in text and in JSON mode",
    async (_name, call) => {
      const path = call[0] === "help" ? (call[1] ?? "") : (call[0] ?? "");
      const text = await ari(repo, call);
      const json = await ari(repo, call.includes("--json") ? call : [...call, "--json"]);

      const plain = call.includes("--json")
        ? await ari(
            repo,
            call.filter((word) => word !== "--json"),
          )
        : text;
      expect(plain.exitCode).toBe(2);
      expect(plain.stderr).toContain(`"ari ${path}" was removed`);
      expect(plain.stderr.replace(/\s+/g, " ")).toContain((RETIRED_HINTS[path] ?? "").slice(0, 60));
      expect(json.exitCode).toBe(2);
      expect((JSON.parse(json.stdout) as Failure).error).toMatchObject({
        _tag: "RetiredCommand",
        exitCode: 2,
        hint: RETIRED_HINTS[path],
        message: `"ari ${path}" was removed`,
      });
    },
  );

  test("--help --json lists the three retired paths and 30 commands, and the memory commands keep their surface", async () => {
    const description = JSON.parse((await ari(repo, ["--help", "--json"])).stdout) as Description;

    expect(description.retired.map((entry) => [entry.path, entry.hint])).toEqual(
      ["mcp", "skills", "setup"].map((path) => [`ari ${path}`, RETIRED_HINTS[path]]),
    );
    expect(description.commands).toHaveLength(COMMAND_COUNT);
    const byPath = new Map(flatten(description.commands).map((command) => [command.path, command]));
    for (const [path, flags] of Object.entries(MEMORY_SURFACE)) {
      const command = byPath.get(path);
      expect(command, path).toBeDefined();
      expect(command?.options.map((option) => option.flag)).toEqual(expect.arrayContaining([...flags]));
    }
  });

  test("no command names a removed command, an MCP server or a skill, apart from ari uninstall's legacy flags", async () => {
    const description = JSON.parse((await ari(repo, ["--help", "--json"])).stdout) as Description;

    for (const command of flatten(description.commands)) {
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
    const uninstall = flatten(description.commands).find((command) => command.path === "ari uninstall");
    expect(uninstall?.description).toContain(ARI_07);
    for (const flag of LEGACY_FLAGS) {
      expect(uninstall?.options.find((option) => option.flag === flag)?.description).toContain(ARI_07);
    }
  });
});
